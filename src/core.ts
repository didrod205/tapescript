// Pure helpers (no Obsidian imports) so they can be unit tested in Node.

export interface Segment {
	start: number;
	end: number;
	text: string;
}

export interface SummaryResult {
	points: string[];
	decisions: string[];
	actions: { task: string; owner?: string }[];
	topics?: string[];
	truncated?: boolean;
}

export interface TapescriptSettings {
	folder: string;
	embedOnStop: boolean;
	skipSeconds: number;
	language: string;
	transcriptFolder: string; // "" = next to the audio file
	licenseKey: string;
	instanceId: string;
	licenseEmail: string;
	licensePlan: string;
	trialId: string;
	trialDay: string;
	trialAudioLeft: number;
	trialSummariesLeft: number;
}

export const DEFAULT_SETTINGS: TapescriptSettings = {
	folder: "Recordings",
	embedOnStop: true,
	skipSeconds: 10,
	language: "",
	transcriptFolder: "",
	licenseKey: "",
	instanceId: "",
	licenseEmail: "",
	licensePlan: "",
	trialId: "",
	trialDay: "",
	trialAudioLeft: 600,
	trialSummariesLeft: 2,
};

export const AUDIO_EXTENSIONS = ["webm", "m4a", "mp3", "wav", "ogg", "oga", "opus", "flac", "aac", "mp4", "3gp"];

export function isAudioExtension(ext: string): boolean {
	return AUDIO_EXTENSIONS.includes(ext.toLowerCase());
}

/** 75 -> "01:15", 3725 -> "1:02:05". Always whole seconds. */
export function formatTime(sec: number): string {
	const s = Math.max(0, Math.floor(sec));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const r = s % 60;
	const pad = (n: number) => String(n).padStart(2, "0");
	return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

/** "1:02:05", "02:05", "125", "2m5s" -> seconds. null if unreadable. */
export function parseTime(v: string | null | undefined): number | null {
	if (v == null) return null;
	const t = String(v).trim();
	if (!t) return null;
	if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
	const colon = t.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:\.\d+)?$/);
	if (colon) {
		const h = Number(colon[1] ?? 0), m = Number(colon[2]), s = Number(colon[3]);
		if (s >= 60 || (colon[1] !== undefined && m >= 60)) return null;
		return h * 3600 + m * 60 + s;
	}
	const hms = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
	if (hms && (hms[1] || hms[2] || hms[3])) return Number(hms[1] ?? 0) * 3600 + Number(hms[2] ?? 0) * 60 + Number(hms[3] ?? 0);
	return null;
}

/** Markdown link that opens the audio at a moment: [01:15](obsidian://tapescript?vault=..&file=..&t=75) */
export function timestampLink(vault: string, path: string, sec: number): string {
	const q = `vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(path)}&t=${Math.max(0, Math.floor(sec))}`;
	return `[${formatTime(sec)}](obsidian://tapescript?${q})`;
}

/** Folder + "Recording 2026-12-02 131005.webm" */
export function recordingPath(folder: string, date: Date, ext: string): string {
	const p = (n: number) => String(n).padStart(2, "0");
	const name = `Recording ${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}.${ext}`;
	const f = normalizeFolder(folder);
	return f ? `${f}/${name}` : name;
}

export function normalizeFolder(folder: string): string {
	return folder.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

export function extensionForMime(mime: string): string {
	const m = mime.toLowerCase();
	if (m.includes("webm")) return "webm";
	if (m.includes("mp4") || m.includes("aac") || m.includes("m4a")) return "m4a";
	if (m.includes("ogg")) return "ogg";
	if (m.includes("wav")) return "wav";
	return "webm";
}

/** Elapsed recording time, not counting pauses. */
export class Stopwatch {
	private startedAt: number | null = null;
	private acc = 0;
	start(now: number) {
		if (this.startedAt === null) this.startedAt = now;
	}
	pause(now: number) {
		if (this.startedAt !== null) {
			this.acc += now - this.startedAt;
			this.startedAt = null;
		}
	}
	get running() {
		return this.startedAt !== null;
	}
	elapsed(now: number): number {
		return (this.acc + (this.startedAt !== null ? now - this.startedAt : 0)) / 1000;
	}
}

/**
 * Split audio into chunks of about `target` seconds, cutting at the quietest
 * 0.25 s window in the last `search` seconds of each chunk so words are not cut in half.
 * Returns sample offsets [start, end) for each chunk.
 */
export function planChunks(samples: Float32Array, rate: number, target = 120, search = 15): [number, number][] {
	const total = samples.length;
	const targetN = Math.floor(target * rate);
	if (total <= targetN + rate * 5) return [[0, total]];
	const win = Math.max(1, Math.floor(rate * 0.25));
	const searchN = Math.floor(search * rate);
	const out: [number, number][] = [];
	let start = 0;
	while (start < total) {
		if (total - start <= targetN + rate * 5) {
			out.push([start, total]);
			break;
		}
		const ideal = start + targetN;
		let best = ideal;
		let bestE = Infinity;
		for (let w = ideal - searchN; w + win <= ideal; w += Math.floor(win / 2)) {
			let e = 0;
			for (let i = w; i < w + win; i += 4) e += samples[i] * samples[i];
			if (e < bestE) {
				bestE = e;
				best = w + Math.floor(win / 2);
			}
		}
		out.push([start, best]);
		start = best;
	}
	return out;
}

/** Downmix channels (already at the target rate) to mono. */
export function downmix(channels: Float32Array[]): Float32Array {
	if (channels.length === 1) return channels[0];
	const n = channels[0].length;
	const out = new Float32Array(n);
	for (const c of channels) for (let i = 0; i < n; i++) out[i] += c[i] / channels.length;
	return out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples: Float32Array, rate: number): Uint8Array {
	const buf = new ArrayBuffer(44 + samples.length * 2);
	const v = new DataView(buf);
	const str = (o: number, s: string) => {
		for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
	};
	str(0, "RIFF");
	v.setUint32(4, 36 + samples.length * 2, true);
	str(8, "WAVE");
	str(12, "fmt ");
	v.setUint32(16, 16, true);
	v.setUint16(20, 1, true);
	v.setUint16(22, 1, true);
	v.setUint32(24, rate, true);
	v.setUint32(28, rate * 2, true);
	v.setUint16(32, 2, true);
	v.setUint16(34, 16, true);
	str(36, "data");
	v.setUint32(40, samples.length * 2, true);
	for (let i = 0; i < samples.length; i++) {
		const x = Math.max(-1, Math.min(1, samples[i]));
		v.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
	}
	return new Uint8Array(buf);
}

export function bytesToBase64(bytes: Uint8Array): string {
	let s = "";
	const step = 0x8000;
	for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(...bytes.subarray(i, i + step));
	return btoa(s);
}

/** Shift chunk-relative segments by the chunk offset and drop exact repeats at chunk edges. */
export function mergeSegments(chunks: { offset: number; segments: Segment[] }[]): Segment[] {
	const out: Segment[] = [];
	for (const c of chunks) {
		for (const s of c.segments) {
			const seg = { start: s.start + c.offset, end: s.end + c.offset, text: s.text.trim() };
			if (!seg.text) continue;
			const prev = out[out.length - 1];
			if (prev && prev.text === seg.text && Math.abs(prev.start - seg.start) < 3) continue;
			out.push(seg);
		}
	}
	return out;
}

/** Join short whisper segments into readable paragraphs that each start with a timestamp. */
export function paragraphs(segments: Segment[], maxSeconds = 45, maxChars = 420): Segment[] {
	const out: Segment[] = [];
	let cur: Segment | null = null;
	for (const s of segments) {
		if (cur && s.start - cur.start < maxSeconds && cur.text.length + s.text.length + 1 <= maxChars) {
			cur.text += " " + s.text;
			cur.end = s.end;
		} else {
			cur = { ...s };
			out.push(cur);
		}
	}
	return out;
}

export function transcriptMarkdown(vault: string, audioPath: string, segments: Segment[], language: string | null): string {
	const lines: string[] = [];
	lines.push("---");
	lines.push(`audio: "[[${audioPath}]]"`);
	if (language) lines.push(`language: ${language}`);
	lines.push("tags: [transcript]");
	lines.push("---");
	lines.push("");
	lines.push(`![[${audioPath}]]`);
	lines.push("");
	lines.push("## Transcript");
	lines.push("");
	if (!segments.length) lines.push("_No speech found._");
	for (const p of paragraphs(segments)) {
		lines.push(`${timestampLink(vault, audioPath, p.start)} ${p.text}`);
		lines.push("");
	}
	return lines.join("\n");
}

export function summaryMarkdown(r: SummaryResult): string {
	const out: string[] = ["## Summary", ""];
	for (const p of r.points) out.push(`- ${p}`);
	if (!r.points.length) out.push("_Nothing to summarize._");
	if (r.decisions.length) {
		out.push("", "## Decisions", "");
		for (const d of r.decisions) out.push(`- ${d}`);
	}
	if (r.actions.length) {
		out.push("", "## Action items", "");
		for (const a of r.actions) out.push(`- [ ] ${a.task}${a.owner ? ` (${a.owner})` : ""}`);
	}
	if (r.truncated) out.push("", "_Only the first part of a very long transcript was summarized._");
	out.push("");
	return out.join("\n");
}

/** Put the summary right above "## Transcript" (or after frontmatter), replacing an older summary block. */
export function insertSummary(note: string, block: string): string {
	let text = note.replace(/## Summary\n[\s\S]*?(?=\n## Transcript\b)/, "").replace(/\n{3,}/g, "\n\n");
	const idx = text.search(/^## Transcript\b/m);
	if (idx >= 0) return text.slice(0, idx) + block + "\n" + text.slice(idx);
	const fm = text.match(/^---\n[\s\S]*?\n---\n/);
	if (fm) return fm[0] + "\n" + block + "\n" + text.slice(fm[0].length).replace(/^\n+/, "");
	return block + "\n" + text;
}

/** Plain transcript text for the summarizer: drop frontmatter, embeds, timestamp links and headings. */
export function transcriptText(note: string): string {
	return note
		.replace(/^---\n[\s\S]*?\n---\n/, "")
		.replace(/## Summary\n[\s\S]*?(?=\n## Transcript\b)/, "")
		.replace(/!\[\[[^\]]*\]\]/g, "")
		.replace(/\[(\d{1,2}:)?\d{1,2}:\d{2}\]\(obsidian:\/\/tapescript\?[^)]*\)/g, "")
		.replace(/^#+ .*$/gm, "")
		.replace(/[ \t]+/g, " ")
		.replace(/\n{2,}/g, "\n")
		.trim();
}

export function parseProtocolParams(p: { [k: string]: string }): { file: string; t: number } | null {
	if (!p.file) return null;
	return { file: p.file, t: parseTime(p.t) ?? 0 };
}

export function transcriptPathFor(audioPath: string, transcriptFolder: string): string {
	const base = audioPath.split("/").pop()!.replace(/\.[^.]+$/, "");
	const dir = normalizeFolder(transcriptFolder) || audioPath.split("/").slice(0, -1).join("/");
	return (dir ? dir + "/" : "") + `${base} transcript.md`;
}
