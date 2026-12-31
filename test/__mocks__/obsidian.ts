// A stand-in for the `obsidian` package (which ships types only) with just what the tested
// modules use at run time.

export class TFile {
  name: string;
  basename: string;
  extension: string;
  stat: { mtime: number; size: number; ctime: number };
  constructor(
    public path: string,
    mtime = 1,
  ) {
    const name = path.split("/").pop() ?? path;
    this.name = name;
    const dot = name.lastIndexOf(".");
    this.basename = dot > 0 ? name.slice(0, dot) : name;
    this.extension = dot > 0 ? name.slice(dot + 1) : "";
    this.stat = { mtime, size: 1, ctime: 0 };
  }
}

interface Cache {
  tags?: { tag: string }[];
  frontmatter?: Record<string, unknown>;
}

/** As Obsidian's: inline tags, then frontmatter `tags`/`tag`, each with a `#`. */
export function getAllTags(cache: Cache): string[] | null {
  const out: string[] = [];
  for (const t of cache.tags ?? []) out.push(t.tag);
  for (const key of ["tags", "tag"]) {
    const value = cache.frontmatter?.[key];
    const list = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split(/[\s,]+/)
        : [];
    for (const t of list) if (typeof t === "string" && t) out.push(t.startsWith("#") ? t : "#" + t);
  }
  return out;
}

// --- Enough of the plugin API to load the plugin, open its views and draw its settings. ---

type Callback = (...args: unknown[]) => unknown;

// Obsidian's additions to the DOM, which the views use.
if (typeof HTMLElement !== "undefined") {
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
  proto["empty"] = function (this: HTMLElement) {
    this.replaceChildren();
  };
  proto["addClass"] = function (this: HTMLElement, ...cls: string[]) {
    this.classList.add(...cls);
  };
  proto["createEl"] = function (
    this: HTMLElement,
    tag: string,
    o?: { cls?: string; text?: string },
  ) {
    const el = this.ownerDocument.createElement(tag);
    if (o?.cls) el.className = o.cls;
    if (o?.text !== undefined) el.textContent = o.text;
    this.appendChild(el);
    return el;
  };
  proto["createDiv"] = function (this: HTMLElement, o?: { cls?: string; text?: string }) {
    return (this as unknown as { createEl: Callback }).createEl("div", o);
  };
  proto["createSpan"] = function (this: HTMLElement, o?: { cls?: string; text?: string }) {
    return (this as unknown as { createEl: Callback }).createEl("span", o);
  };
  proto["toggleClass"] = function (this: HTMLElement, cls: string, on: boolean) {
    this.classList.toggle(cls, on);
  };
  proto["setText"] = function (this: HTMLElement, text: string) {
    this.textContent = text;
  };
  proto["toggle"] = function (this: HTMLElement, show: boolean) {
    this.style.display = show ? "" : "none";
  };
  proto["isShown"] = function (this: HTMLElement) {
    return this.isConnected;
  };
  Object.defineProperty(proto, "win", {
    configurable: true,
    get(this: HTMLElement) {
      return this.ownerDocument.defaultView;
    },
  });
}

export class Events {
  private handlers = new Map<string, Callback[]>();
  on(name: string, cb: Callback) {
    const list = this.handlers.get(name) ?? [];
    list.push(cb);
    this.handlers.set(name, list);
    return { name, cb };
  }
  trigger(name: string, ...args: unknown[]) {
    for (const cb of this.handlers.get(name) ?? []) cb(...args);
  }
}

export class Component {
  registerEvent(_ref: unknown) {}
  register(_cb: () => void) {}
  registerDomEvent(
    el: EventTarget,
    type: string,
    cb: (e: Event) => unknown,
    options?: boolean | AddEventListenerOptions,
  ) {
    el.addEventListener(type, cb, options);
  }
}

/** Tests set `isMobile` to stand in for the mobile app. */
export const Platform = { isMobile: false };

export class Plugin extends Component {
  stored: unknown = null;
  constructor(
    public app: Record<string, unknown> & { registered: Record<string, unknown> },
    public manifest: unknown,
  ) {
    super();
  }
  async loadData() {
    return this.stored;
  }
  async saveData(data: unknown) {
    this.stored = JSON.parse(JSON.stringify(data));
  }
  registerView(type: string, factory: Callback) {
    (this.app.registered["views"] as Record<string, Callback>)[type] = factory;
  }
  registerHoverLinkSource(id: string, info: unknown) {
    (this.app.registered["hoverSources"] as Record<string, unknown>)[id] = info;
  }
  addRibbonIcon(icon: string, title: string, cb: Callback) {
    (this.app.registered["ribbon"] as unknown[]).push({ icon, title, cb });
  }
  addCommand(command: { id: string; icon?: string; callback: Callback }) {
    (this.app.registered["commands"] as unknown[]).push(command);
  }
  addSettingTab(tab: unknown) {
    (this.app.registered["tabs"] as unknown[]).push(tab);
  }
}

export abstract class View extends Component {
  app: unknown;
  containerEl: HTMLElement;
  navigation = true;
  constructor(public leaf: { app: unknown }) {
    super();
    this.app = leaf.app;
    this.containerEl = document.createElement("div");
  }
}

export abstract class ItemView extends View {
  contentEl: HTMLElement;
  constructor(leaf: { app: unknown }) {
    super(leaf);
    this.contentEl = document.createElement("div");
    this.contentEl.className = "view-content";
    this.containerEl.appendChild(this.contentEl);
  }
}

export class PluginSettingTab {
  containerEl: HTMLElement;
  constructor(
    public app: unknown,
    public plugin: unknown,
  ) {
    this.containerEl = document.createElement("div");
  }
}

class Control {
  inputEl = document.createElement("input");
  buttonEl = document.createElement("button");
  value: unknown;
  changed: Callback | null = null;
  setValue(v: unknown) {
    this.value = v;
    this.inputEl.value = String(v ?? "");
    return this;
  }
  /** What is typed in it: set `inputEl.value`, then call `changed`, to type into it. */
  getValue() {
    return this.inputEl.value;
  }
  setLimits() {
    return this;
  }
  setDynamicTooltip() {
    return this;
  }
  setPlaceholder() {
    return this;
  }
  setButtonText() {
    return this;
  }
  addOptions() {
    return this;
  }
  onChange(cb: Callback) {
    this.changed = cb;
    return this;
  }
  onClick(cb: Callback) {
    this.changed = cb;
    return this;
  }
}

/** Every control the classic settings tab made, with its setting's name. */
export const madeControls: { name: string; kind: string; control: Control }[] = [];

export class Setting {
  settingEl: HTMLElement;
  nameEl: HTMLElement;
  controlEl: HTMLElement;
  private name = "";
  constructor(containerEl: HTMLElement) {
    this.settingEl = document.createElement("div");
    this.settingEl.className = "setting-item";
    this.nameEl = document.createElement("div");
    this.nameEl.className = "setting-item-name";
    this.controlEl = document.createElement("div");
    this.controlEl.className = "setting-item-control";
    this.settingEl.append(this.nameEl, this.controlEl);
    containerEl.appendChild(this.settingEl);
  }
  setName(name: string) {
    this.name = name;
    this.nameEl.textContent = name;
    return this;
  }
  setDesc() {
    return this;
  }
  setHeading() {
    return this;
  }
  private add(kind: string, cb: (c: Control) => unknown) {
    const control = new Control();
    // A text box is in the page, as Obsidian's are, for tests that look at it there.
    if (kind === "text") this.controlEl.appendChild(control.inputEl);
    cb(control);
    madeControls.push({ name: this.name, kind, control });
    return this;
  }
  addToggle(cb: (c: Control) => unknown) {
    return this.add("toggle", cb);
  }
  addSlider(cb: (c: Control) => unknown) {
    return this.add("slider", cb);
  }
  addText(cb: (c: Control) => unknown) {
    return this.add("text", cb);
  }
  addDropdown(cb: (c: Control) => unknown) {
    return this.add("dropdown", cb);
  }
  addButton(cb: (c: Control) => unknown) {
    return this.add("button", cb);
  }
}

export class SearchComponent extends Control {
  constructor(containerEl: HTMLElement) {
    super();
    containerEl.appendChild(this.inputEl);
    madeControls.push({ name: "search", kind: "search", control: this });
  }
}

/** Every notice shown, newest last. */
export const notices: string[] = [];

export class Notice {
  constructor(public message: string) {
    notices.push(message);
  }
}

/** The modals open now, newest last. */
export const openModals: Modal[] = [];

export class Modal {
  modalEl = document.createElement("div");
  titleEl = document.createElement("div");
  contentEl = document.createElement("div");
  constructor(public app: unknown) {
    this.modalEl.append(this.titleEl, this.contentEl);
  }
  open() {
    document.body.appendChild(this.modalEl);
    openModals.push(this);
    this.onOpen();
  }
  close() {
    this.onClose();
    this.modalEl.remove();
    openModals.splice(openModals.indexOf(this), 1);
  }
  onOpen() {}
  onClose() {}
}

export const Keymap = { isModEvent: () => false };

export function addIcon(_id: string, _svg: string) {}

export function setIcon(el: HTMLElement, name: string) {
  el.replaceChildren(el.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "svg"));
  el.dataset["icon"] = name;
}

export function debounce(fn: Callback, ms = 0) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (...args: unknown[]) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  run.cancel = () => clearTimeout(timer);
  return run;
}

export async function requestUrl(_req: unknown): Promise<never> {
  throw new Error("no network in tests");
}
