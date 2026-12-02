import { App, MarkdownView, TFile } from "obsidian";
import Plugin from "../src/main";
import { timestampLink, summaryMarkdown, transcriptMarkdown } from "../src/core";

const q = new URLSearchParams(location.search);
const editor = document.getElementById("editor")!;

function esc(s: string) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
function inline(s: string) {
	return esc(s).replace(/\[([^\]]+)\]\((obsidian:[^)]+)\)/g, '<a class="external-link tapescript-demo-ts" href="#">$1</a>').replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}
function render(md: string) {
	const body = md.replace(/^---\n[\s\S]*?\n---\n/, "");
	const props = (md.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "").split("\n").filter(Boolean);
	let h = "";
	if (props.length) h += `<div class="metadata-container"><div class="metadata-properties-heading">Properties</div>${props.map((p) => { const [k, ...v] = p.split(":"); return `<div class="metadata-property"><span class="mp-key">${esc(k)}</span><span class="mp-val">${esc(v.join(":").trim().replace(/^"|"$/g, ""))}</span></div>`; }).join("")}</div>`;
	for (const line of body.split("\n")) {
		if (/^!\[\[/.test(line)) h += `<div class="demo-embed"><span class="demo-play">▶</span><span>0:00 / ${q.get("dur") ?? "31:47"}</span><span class="demo-track"></span><span>${esc(line.slice(3, -2).split("/").pop()!)}</span></div>`;
		else if (/^## /.test(line)) h += `<h2>${esc(line.slice(3))}</h2>`;
		else if (/^# /.test(line)) h += `<h1>${esc(line.slice(2))}</h1>`;
		else if (/^- \[ \] /.test(line)) h += `<div class="demo-task"><input type="checkbox" class="task-list-item-checkbox"> ${inline(line.slice(6))}</div>`;
		else if (/^- /.test(line)) h += `<ul><li>${inline(line.slice(2))}</li></ul>`;
		else if (line.trim()) h += `<p>${inline(line)}</p>`;
	}
	return h;
}

const V = "Work";
const REC = "Recordings/Weekly sync 2026-12-02.mp3";
const ts = (t: number) => timestampLink(V, REC, t);
const meetingNote = `# Weekly sync, Dec 2
![[${REC}]]
**Attendees:** Maya, Jon, Priya
- ${ts(94)} Launch date: Maya wants to wait for the QA pass
- ${ts(412)} Pricing page still shows the old annual price
- ${ts(1033)} Jon: onboarding emails are ready for review
- ${ts(1498)} Decision on the referral program, revisit next week`;

(async () => {
	const app = new App(document.getElementById("right")!);
	(window as any).app = app;
	const audioSrc = URL.createObjectURL(await (await fetch(q.get("audio") ?? "demo32.mp3")).blob());
	const rec = app.vault.addUrlFile(REC, audioSrc);
	const note = app.vault.addText("Meetings/Weekly sync 2026-12-02.md", meetingNote);
	app.metadataCache.embeds.set(note.path, [{ link: REC }]);
	app.workspace.active = note;
	const mv = new MarkdownView(note);
	mv.editor.lines = meetingNote.split("\n");
	mv.editor.cur = { line: mv.editor.lines.length - 1, ch: mv.editor.lines[mv.editor.lines.length - 1].length };
	app.workspace.md = mv;
	(window as any).__onEdit = (t: string) => { editor.innerHTML = render(t); };
	editor.innerHTML = render(meetingNote);

	const plugin = new (Plugin as any)(app, { dir: ".obsidian/plugins/tapescript", id: "tapescript" });
	await plugin.onload();
	(window as any).plugin = plugin;
	if (q.get("key")) { plugin.settings.licenseKey = q.get("key"); plugin.settings.instanceId = q.get("inst") ?? "test"; plugin.settings.licenseEmail = "maya@example.com"; }
	await plugin.openPlayer(rec, Number(q.get("t") ?? 1802));

	if (q.get("rec")) {
		// fake microphone: quiet tone
		const ctx = new AudioContext();
		const osc = ctx.createOscillator(); const g = ctx.createGain(); g.gain.value = 0.05;
		const dest = ctx.createMediaStreamDestination(); osc.connect(g).connect(dest); osc.start();
		(navigator.mediaDevices as any).getUserMedia = async () => dest.stream;
		app.workspace.md = null;
		await plugin.startRecording();
		app.workspace.md = mv;
	}
	if (q.get("upgrade")) { plugin.settings.licenseKey = ""; await plugin.transcribe(rec); }
	if (q.get("transcript")) {
		const segs = [
			[94, "Okay, so on the launch date. I'd rather wait for the QA pass before we commit to Friday. If QA signs off on Wednesday, we ship Friday."],
			[131, "That works for me. Priya, can QA realistically finish by Wednesday?"],
			[148, "Yes, if nobody adds new features this week. I'll send the test plan today."],
			[412, "Next thing, the pricing page still shows last year's annual price. Someone needs to fix that before launch."],
			[436, "I'll take it. I'll update the pricing page by Wednesday."],
			[1033, "Onboarding emails are ready. I need two people to review them, ideally before Thursday."],
		].map(([s, t]) => ({ start: s as number, end: (s as number) + 20, text: t as string }));
		const md = transcriptMarkdown(V, REC, segs, "en").replace("## Transcript", summaryMarkdown({ points: ["Launch stays planned for Friday if QA signs off on Wednesday.", "The pricing page still shows the old annual price and must be fixed before launch.", "Onboarding emails are written and need two reviewers."], decisions: ["Ship on Friday only after the QA pass"], actions: [{ task: "Send the QA test plan", owner: "Priya" }, { task: "Update the pricing page by Wednesday", owner: "Maya" }, { task: "Review the onboarding emails before Thursday", owner: "" }] }) + "\n## Transcript");
		const tf = app.vault.addText("Recordings/Weekly sync 2026-12-02 transcript.md", md);
		app.workspace.active = tf;
		document.getElementById("tab-title")!.textContent = "Weekly sync 2026-12-02 transcript";
		editor.innerHTML = `<h1 class="inline-title">Weekly sync 2026-12-02 transcript</h1>` + render(md);
	}
	if (q.get("settings")) {
		const tab = (window as any).__settingTab; tab.display();
		const r = document.getElementById("right")!; r.innerHTML = ""; r.appendChild(tab.containerEl); r.style.width = "640px";
	}
	if (q.get("e2e")) {
		const t0 = Date.now();
		app.workspace.leaves = app.workspace.leaves.filter(() => false);
		const file = app.vault.addUrlFile("Recordings/long test.mp3", q.get("e2e")!);
		app.vault.create = async (p: string, t: string) => { (window as any).__transcriptPath = p; return app.vault.addText(p, t); };
		await plugin.transcribe(file);
		const tf = app.vault.getFileByPath((window as any).__transcriptPath) as TFile;
		app.workspace.active = tf;
		await plugin.summarizeActive();
		(window as any).__e2e = { ms: Date.now() - t0, text: await app.vault.read(tf) };
	}
	(window as any).__ready = true;
})();
