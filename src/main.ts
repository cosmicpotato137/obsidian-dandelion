import { addIcon, debounce, Plugin, requestUrl, TFile, type App } from "obsidian";
import { tagKey } from "./graph/layout";
import iconSvg from "./icon.svg";
import { defaultSettings, mergeSettings, type DandelionSettings, type GraphKind } from "./settings";
import { DandelionSettingTab } from "./settingsTab";
import { filterVault, type FilteredVault } from "./filter";
import { VaultIndex, type ReadOptions, type VaultData } from "./vault";
import {
  GLOBAL_VIEW,
  GraphView,
  GlobalGraphView,
  HOVER_SOURCE,
  LOCAL_VIEW,
  LocalGraphView,
} from "./view";

// `addIcon` wraps what it is given in its own 100 x 100 <svg>: the file's, and its comment, go.
const ICON = iconSvg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "").trim();

const IMAGE_TYPES: Record<string, string> = {
  apng: "image/apng",
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
};

// The global search core plugin, which Obsidian's own graph opens when a tag is clicked. Not part
// of the public API, so every step is checked.
interface GlobalSearch {
  openGlobalSearch?(query: string): void;
}
type WithInternalPlugins = App & {
  internalPlugins?: { getPluginById?(id: string): { instance?: GlobalSearch } | null };
};

/** The global graph's settings panel, as it is kept between sessions. */
export interface PanelState {
  open: boolean;
  /** Section IDs (see options.ts) folded shut; Filters is open and the rest shut unless set. */
  folded: Record<string, boolean>;
}

export default class DandelionPlugin extends Plugin {
  override settings: DandelionSettings = defaultSettings();
  /** The current note's path: the last Markdown file opened, or null when none is open. */
  current: string | null = null;
  /** Paths of the notes (and `#tag` IDs of the tags) visited, kept per vault on this device. */
  visited = new Set<string>();
  /** Whether the tag toggle hides tags, kept per vault on this device. */
  hideTags = false;
  /** The global graph's settings panel: whether it is open, and which sections are folded. */
  panel: PanelState = { open: false, folded: {} };
  settingTab: DandelionSettingTab | null = null;

  private index!: VaultIndex;
  private data: Promise<VaultData> | null = null;
  // Vault files of link images, by the resource URL `imageUrl` gave for them.
  private imageFiles = new Map<string, TFile>();

  // Settings changes come in bursts (a slider dragged), as do vault changes (typing).
  private redrawSoon = debounce(() => this.redrawAll(true), 250, true);
  private rebuildSoon = debounce(() => void this.rebuild(), 800, true);

  override async onload(): Promise<void> {
    await this.loadSettings();
    this.index = new VaultIndex(this.app);
    const visited: unknown = this.loadLocal("visited");
    if (Array.isArray(visited)) {
      this.visited = new Set(visited.filter((v): v is string => typeof v === "string"));
    }
    this.hideTags = this.loadLocal("hide-tags") === true;
    const panel = this.loadLocal("panel") as Partial<PanelState> | null;
    if (panel && typeof panel === "object") {
      this.panel = {
        open: panel.open === true,
        folded: typeof panel.folded === "object" && panel.folded ? { ...panel.folded } : {},
      };
    }

    addIcon("dandelion", ICON);
    this.registerView(LOCAL_VIEW, (leaf) => new LocalGraphView(leaf, this));
    this.registerView(GLOBAL_VIEW, (leaf) => new GlobalGraphView(leaf, this));
    this.registerHoverLinkSource(HOVER_SOURCE, { display: "Dandelion", defaultMod: true });
    this.addRibbonIcon("dandelion", "Open Dandelion graph", () => void this.openGlobal());
    // Every command has an icon: the mobile app shows a question mark for one without, in its
    // toolbar and navigation menu.
    this.addCommand({
      id: "open-global-graph",
      name: "Open global graph",
      icon: "dandelion",
      callback: () => void this.openGlobal(),
    });
    this.addCommand({
      id: "open-local-graph",
      name: "Open local graph",
      icon: "dandelion",
      callback: () => void this.openLocal(),
    });
    this.addCommand({
      id: "toggle-tags",
      name: "Toggle tags",
      icon: "tags",
      callback: () => void this.toggleTags(),
    });
    this.settingTab = new DandelionSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.app.workspace.onLayoutReady(() => {
      // Never visited anything yet: the notes opened recently count.
      if (this.visited.size === 0) {
        for (const path of this.app.workspace.getLastOpenFiles()) this.visited.add(path);
      }
      this.onFileOpen(this.app.workspace.getActiveFile());
    });
    this.registerEvent(this.app.workspace.on("file-open", (file) => this.onFileOpen(file)));
    this.registerEvent(
      this.app.workspace.on("css-change", () => this.views().forEach((v) => v.themeChanged())),
    );
    this.registerEvent(this.app.metadataCache.on("resolved", () => this.rebuildSoon()));
    this.registerEvent(this.app.metadataCache.on("changed", () => this.rebuildSoon()));
    this.registerEvent(this.app.vault.on("rename", () => this.rebuildSoon()));
    this.registerEvent(this.app.vault.on("delete", () => this.rebuildSoon()));
  }

  override onunload(): void {
    this.redrawSoon.cancel();
    this.rebuildSoon.cancel();
  }

  async loadSettings(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
  }

  /**
   * Saves the settings and redraws every graph with them. `origin`, the settings tab or a graph's
   * panel that changed them, is the one place that isn't told they changed: it shows them already.
   */
  async saveSettings(origin?: object): Promise<void> {
    const reads = this.readOptions();
    if (origin !== this.settingTab) this.settingTab?.settingsChanged();
    for (const view of this.views()) view.settingsChanged(origin);
    await this.saveData(this.settings);
    // Text is read only for what some graph shows; turning one on reads it.
    if (
      reads.externalLinks !== this.lastReads?.externalLinks ||
      reads.linkImages !== this.lastReads?.linkImages
    ) {
      this.data = null;
    }
    this.redrawSoon();
  }

  async resetGraphSettings(kind: GraphKind): Promise<void> {
    this.settings[kind] = defaultSettings()[kind];
    await this.saveSettings();
  }

  /** Remembers the global graph's panel as it is now (see `panel`). */
  savePanel(): void {
    this.saveLocal("panel", this.panel);
  }

  /** What a graph with the settings `kind` draws of `vault` round `current` (see filter.ts). */
  filtered(vault: VaultData, kind: GraphKind, current: string | null): Promise<FilteredVault> {
    return filterVault(this.app, vault, this.settings[kind], current);
  }

  private lastReads: ReadOptions | null = null;

  private readOptions(): ReadOptions {
    const { localGraph, globalGraph } = this.settings;
    return {
      externalLinks: localGraph.showExternalLinks || globalGraph.showExternalLinks,
      linkImages: localGraph.showLinkImages || globalGraph.showLinkImages,
    };
  }

  /** The vault as the graphs draw it, built once and again after it changes. */
  vaultData(): Promise<VaultData> {
    if (!this.data) {
      const reads = this.readOptions();
      this.lastReads = reads;
      const pending = this.index.build(reads);
      this.data = pending;
      pending.catch((err) => {
        console.error("[Dandelion] Could not read the vault:", err);
        if (this.data === pending) this.data = null;
      });
    }
    return this.data;
  }

  /**
   * Reads the vault again, and has each graph redraw if what it shows changed: its links, tags or
   * titles, or the notes its search finds, which a note's text alone can change.
   */
  private async rebuild(): Promise<void> {
    this.data = null;
    await this.vaultData();
    for (const view of this.views()) void view.dataChanged();
  }

  private views(): GraphView[] {
    const out: GraphView[] = [];
    for (const type of [LOCAL_VIEW, GLOBAL_VIEW]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        // A leaf not yet shown holds a stand-in until it is.
        if (leaf.view instanceof GraphView) out.push(leaf.view);
      }
    }
    return out;
  }

  private redrawAll(keep: boolean): void {
    for (const view of this.views()) void view.redraw(keep);
  }

  private onFileOpen(file: TFile | null): void {
    // Other files (images, PDFs, canvases) aren't in the graph: it stays on the last note.
    if (file && file.extension !== "md") return;
    const id = file ? file.path : null;
    if (id !== null) this.visit(id);
    this.current = id;
    for (const view of this.views()) view.noteChanged();
  }

  /** Counts node `id` as visited, so it is coloured so. */
  visit(id: string): void {
    if (this.visited.has(id)) return;
    this.visited.add(id);
    this.saveLocal("visited", [...this.visited]);
  }

  async toggleTags(): Promise<void> {
    this.hideTags = !this.hideTags;
    this.saveLocal("hide-tags", this.hideTags);
    this.redrawAll(true);
  }

  /** Opens the search for tag `id` (a tag node's ID), as Obsidian's graph does. */
  searchTag(id: string): void {
    const search = (this.app as WithInternalPlugins).internalPlugins?.getPluginById?.(
      "global-search",
    );
    search?.instance?.openGlobalSearch?.("tag:#" + tagKey(id));
    this.visit(id);
    for (const view of this.views()) view.noteChanged();
  }

  /** The path of the note `linktext` names, as a link would (`index`, `notes/start`), or null. */
  resolveNote(linktext: string): string | null {
    const name = linktext.trim().replace(/^\/+/, "");
    if (name === "") return null;
    const file =
      this.app.metadataCache.getFirstLinkpathDest(name, "") ??
      this.app.metadataCache.getFirstLinkpathDest(name.replace(/\.md$/i, ""), "");
    return file && file.extension === "md" ? file.path : null;
  }

  /** The URL a link image loads from: an http(s) URL as it is, a vault file's resource URL. */
  imageUrl(src: string): string {
    if (/^https?:\/\//i.test(src)) return src;
    const file = this.app.vault.getAbstractFileByPath(src);
    if (!(file instanceof TFile)) return src;
    const url = this.app.vault.getResourcePath(file);
    this.imageFiles.set(url, file);
    return url;
  }

  /**
   * An image's file: a vault file read from the vault, an http(s) one fetched with Obsidian's
   * `requestUrl`, which isn't held to CORS as the browser's fetch is.
   */
  async fetchImage(url: string): Promise<Blob> {
    const file = this.imageFiles.get(url);
    if (file) {
      const bytes = await this.app.vault.readBinary(file);
      return new Blob([bytes], { type: IMAGE_TYPES[file.extension.toLowerCase()] ?? "" });
    }
    if (!/^https?:\/\//i.test(url)) throw new Error("not an image URL: " + url);
    const res = await requestUrl({ url, throw: true });
    const type = Object.entries(res.headers).find(([k]) => k.toLowerCase() === "content-type")?.[1];
    return new Blob([res.arrayBuffer], { type: type ?? "" });
  }

  async openGlobal(): Promise<void> {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(GLOBAL_VIEW)[0];
    if (existing) {
      await workspace.revealLeaf(existing);
      return;
    }
    const leaf = workspace.getLeaf("tab");
    await leaf.setViewState({ type: GLOBAL_VIEW, active: true });
    await workspace.revealLeaf(leaf);
  }

  async openLocal(): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(LOCAL_VIEW)[0] ?? null;
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: LOCAL_VIEW, active: true });
    }
    await workspace.revealLeaf(leaf);
  }

  // Values kept per vault on this device (not synced, as the settings are).
  private loadLocal(key: string): unknown {
    if (typeof this.app.loadLocalStorage === "function")
      return this.app.loadLocalStorage("dandelion-" + key);
    try {
      return JSON.parse(window.localStorage.getItem(this.localKey(key)) ?? "null");
    } catch (_err) {
      return null;
    }
  }

  private saveLocal(key: string, value: unknown): void {
    if (typeof this.app.saveLocalStorage === "function") {
      this.app.saveLocalStorage("dandelion-" + key, value);
      return;
    }
    try {
      window.localStorage.setItem(this.localKey(key), JSON.stringify(value));
    } catch (_err) {
      // Storage can be unavailable: the value then lasts until Obsidian is closed.
    }
  }

  private localKey(key: string): string {
    return `dandelion-${this.app.vault.getName()}-${key}`;
  }
}
