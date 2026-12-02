// Minimal browser shim of the Obsidian API, used only for local UI screenshots.
import { createElement, Mic, Play, Pause, Square, Flag, RotateCcw, RotateCw, FileText, Sparkles, AudioLines } from "lucide";

type DomInfo = { cls?: string | string[]; text?: string; attr?: Record<string, string>; type?: string; value?: string; placeholder?: string };
function applyInfo(el: HTMLElement, o?: DomInfo) {
	if (!o) return;
	if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
	if (o.text !== undefined) el.textContent = o.text;
	if (o.attr) for (const [k, v] of Object.entries(o.attr)) el.setAttribute(k, v);
	if (o.type) (el as HTMLInputElement).type = o.type;
	if (o.value !== undefined) (el as HTMLInputElement).value = o.value;
	if (o.placeholder) (el as HTMLInputElement).placeholder = o.placeholder;
}
const P = HTMLElement.prototype as any;
P.createEl = function (tag: string, o?: DomInfo) { const el = document.createElement(tag); applyInfo(el, o); this.appendChild(el); return el; };
P.createDiv = function (o?: DomInfo) { return this.createEl("div", o); };
P.createSpan = function (o?: DomInfo) { return this.createEl("span", o); };
P.empty = function () { this.innerHTML = ""; };
P.setText = function (t: string) { this.textContent = t; };
P.addClass = function (...c: string[]) { this.classList.add(...c); };
P.removeClass = function (...c: string[]) { this.classList.remove(...c); };
P.toggleClass = function (c: string, v: boolean) { this.classList.toggle(c, v); };
P.setAttr = function (k: string, v: string) { this.setAttribute(k, v); };
P.hide = function () { this.style.display = "none"; };
P.show = function () { this.style.display = ""; };
P.setCssProps = function (o: Record<string, string>) { for (const [k, v] of Object.entries(o)) this.style.setProperty(k, v); };

const ICONS: Record<string, any> = { mic: Mic, play: Play, pause: Pause, square: Square, flag: Flag, "rotate-ccw": RotateCcw, "rotate-cw": RotateCw, "file-text": FileText, sparkles: Sparkles, "audio-lines": AudioLines };
export function setIcon(el: HTMLElement, name: string) {
	el.innerHTML = "";
	const node = ICONS[name];
	if (node) { const svg = createElement(node); svg.setAttribute("class", "svg-icon"); el.appendChild(svg); }
}

export class Notice {
	constructor(msg: string) {
		let c = document.querySelector(".notice-container") as HTMLElement | null;
		if (!c) c = (document.body as any).createDiv({ cls: "notice-container" });
		const n = (c as any).createDiv({ cls: "notice", text: msg });
		(window as any).__notices = [...((window as any).__notices ?? []), msg];
		this.el = n;
		setTimeout(() => n.remove(), 4000);
	}
	el: HTMLElement;
	hide() { this.el.remove(); }
}


export function normalizePath(p: string) { return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, ""); }
export async function requestUrl(o: { url: string; method?: string; body?: string; headers?: Record<string, string>; contentType?: string }) {
	const r = await fetch(o.url, { method: o.method ?? "GET", body: o.body, headers: { ...(o.headers ?? {}), ...(o.contentType ? { "content-type": o.contentType } : {}) } });
	const text = await r.text();
	let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
	return { status: r.status, text, json };
}

export class TAbstractFile { constructor(public path: string) {} get name() { return this.path.split("/").pop()!; } }
export class TFile extends TAbstractFile {
	stat = { mtime: 0, ctime: 0, size: 0 };
	get extension() { return this.name.split(".").pop()!; }
	get basename() { return this.name.replace(/\.[^.]+$/, ""); }
}
export class Menu {}

type Listener = (...a: any[]) => void;
class Events {
	private l = new Map<string, Listener[]>();
	on(n: string, fn: Listener) { this.l.set(n, [...(this.l.get(n) ?? []), fn]); return { n, fn }; }
	trigger(n: string, ...a: any[]) { (this.l.get(n) ?? []).forEach((f) => f(...a)); }
}

export class Vault extends Events {
	files = new Map<string, { f: TFile; text?: string; bin?: ArrayBuffer; url?: string }>();
	folders = new Set<string>();
	getName() { return "Work"; }
	addUrlFile(path: string, url: string) { const f = new TFile(path); this.files.set(path, { f, url }); return f; }
	addText(path: string, text: string) { const f = new TFile(path); this.files.set(path, { f, text }); return f; }
	getFileByPath(p: string) { return this.files.get(p)?.f ?? null; }
	getFolderByPath(p: string) { return this.folders.has(p) ? { path: p } : null; }
	async createFolder(p: string) { this.folders.add(p); }
	async createBinary(p: string, b: ArrayBuffer) { const f = new TFile(p); this.files.set(p, { f, bin: b, url: URL.createObjectURL(new Blob([b])) }); this.trigger("create", f); return f; }
	async create(p: string, t: string) { return this.addText(p, t); }
	async modify(f: TFile, t: string) { this.files.get(f.path)!.text = t; }
	async read(f: TFile) { return this.files.get(f.path)!.text ?? ""; }
	async process(f: TFile, fn: (s: string) => string) { const e = this.files.get(f.path)!; e.text = fn(e.text ?? ""); this.trigger("modify", f); return e.text; }
	async readBinary(f: TFile) { const e = this.files.get(f.path)!; if (e.bin) return e.bin; return await (await fetch(e.url!)).arrayBuffer(); }
	getResourcePath(f: TFile) { return this.files.get(f.path)!.url ?? ""; }
}

export class MetadataCache extends Events {
	embeds = new Map<string, { link: string }[]>();
	constructor(private app: App) { super(); }
	getFileCache(f: TFile) { return { embeds: this.embeds.get(f.path) }; }
	getFirstLinkpathDest(l: string) { return this.app.vault.getFileByPath(l); }
}

export class Editor {
	lines: string[] = [""]; cur = { line: 0, ch: 0 };
	getCursor() { return { ...this.cur }; }
	getLine(n: number) { return this.lines[n] ?? ""; }
	setCursor(c: { line: number; ch: number }) { this.cur = c; }
	replaceRange(text: string, at: { line: number; ch: number }) {
		const l = this.lines[at.line] ?? "";
		const merged = (l.slice(0, at.ch) + text + l.slice(at.ch)).split("\n");
		this.lines.splice(at.line, 1, ...merged);
		(window as any).__onEdit?.(this.lines.join("\n"));
	}
}
export class View extends Events {}
export class MarkdownView extends View { editor = new Editor(); constructor(public file: TFile) { super(); } }

export class WorkspaceLeaf {
	view: any = null;
	constructor(public app: App, public container: HTMLElement) {}
	async setViewState(s: { type: string }) {
		const ctor = this.app.workspace.viewCreators.get(s.type)!;
		this.view = ctor(this);
		this.container.innerHTML = "";
		this.container.appendChild(this.view.containerEl);
		await this.view.onOpen();
	}
	async loadIfDeferred() {}
	async openFile(f: TFile) { this.app.workspace.active = f; this.app.workspace.trigger("file-open", f); }
}

export class Workspace extends Events {
	viewCreators = new Map<string, (l: WorkspaceLeaf) => any>();
	leaves: WorkspaceLeaf[] = [];
	active: TFile | null = null;
	md: MarkdownView | null = null;
	constructor(private app: App, private right: HTMLElement) { super(); }
	getLeavesOfType(t: string) { return this.leaves.filter((l) => l.view?.getViewType?.() === t); }
	getRightLeaf() { const l = new WorkspaceLeaf(this.app, this.right); this.leaves.push(l); return l; }
	getLeaf() { return new WorkspaceLeaf(this.app, document.createElement("div")); }
	async revealLeaf() {}
	getActiveFile() { return this.active; }
	getActiveViewOfType() { return this.md; }
	onLayoutReady(fn: () => void) { setTimeout(fn, 0); }
}

export class App {
	vault: Vault; metadataCache: MetadataCache; workspace: Workspace;
	constructor(right: HTMLElement) {
		this.vault = new Vault();
		this.metadataCache = new MetadataCache(this);
		this.workspace = new Workspace(this, right);
	}
}

export class Component {
	registerEvent() {} register() {} registerInterval(n: number) { return n; }
	registerDomEvent(el: HTMLElement, ev: string, fn: any) { el.addEventListener(ev, fn); }
}

export class ItemView extends Component {
	containerEl: HTMLElement; contentEl: HTMLElement; app: App;
	constructor(public leaf: WorkspaceLeaf) {
		super();
		this.app = leaf.app;
		this.containerEl = document.createElement("div");
		this.containerEl.className = "workspace-leaf-content";
		const h = (this.containerEl as any).createDiv({ cls: "view-header" });
		h.createDiv({ cls: "view-header-title", text: "Tapescript player" });
		this.contentEl = (this.containerEl as any).createDiv({ cls: "view-content" });
	}
	async onOpen() {}
}

export class Modal {
	containerEl: HTMLElement; modalEl: HTMLElement; titleEl: HTMLElement; contentEl: HTMLElement;
	constructor(public app: App) {
		this.containerEl = document.createElement("div"); this.containerEl.className = "modal-container mod-dim";
		(this.containerEl as any).createDiv({ cls: "modal-bg" });
		this.modalEl = (this.containerEl as any).createDiv({ cls: "modal" });
		(this.modalEl as any).createDiv({ cls: "modal-close-button" });
		const h = (this.modalEl as any).createDiv({ cls: "modal-header" });
		this.titleEl = h.createDiv({ cls: "modal-title" });
		this.contentEl = (this.modalEl as any).createDiv({ cls: "modal-content" });
	}
	open() { document.body.appendChild(this.containerEl); (this as any).onOpen?.(); }
	close() { this.containerEl.remove(); (this as any).onClose?.(); }
}

class Comp { constructor(public el: HTMLElement) {} }
class TextComponent extends Comp {
	inputEl: HTMLInputElement;
	constructor(p: HTMLElement, tag = "input") { super(p); this.inputEl = (p as any).createEl(tag, tag === "input" ? { type: "text" } : {}); }
	setValue(v: string) { this.inputEl.value = v; return this; }
	setPlaceholder(v: string) { this.inputEl.placeholder = v; return this; }
	onChange(fn: (v: string) => any) { this.inputEl.addEventListener("input", () => fn(this.inputEl.value)); return this; }
}
class ToggleComponent extends Comp {
	toggleEl: HTMLElement; private v = false; private fn?: (v: boolean) => any;
	constructor(p: HTMLElement) { super(p); this.toggleEl = (p as any).createDiv({ cls: "checkbox-container" }); this.toggleEl.createEl("input", { type: "checkbox" } as any); this.toggleEl.onclick = () => this.setValue(!this.v, true); }
	setValue(v: boolean, fire = false) { this.v = v; this.toggleEl.classList.toggle("is-enabled", v); if (fire) this.fn?.(v); return this; }
	onChange(fn: (v: boolean) => any) { this.fn = fn; return this; }
}
class DropdownComponent extends Comp {
	selectEl: HTMLSelectElement;
	constructor(p: HTMLElement) { super(p); this.selectEl = (p as any).createEl("select", { cls: "dropdown" }); }
	addOption(v: string, t: string) { const o = document.createElement("option"); o.value = v; o.textContent = t; this.selectEl.appendChild(o); return this; }
	setValue(v: string) { this.selectEl.value = v; return this; }
	onChange(fn: (v: string) => any) { this.selectEl.addEventListener("change", () => fn(this.selectEl.value)); return this; }
}
class ButtonComponent extends Comp {
	buttonEl: HTMLButtonElement;
	constructor(p: HTMLElement) { super(p); this.buttonEl = (p as any).createEl("button"); }
	setButtonText(t: string) { this.buttonEl.textContent = t; return this; }
	setCta() { this.buttonEl.classList.add("mod-cta"); return this; }
	setDisabled(d: boolean) { this.buttonEl.disabled = d; return this; }
	onClick(fn: () => any) { this.buttonEl.addEventListener("click", fn); return this; }
}

export class Setting {
	settingEl: HTMLElement; private nameEl: HTMLElement; private descEl: HTMLElement; private controlEl: HTMLElement;
	constructor(parent: HTMLElement) {
		this.settingEl = (parent as any).createDiv({ cls: "setting-item" });
		const info = (this.settingEl as any).createDiv({ cls: "setting-item-info" });
		this.nameEl = info.createDiv({ cls: "setting-item-name" });
		this.descEl = info.createDiv({ cls: "setting-item-description" });
		this.controlEl = (this.settingEl as any).createDiv({ cls: "setting-item-control" });
	}
	setName(n: string) { this.nameEl.textContent = n; return this; }
	setDesc(d: string) { this.descEl.textContent = d; return this; }
	setHeading() { this.settingEl.classList.add("setting-item-heading"); return this; }
	addText(cb: (t: TextComponent) => any) { cb(new TextComponent(this.controlEl)); return this; }
	addToggle(cb: (t: ToggleComponent) => any) { cb(new ToggleComponent(this.controlEl)); return this; }
	addDropdown(cb: (t: DropdownComponent) => any) { cb(new DropdownComponent(this.controlEl)); return this; }
	addButton(cb: (t: ButtonComponent) => any) { cb(new ButtonComponent(this.controlEl)); return this; }
}

export class Plugin extends Component {
	app: App; manifest: any; private data: any = null;
	constructor(app: App, manifest: any) { super(); this.app = app; this.manifest = manifest; }
	registerView(t: string, fn: (l: WorkspaceLeaf) => any) { this.app.workspace.viewCreators.set(t, fn); }
	registerObsidianProtocolHandler(a: string, fn: any) { (window as any).__protocol = fn; }
	addRibbonIcon() {}
	addCommand(c: { id: string; callback?: () => any; checkCallback?: (c: boolean) => any }) { ((window as any).__commands ??= {})[c.id] = c.callback ?? (() => c.checkCallback!(false)); }
	addSettingTab(t: any) { (window as any).__settingTab = t; }
	addStatusBarItem() { return (document.getElementById("statusbar") as any).createDiv({ cls: "status-bar-item" }); }
	async loadData() { return this.data; }
	async saveData(d: any) { this.data = JSON.parse(JSON.stringify(d)); }
}

export class PluginSettingTab {
	containerEl: HTMLElement;
	constructor(public app: App, public plugin: Plugin) { this.containerEl = document.createElement("div"); this.containerEl.className = "vertical-tab-content"; }
}
