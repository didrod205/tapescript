import { App, ItemView, MarkdownView, Menu, Modal, Notice, Plugin, PluginSettingTab, Setting, TAbstractFile, TFile, WorkspaceLeaf, normalizePath, setIcon } from "obsidian";
import {
	DEFAULT_SETTINGS, Segment, Stopwatch, TapescriptSettings, extensionForMime, formatTime, insertSummary, isAudioExtension, mergeSegments,
	normalizeFolder, parseProtocolParams, recordingPath, summaryMarkdown, timestampLink, transcriptMarkdown, transcriptPathFor, transcriptText,
} from "./core";
import { Auth, ProError, TRIAL_AUDIO_SECONDS, TRIAL_SUMMARIES, activateLicense, buyUrl, deactivateLicense, newTrialId, summarizeText, transcribeChunk, trialStatus, utcDay } from "./pro";
import { prepareChunks } from "./audio";

const VIEW_TYPE = "tapescript-player";
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];

export default class TapescriptPlugin extends Plugin {
	settings: TapescriptSettings = { ...DEFAULT_SETTINGS };
	recorder: Recorder | null = null;
	statusEl!: HTMLElement;
	lastMarkdownView: MarkdownView | null = null;

	async onload() {
		await this.loadSettings();
		this.registerView(VIEW_TYPE, (leaf) => new PlayerView(leaf, this));

		this.statusEl = this.addStatusBarItem();
		this.statusEl.addClass("tapescript-status");
		this.renderStatus();
		this.registerInterval(
			window.setInterval(() => {
				if (this.recorder) this.renderStatus();
			}, 500),
		);

		this.addRibbonIcon("mic", "Start or stop a voice recording", () => {
			if (this.recorder) void this.stopRecording();
			else void this.startRecording();
		});

		this.addCommand({ id: "start-recording", name: "Start recording", checkCallback: (c) => this.cmd(c, !this.recorder, () => void this.startRecording()) });
		this.addCommand({ id: "stop-recording", name: "Stop recording", checkCallback: (c) => this.cmd(c, !!this.recorder, () => void this.stopRecording()) });
		this.addCommand({ id: "pause-recording", name: "Pause or resume recording", checkCallback: (c) => this.cmd(c, !!this.recorder, () => this.recorder?.togglePause()) });
		this.addCommand({ id: "add-timestamp", name: "Insert timestamp (recording or player)", callback: () => this.insertTimestamp() });
		this.addCommand({
			id: "open-player",
			name: "Open current audio file in player",
			checkCallback: (c) => {
				const f = this.app.workspace.getActiveFile();
				return this.cmd(c, !!f && isAudioExtension(f.extension), () => f && void this.openPlayer(f, 0));
			},
		});
		this.addCommand({ id: "play-pause", name: "Player: play or pause", callback: () => this.player()?.togglePlay() });
		this.addCommand({ id: "skip-back", name: "Player: skip back", callback: () => this.player()?.skip(-this.settings.skipSeconds) });
		this.addCommand({ id: "skip-forward", name: "Player: skip forward", callback: () => this.player()?.skip(this.settings.skipSeconds) });
		this.addCommand({ id: "transcribe", name: "Transcribe audio (Pro)", callback: () => void this.transcribeFromContext() });
		this.addCommand({ id: "summarize", name: "Summarize this transcript (Pro)", callback: () => void this.summarizeActive() });

		this.registerEvent(
			this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
				if (!(file instanceof TFile) || !isAudioExtension(file.extension)) return;
				menu.addItem((i) => i.setTitle("Open in Tapescript player").setIcon("play").onClick(() => void this.openPlayer(file, 0)));
				menu.addItem((i) => i.setTitle("Transcribe with Tapescript").setIcon("file-text").onClick(() => void this.transcribe(file)));
			}),
		);
		this.registerEvent(
			this.app.workspace.on("active-leaf-change", (leaf) => {
				if (leaf?.view instanceof MarkdownView) this.lastMarkdownView = leaf.view;
			}),
		);

		this.registerObsidianProtocolHandler("tapescript", (params) => {
			const p = parseProtocolParams(params);
			if (!p) return;
			const f = this.app.vault.getFileByPath(normalizePath(p.file));
			if (!f) {
				new Notice(`Tapescript: audio file not found: ${p.file}`);
				return;
			}
			void this.openPlayer(f, p.t, true);
		});

		this.addSettingTab(new TapescriptSettingTab(this.app, this));
	}

	onunload() {
		this.recorder?.discard();
	}

	private cmd(checking: boolean, ok: boolean, run: () => void) {
		if (!ok) return false;
		if (!checking) run();
		return true;
	}

	get isPro() {
		return !!(this.settings.licenseKey && this.settings.instanceId);
	}

	/** Free trial left today (UTC), as last reported by the server. */
	get trialAudioLeft(): number {
		return this.settings.trialDay === utcDay() ? this.settings.trialAudioLeft : TRIAL_AUDIO_SECONDS;
	}
	get trialSummariesLeft(): number {
		return this.settings.trialDay === utcDay() ? this.settings.trialSummariesLeft : TRIAL_SUMMARIES;
	}

	trialText(): string {
		const m = Math.floor(this.trialAudioLeft / 60);
		const n = this.trialSummariesLeft;
		return `Free trial today: ${m} min of transcription and ${n} summar${n === 1 ? "y" : "ies"} left`;
	}

	auth(): Auth {
		const s = this.settings;
		return this.isPro ? { key: s.licenseKey, instanceId: s.instanceId } : { trialId: s.trialId };
	}

	async setTrial(audio?: number, summaries?: number) {
		const s = this.settings;
		if (s.trialDay !== utcDay()) {
			s.trialDay = utcDay();
			s.trialAudioLeft = TRIAL_AUDIO_SECONDS;
			s.trialSummariesLeft = TRIAL_SUMMARIES;
		}
		if (audio !== undefined) s.trialAudioLeft = Math.max(0, audio);
		if (summaries !== undefined) s.trialSummariesLeft = Math.max(0, summaries);
		await this.saveSettings();
		this.player()?.updateTrial();
	}

	async loadSettings() {
		this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<TapescriptSettings> | null) };
		if (!this.settings.trialId) {
			this.settings.trialId = newTrialId();
			await this.saveData(this.settings);
		}
	}
	async saveSettings() {
		await this.saveData(this.settings);
	}

	// ---------- editor helpers ----------
	editor() {
		const v = this.app.workspace.getActiveViewOfType(MarkdownView) ?? this.lastMarkdownView;
		return v && v.file ? v : null;
	}

	insertLine(text: string) {
		const v = this.editor();
		if (!v) {
			new Notice("Open a note to insert the timestamp into.");
			return false;
		}
		const ed = v.editor;
		const cur = ed.getCursor();
		const line = ed.getLine(cur.line);
		const prefix = line.trim().length ? "\n" : "";
		ed.replaceRange(prefix + text, { line: cur.line, ch: line.length });
		ed.setCursor({ line: cur.line + (prefix ? 1 : 0), ch: (prefix ? 0 : line.length) + text.length });
		return true;
	}

	insertTimestamp() {
		const vault = this.app.vault.getName();
		if (this.recorder) {
			this.insertLine(`- ${timestampLink(vault, this.recorder.path, this.recorder.elapsed())} `);
			return;
		}
		const p = this.player();
		if (p?.file) {
			this.insertLine(`- ${timestampLink(vault, p.file.path, p.audio.currentTime)} `);
			return;
		}
		new Notice("Start a recording or open an audio file in the Tapescript player first.");
	}

	// ---------- recording ----------
	async startRecording() {
		if (this.recorder) return;
		if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
			new Notice("Recording is not supported on this device.");
			return;
		}
		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch {
			new Notice("Tapescript could not access the microphone. Check the app's microphone permission.");
			return;
		}
		const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
		const path = recordingPath(this.settings.folder, new Date(), extensionForMime(mime || "audio/webm"));
		this.recorder = new Recorder(stream, mime, path, () => this.renderStatus());
		this.recorder.start();
		if (this.settings.embedOnStop) this.insertLine(`![[${path}]]`);
		this.renderStatus();
		new Notice("Recording. Use \"Insert timestamp\" to mark moments.");
	}

	async stopRecording() {
		const r = this.recorder;
		if (!r) return;
		this.recorder = null;
		this.renderStatus();
		const blob = await r.stop();
		const folder = normalizeFolder(this.settings.folder);
		if (folder && !this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
		const file = await this.app.vault.createBinary(r.path, await blob.arrayBuffer());
		new Notice(`Saved ${file.name} (${formatTime(r.elapsed())})`);
	}

	renderStatus() {
		const el = this.statusEl;
		el.empty();
		const r = this.recorder;
		if (!r) {
			el.hide();
			return;
		}
		el.show();
		el.createSpan({ cls: "tapescript-dot" + (r.paused ? " is-paused" : "") });
		el.createSpan({ cls: "tapescript-time", text: formatTime(r.elapsed()) });
		const b = (icon: string, label: string, fn: () => void) => {
			const s = el.createSpan({ cls: "tapescript-sbtn", attr: { "aria-label": label } });
			setIcon(s, icon);
			s.onclick = fn;
		};
		b("flag", "Insert timestamp", () => this.insertTimestamp());
		b(r.paused ? "play" : "pause", r.paused ? "Resume" : "Pause", () => r.togglePause());
		b("square", "Stop and save", () => void this.stopRecording());
	}

	// ---------- player ----------
	player(): PlayerView | null {
		const l = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
		return l && l.view instanceof PlayerView ? l.view : null;
	}

	async openPlayer(file: TFile, t: number, play = false) {
		let leaf: WorkspaceLeaf | null = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null;
		if (!leaf) {
			leaf = this.app.workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await leaf.loadIfDeferred();
		await this.app.workspace.revealLeaf(leaf);
		if (leaf.view instanceof PlayerView) leaf.view.loadAudio(file, t, play);
	}

	// ---------- Pro ----------
	upgrade(reason: string, from = "button") {
		new UpgradeModal(this.app, this, reason, from).open();
	}

	handleProError(e: unknown) {
		if (e instanceof ProError && e.status === 429 && (e.limit === "trial" || e.limit === "trial_busy")) {
			if (e.limit === "trial" && e.trial) void (e.trial.kind === "audio" ? this.setTrial(e.trial.remaining) : this.setTrial(undefined, e.trial.remaining));
			this.upgrade(e.message + " Recording, timestamps and the player stay free.", "limit");
		} else if (e instanceof ProError && e.status === 429) {
			new InfoModal(this.app, "Daily limit reached", e.message + " Your notes and recordings are not affected.").open();
		} else if (e instanceof ProError && e.status === 401) {
			new InfoModal(this.app, "E:LAB Pro needs attention", e.message, () => this.openSettings()).open();
		} else {
			new Notice(`Tapescript: ${(e as Error).message}`);
		}
	}

	openSettings() {
		const s = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		s?.open();
		s?.openTabById(this.manifest.id);
	}

	audioForActiveNote(): TFile | null {
		const f = this.app.workspace.getActiveFile();
		if (!f) return null;
		if (isAudioExtension(f.extension)) return f;
		const cache = this.app.metadataCache.getFileCache(f);
		for (const e of cache?.embeds ?? []) {
			const t = this.app.metadataCache.getFirstLinkpathDest(e.link, f.path);
			if (t && isAudioExtension(t.extension)) return t;
		}
		return null;
	}

	async transcribeFromContext() {
		const f = this.player()?.file ?? this.audioForActiveNote();
		if (!f) {
			new Notice("Open an audio file, or a note that embeds one, then run Transcribe again.");
			return;
		}
		await this.transcribe(f);
	}

	async transcribe(file: TFile) {
		if (!this.isPro && this.trialAudioLeft <= 0) {
			this.upgrade(`You have used today's free transcription (${TRIAL_AUDIO_SECONDS / 60} minutes). It comes back tomorrow (midnight UTC). E:LAB Pro transcribes up to 3 hours a day. Recording, timestamps and the player stay free.`, "limit");
			return;
		}
		const modal = new ProgressModal(this.app, `Transcribing ${file.name}`);
		modal.open();
		try {
			modal.set("Preparing audio…", 0);
			const { duration, chunks } = await prepareChunks(await this.app.vault.readBinary(file));
			if (!this.isPro) {
				const st = await trialStatus(this.settings.trialId);
				if (st?.audio) await this.setTrial(st.audio.remaining, st.ai?.remaining);
				const left = this.trialAudioLeft;
				if (duration > left + 5) {
					modal.close();
					this.upgrade(
						`This recording is ${formatTime(duration)} long. The free trial covers ${Math.floor(left / 60)} min ${Math.floor(left % 60)} s of transcription today (${TRIAL_AUDIO_SECONDS / 60} minutes a day). E:LAB Pro transcribes up to 3 hours a day.`,
						"length",
					);
					return;
				}
			}
			const results: { offset: number; segments: Segment[] }[] = [];
			let language: string | null = null;
			for (let i = 0; i < chunks.length; i++) {
				if (modal.cancelled) return;
				const c = chunks[i];
				modal.set(`Transcribing ${formatTime(c.offset)} of ${formatTime(duration)}`, i / chunks.length);
				let r;
				try {
					r = await transcribeChunk(this.auth(), c.base64, this.settings.language);
				} catch (e) {
					if (!(e instanceof ProError) || e.status !== 503) throw e;
					await sleep(4000);
					r = await transcribeChunk(this.auth(), c.base64, this.settings.language);
				}
				if (r.trial) await this.setTrial(r.trial.remaining);
				language = language ?? r.language;
				results.push({ offset: c.offset, segments: r.segments });
			}
			const md = transcriptMarkdown(this.app.vault.getName(), file.path, mergeSegments(results), language);
			const path = normalizePath(transcriptPathFor(file.path, this.settings.transcriptFolder));
			const dir = path.split("/").slice(0, -1).join("/");
			if (dir && !this.app.vault.getFolderByPath(dir)) await this.app.vault.createFolder(dir);
			const existing = this.app.vault.getFileByPath(path);
			const note = existing ?? (await this.app.vault.create(path, md));
			if (existing) await this.app.vault.modify(existing, md);
			modal.close();
			await this.app.workspace.getLeaf(false).openFile(note);
			new Notice("Transcript ready. Run \"Summarize this transcript\" for a summary and action items.");
		} catch (e) {
			modal.close();
			this.handleProError(e);
		}
	}

	async summarizeActive() {
		const f = this.app.workspace.getActiveFile();
		if (!f || f.extension !== "md") {
			new Notice("Open a transcript note first.");
			return;
		}
		if (!this.isPro && this.trialSummariesLeft <= 0) {
			this.upgrade(`You have used today's free summaries (${TRIAL_SUMMARIES}). They come back tomorrow (midnight UTC). E:LAB Pro gives you up to 150 AI requests a day.`, "limit");
			return;
		}
		const text = transcriptText(await this.app.vault.read(f));
		if (text.length < 40) {
			new Notice("This note has too little text to summarize.");
			return;
		}
		const n = new Notice("Tapescript: writing summary…", 0);
		try {
			const r = await summarizeText(this.auth(), text);
			if (r.trial) await this.setTrial(undefined, r.trial.remaining);
			await this.app.vault.process(f, (s) => insertSummary(s, summaryMarkdown(r)));
			new Notice("Summary added.");
		} catch (e) {
			this.handleProError(e);
		} finally {
			n.hide();
		}
	}
}

function sleep(ms: number) {
	return new Promise((r) => window.setTimeout(r, ms));
}

class Recorder {
	private rec: MediaRecorder;
	private parts: Blob[] = [];
	private watch = new Stopwatch();
	constructor(private stream: MediaStream, mime: string, public path: string, private onChange: () => void) {
		this.rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
		this.rec.ondataavailable = (e) => {
			if (e.data.size) this.parts.push(e.data);
		};
	}
	get paused() {
		return !this.watch.running;
	}
	start() {
		this.rec.start(1000);
		this.watch.start(Date.now());
	}
	elapsed() {
		return this.watch.elapsed(Date.now());
	}
	togglePause() {
		if (this.rec.state === "recording") {
			this.rec.pause();
			this.watch.pause(Date.now());
		} else if (this.rec.state === "paused") {
			this.rec.resume();
			this.watch.start(Date.now());
		}
		this.onChange();
	}
	stop(): Promise<Blob> {
		this.watch.pause(Date.now());
		return new Promise((resolve) => {
			this.rec.onstop = () => {
				this.stream.getTracks().forEach((t) => t.stop());
				resolve(new Blob(this.parts, { type: this.rec.mimeType || "audio/webm" }));
			};
			this.rec.stop();
		});
	}
	discard() {
		try {
			this.rec.stop();
		} catch {
			/* already stopped */
		}
		this.stream.getTracks().forEach((t) => t.stop());
	}
}

class PlayerView extends ItemView {
	file: TFile | null = null;
	audio!: HTMLAudioElement;
	private titleEl!: HTMLElement;
	private timeEl!: HTMLElement;
	private seekEl!: HTMLInputElement;
	private playBtn!: HTMLElement;
	private speedBtn!: HTMLElement;
	private speed = 0;
	private trialEl: HTMLElement | null = null;

	updateTrial() {
		if (!this.trialEl) return;
		this.trialEl.empty();
		if (this.plugin.isPro) return;
		this.trialEl.setText(this.plugin.trialText() + " · ");
		this.trialEl.createEl("a", { text: "Get 3 hours a day with Pro", href: buyUrl("player") });
	}

	constructor(leaf: WorkspaceLeaf, private plugin: TapescriptPlugin) {
		super(leaf);
	}
	getViewType() {
		return VIEW_TYPE;
	}
	getDisplayText() {
		return "Tapescript player";
	}
	getIcon() {
		return "audio-lines";
	}

	async onOpen() {
		const c = this.contentEl;
		c.empty();
		c.addClass("tapescript-player");
		this.titleEl = c.createDiv({ cls: "tapescript-title", text: "No audio loaded" });
		this.audio = c.createEl("audio");
		this.audio.preload = "metadata";
		this.seekEl = c.createEl("input", { cls: "slider tapescript-seek", type: "range" });
		this.seekEl.min = "0";
		this.seekEl.step = "0.1";
		this.seekEl.value = "0";
		this.seekEl.oninput = () => (this.audio.currentTime = Number(this.seekEl.value));
		this.timeEl = c.createDiv({ cls: "tapescript-clock", text: "00:00 / 00:00" });

		const row = c.createDiv({ cls: "tapescript-controls" });
		const btn = (icon: string, label: string, fn: () => void, cls = "") => {
			const b = row.createEl("button", { cls: "tapescript-btn " + cls, attr: { "aria-label": label } });
			setIcon(b, icon);
			b.onclick = fn;
			return b;
		};
		btn("rotate-ccw", `Back ${this.plugin.settings.skipSeconds}s`, () => this.skip(-this.plugin.settings.skipSeconds));
		this.playBtn = btn("play", "Play", () => this.togglePlay(), "mod-cta");
		btn("rotate-cw", `Forward ${this.plugin.settings.skipSeconds}s`, () => this.skip(this.plugin.settings.skipSeconds));
		this.speedBtn = row.createEl("button", { cls: "tapescript-btn tapescript-speed", text: "1×", attr: { "aria-label": "Playback speed" } });
		this.speedBtn.onclick = () => {
			this.speed = (this.speed + 1) % SPEEDS.length;
			this.audio.playbackRate = SPEEDS[this.speed];
			this.speedBtn.setText(`${SPEEDS[this.speed]}×`);
		};

		const actions = c.createDiv({ cls: "tapescript-actions" });
		const act = (icon: string, text: string, fn: () => void, pro = false) => {
			const b = actions.createEl("button", { cls: "tapescript-action" });
			const i = b.createSpan({ cls: "tapescript-action-icon" });
			setIcon(i, icon);
			b.createSpan({ text });
			if (pro && !this.plugin.isPro) b.createSpan({ cls: "tapescript-pro-badge", text: "PRO" });
			b.onclick = fn;
		};
		act("flag", "Insert timestamp into note", () => this.plugin.insertTimestamp());
		act("file-text", "Transcribe with timestamps", () => this.file && void this.plugin.transcribe(this.file), true);
		act("sparkles", "Summarize transcript", () => void this.plugin.summarizeActive(), true);
		this.trialEl = c.createDiv({ cls: "tapescript-trial" });
		this.updateTrial();

		c.createDiv({
			cls: "tapescript-hint",
			text: "Click any timestamp link in a note to jump here. Tip: give \"Insert timestamp\" a hotkey.",
		});

		const sync = () => {
			const d = isFinite(this.audio.duration) ? this.audio.duration : 0;
			this.seekEl.max = String(d || 0);
			this.seekEl.value = String(this.audio.currentTime);
			this.seekEl.setCssProps({ "--slider-fill-ratio": String(d ? this.audio.currentTime / d : 0) });
			this.timeEl.setText(`${formatTime(this.audio.currentTime)} / ${formatTime(d)}`);
			setIcon(this.playBtn, this.audio.paused ? "play" : "pause");
		};
		["timeupdate", "loadedmetadata", "play", "pause", "durationchange"].forEach((ev) => this.registerDomEvent(this.audio, ev as keyof HTMLElementEventMap, sync));
	}

	loadAudio(file: TFile, t: number, play: boolean) {
		const seek = () => {
			this.audio.currentTime = t;
			if (play) void this.audio.play();
		};
		if (this.file?.path !== file.path) {
			this.file = file;
			this.titleEl.setText(file.basename);
			this.audio.src = this.app.vault.getResourcePath(file);
			this.audio.playbackRate = SPEEDS[this.speed];
			this.audio.addEventListener("loadedmetadata", seek, { once: true });
		} else seek();
	}

	togglePlay() {
		if (!this.file) return;
		if (this.audio.paused) void this.audio.play();
		else this.audio.pause();
	}

	skip(s: number) {
		if (!this.file) return;
		this.audio.currentTime = Math.max(0, Math.min(this.audio.duration || 0, this.audio.currentTime + s));
	}

	async onClose() {
		this.audio?.pause();
	}
}

class ProgressModal extends Modal {
	cancelled = false;
	private label!: HTMLElement;
	private bar!: HTMLElement;
	constructor(app: App, private heading: string) {
		super(app);
	}
	onOpen() {
		this.titleEl.setText(this.heading);
		this.label = this.contentEl.createDiv({ cls: "tapescript-progress-label" });
		const track = this.contentEl.createDiv({ cls: "tapescript-progress" });
		this.bar = track.createDiv({ cls: "tapescript-progress-bar" });
		new Setting(this.contentEl).addButton((b) =>
			b.setButtonText("Cancel").onClick(() => {
				this.cancelled = true;
				this.close();
			}),
		);
	}
	set(text: string, frac: number) {
		this.label.setText(text);
		this.bar.setCssProps({ width: `${Math.round(frac * 100)}%` });
	}
	onClose() {
		this.cancelled = true;
		this.contentEl.empty();
	}
}

class UpgradeModal extends Modal {
	constructor(app: App, private plugin: TapescriptPlugin, private reason: string, private from = "button") {
		super(app);
	}
	onOpen() {
		const c = this.contentEl;
		this.titleEl.setText(this.from === "limit" ? "Free trial used up for today" : this.from === "length" ? "Longer than today's free trial" : "This is an E:LAB Pro feature");
		c.addClass("tapescript-upgrade");
		c.createEl("p", { text: this.reason });
		const ul = c.createEl("ul");
		["Transcripts with clickable timestamps, no API key needed", "AI summary, decisions and action items", "Up to 3 hours of audio a day", "The same key also unlocks Pro in Vault Tidy, Tighten, Paste Kit and Mindline"].forEach((t) =>
			ul.createEl("li", { text: t }),
		);
		c.createEl("p", { cls: "tapescript-muted", text: "$29/year ($2.42 a month) or $4/month. 30-day money-back guarantee, cancel anytime. Your key appears right after checkout." });
		new Setting(c)
			.addButton((b) =>
				b.setButtonText("I have a key").onClick(() => {
					this.close();
					this.plugin.openSettings();
				}),
			)
			.addButton((b) =>
				b
					.setButtonText("See plans")
					.setCta()
					.onClick(() => {
						window.open(buyUrl(this.from));
						this.close();
					}),
			);
	}
	onClose() {
		this.contentEl.empty();
	}
}

class InfoModal extends Modal {
	constructor(app: App, private heading: string, private body: string, private settings?: () => void) {
		super(app);
	}
	onOpen() {
		this.titleEl.setText(this.heading);
		this.contentEl.createEl("p", { text: this.body });
		const s = new Setting(this.contentEl);
		if (this.settings)
			s.addButton((b) =>
				b.setButtonText("Open settings").onClick(() => {
					this.close();
					this.settings?.();
				}),
			);
		s.addButton((b) => b.setButtonText("OK").setCta().onClick(() => this.close()));
	}
	onClose() {
		this.contentEl.empty();
	}
}

class TapescriptSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: TapescriptPlugin) {
		super(app, plugin);
	}

	private async deactivate() {
		const s = this.plugin.settings;
		await deactivateLicense(s.licenseKey, s.instanceId);
		s.licenseKey = s.instanceId = s.licenseEmail = s.licensePlan = "";
		await this.plugin.saveSettings();
		this.display();
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;
		const save = () => void this.plugin.saveSettings();

		new Setting(containerEl)
			.setName("Recordings folder")
			.setDesc("New recordings are saved here.")
			.addText((t) =>
				t
					.setPlaceholder("Recordings")
					.setValue(s.folder)
					.onChange((v) => {
						s.folder = v;
						save();
					}),
			);
		new Setting(containerEl)
			.setName("Embed the recording in the note")
			.setDesc("When you start recording, an embed of the new audio file is added at the cursor.")
			.addToggle((t) =>
				t.setValue(s.embedOnStop).onChange((v) => {
					s.embedOnStop = v;
					save();
				}),
			);
		new Setting(containerEl)
			.setName("Skip interval")
			.setDesc("Seconds the player jumps back or forward.")
			.addDropdown((d) => {
				for (const n of [5, 10, 15, 30]) d.addOption(String(n), `${n} seconds`);
				d.setValue(String(s.skipSeconds)).onChange((v) => {
					s.skipSeconds = Number(v);
					save();
				});
			});

		new Setting(containerEl).setName("Transcription (Pro)").setHeading();
		new Setting(containerEl)
			.setName("Language")
			.setDesc("Leave on auto unless the language is often guessed wrong.")
			.addDropdown((d) => {
				const langs: [string, string][] = [["", "Auto-detect"], ["en", "English"], ["de", "German"], ["fr", "French"], ["es", "Spanish"], ["it", "Italian"], ["pt", "Portuguese"], ["nl", "Dutch"], ["pl", "Polish"], ["ru", "Russian"], ["uk", "Ukrainian"], ["tr", "Turkish"], ["ja", "Japanese"], ["ko", "Korean"], ["zh", "Chinese"], ["hi", "Hindi"], ["ar", "Arabic"]];
				for (const [k, v] of langs) d.addOption(k, v);
				d.setValue(s.language).onChange((v) => {
					s.language = v;
					save();
				});
			});
		new Setting(containerEl)
			.setName("Transcript folder")
			.setDesc("Leave empty to save each transcript next to its audio file.")
			.addText((t) =>
				t
					.setPlaceholder("Next to the audio")
					.setValue(s.transcriptFolder)
					.onChange((v) => {
						s.transcriptFolder = v;
						save();
					}),
			);

		new Setting(containerEl).setName("E:LAB Pro").setHeading();
		const box = containerEl.createDiv({ cls: "tapescript-pro-box" });
		if (this.plugin.isPro) {
			box.createEl("p", { text: `Pro is active${s.licenseEmail ? ` for ${s.licenseEmail}` : ""}. Thanks for supporting E:LAB.` });
			new Setting(containerEl)
				.setName("License key")
				.setDesc(s.licenseKey.replace(/^(VT-\w{5})-.*$/, "$1-•••••-•••••-•••••"))
				.addButton((b) =>
					b.setButtonText("Deactivate on this device").onClick(() => void this.deactivate()),
				);
		} else {
			box.createEl("p", {
				text: "Recording, timestamps and the player are free forever. Pro adds transcription and AI summaries, which run on our server (Cloudflare). One E:LAB Pro key also unlocks Pro in Vault Tidy, Tighten, Paste Kit and Mindline.",
			});
			box.createEl("p", { cls: "tapescript-trial", text: `${this.plugin.trialText()} (no key needed, resets at midnight UTC).` });
			box.createEl("p", { cls: "tapescript-muted", text: "$29/year ($2.42 a month) or $4/month · 30-day money-back guarantee · Already have a Vault Tidy Pro key? It works here too." });
			let key = "";
			new Setting(containerEl)
				.setName("License key")
				.setDesc("Paste your E:LAB Pro (Vault Tidy Pro) key.")
				.addText((t) => t.setPlaceholder("VT-XXXXX-XXXXX-XXXXX-XXXXX").onChange((v) => (key = v.trim())))
				.addButton((b) =>
					b
						.setButtonText("Activate")
						.setCta()
						.onClick(() => void (async () => {
							if (!key) return;
							b.setDisabled(true);
							try {
								const r = await activateLicense(key, `Tapescript on ${this.app.vault.getName()}`);
								s.licenseKey = key.toUpperCase();
								s.instanceId = r.instanceId;
								s.licenseEmail = r.email ?? "";
								s.licensePlan = r.plan ?? "";
								await this.plugin.saveSettings();
								new Notice("E:LAB Pro activated.");
								this.display();
							} catch (e) {
								new Notice((e as Error).message);
								b.setDisabled(false);
							}
						})()),
				);
			new Setting(containerEl).setName("Get E:LAB Pro").addButton((b) => b.setButtonText("See plans").onClick(() => window.open(buyUrl("settings"))));
		}
	}
}
