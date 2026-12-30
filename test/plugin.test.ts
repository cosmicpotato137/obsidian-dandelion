// @vitest-environment happy-dom
// The plugin as Obsidian runs it, against the stand-in API in __mocks__/obsidian.ts: loading,
// opening both views, following the open note, the tag toggle, and the settings tab.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { TFile } from "obsidian";
// The stand-in's record of the controls the classic tab made (typed here, as tsc sees the real API).
import { madeControls as made } from "./__mocks__/obsidian";
import type { SettingDefinitionItem } from "obsidian";
import DandelionPlugin from "../src/main";
import { getPath } from "../src/settings";
import { DandelionSettingTab } from "../src/settingsTab";
import { GLOBAL_VIEW, LOCAL_VIEW, type GraphView } from "../src/view";
import { makeGl, type GlMock } from "./glmock";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const makeFile = (path: string) => new (TFile as unknown as new (path: string) => TFile)(path);

let gl: GlMock;

beforeEach(() => {
  gl = makeGl();
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  proto["getContext"] = function (kind: string) {
    if (kind === "webgl2") return gl.gl;
    return new Proxy(
      { measureText: (t: string) => ({ width: 6 * t.length }) },
      {
        get: (target, key: string) =>
          key in target ? (target as Record<string, unknown>)[key] : () => undefined,
        set: () => true,
      },
    );
  };
  window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16)) as unknown as typeof window.requestAnimationFrame;
  // Graph panes have a size; everything else is measured as happy-dom has it (0).
  for (const [prop, size] of [
    ["clientWidth", 320],
    ["clientHeight", 240],
  ] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("dandelion-graph") && this.isConnected ? size : 0;
      },
    });
  }
});

/** A vault and workspace with what the plugin uses. */
function fakeApp() {
  const notes: Record<string, { links: string[]; tags: string[]; text: string }> = {
    "index.md": { links: ["a.md"], tags: ["#start"], text: "[site](https://example.com)" },
    "a.md": { links: ["b.md", "pic.png"], tags: [], text: "A picture: ![[pic.png]]" },
    "b.md": { links: [], tags: ["#start"], text: "" },
    "c.md": { links: ["b.md"], tags: [], text: "" },
  };
  const files = new Map(Object.keys(notes).map((p) => [p, makeFile(p)]));
  const events = new Map<string, ((...a: unknown[]) => unknown)[]>();
  const on = (name: string, cb: (...a: unknown[]) => unknown) => {
    events.set(name, [...(events.get(name) ?? []), cb]);
    return { name };
  };
  const fire = (name: string, ...args: unknown[]) => events.get(name)?.forEach((cb) => cb(...args));
  const leaves: {
    view: GraphView | null;
    app: unknown;
    setViewState: (s: { type: string }) => Promise<void>;
  }[] = [];
  const registered = { views: {}, hoverSources: {}, ribbon: [], commands: [], tabs: [] } as {
    views: Record<string, (leaf: unknown) => GraphView>;
    hoverSources: Record<string, unknown>;
    ribbon: unknown[];
    commands: { id: string; icon?: string; callback: () => unknown }[];
    tabs: unknown[];
  };
  const local = new Map<string, unknown>();
  let active: TFile | null = files.get("a.md")!;
  const opened: string[] = [];
  const linked: string[] = [];
  const triggered: unknown[] = [];
  const workspaceRoot = document.createElement("div");
  document.body.appendChild(workspaceRoot);
  const app = {
    registered,
    vault: {
      getMarkdownFiles: () => [...files.values()],
      cachedRead: async (f: TFile) => notes[f.path]?.text ?? "",
      getAbstractFileByPath: (p: string) => files.get(p) ?? null,
      getResourcePath: (f: TFile) => "app://local/" + f.path,
      readBinary: async () => new ArrayBuffer(0),
      getName: () => "test",
      on,
    },
    metadataCache: {
      resolvedLinks: Object.fromEntries(
        Object.entries(notes).map(([p, n]) => [p, Object.fromEntries(n.links.map((l) => [l, 1]))]),
      ) as Record<string, Record<string, number>>,
      unresolvedLinks: { "c.md": { "Not yet": 1 } } as Record<string, Record<string, number>>,
      getFileCache: (f: TFile) => ({ tags: notes[f.path]!.tags.map((tag) => ({ tag })) }),
      getFirstLinkpathDest: (l: string) => files.get(l) ?? files.get(l + ".md") ?? null,
      on,
    },
    workspace: {
      onLayoutReady: (cb: () => void) => cb(),
      on,
      trigger: (...args: unknown[]) => triggered.push(args),
      getActiveFile: () => active,
      getLastOpenFiles: () => ["c.md"],
      getLeavesOfType: (type: string) => leaves.filter((l) => l.view?.getViewType() === type),
      getLeaf: () => ({
        ...newLeaf(),
        openFile: async (f: TFile) => {
          opened.push(f.path);
        },
      }),
      getRightLeaf: () => newLeaf(),
      openLinkText: async (linktext: string) => {
        linked.push(linktext);
      },
      revealLeaf: async () => undefined,
    },
    loadLocalStorage: (k: string) => local.get(k) ?? null,
    saveLocalStorage: (k: string, v: unknown) => local.set(k, v),
  };
  function newLeaf() {
    const leaf = {
      view: null as GraphView | null,
      app,
      async setViewState(state: { type: string }) {
        const view = registered.views[state.type]!(leaf);
        leaf.view = view;
        workspaceRoot.appendChild(view.containerEl);
        await (view as unknown as { onOpen(): Promise<void> }).onOpen();
      },
    };
    leaves.push(leaf);
    return leaf;
  }
  return {
    app,
    fire,
    leaves,
    local,
    opened,
    linked,
    triggered,
    setActive: (p: string | null) => {
      active = p ? files.get(p)! : null;
      fire("file-open", active);
    },
  };
}

async function loaded() {
  const env = fakeApp();
  const plugin = new DandelionPlugin(env.app as never, {} as never);
  await plugin.onload();
  return { env, plugin };
}

function command(env: ReturnType<typeof fakeApp>, id: string) {
  return env.app.registered.commands.find((c) => c.id === id)!.callback();
}

/**
 * Whether styles.css shows the tag toggle's slash, `slash`, where it is in the page now: the last
 * rule for the slash that selects it says (none: shown).
 */
function slashShown(slash: Element): boolean {
  // Tests run from the project folder.
  const css = readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  let shown = true;
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!selector!.includes("graph-tags-toggle-slash") || !slash.matches(selector!.trim()))
      continue;
    const display = /display:\s*([\w-]+)/.exec(body!)?.[1];
    if (display) shown = display !== "none";
  }
  return shown;
}

/** The declarations of `property` in styles.css whose selectors match `el`, in file order. */
function declared(el: Element, property: string): string[] {
  const css = readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const matches = (one: string) => {
      try {
        return el.matches(one.trim());
      } catch {
        return false; // a selector the test DOM can't match (:has)
      }
    };
    if (!selector!.split(",").some(matches)) continue;
    const value = new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+)`).exec(body!)?.[1];
    if (value) found.push(value.trim());
  }
  return found;
}

describe("the plugin", () => {
  it("loads with the default settings, its views, commands and settings tab", async () => {
    const { env, plugin } = await loaded();
    expect(Object.keys(env.app.registered.views).sort()).toEqual([GLOBAL_VIEW, LOCAL_VIEW].sort());
    expect(env.app.registered.commands.map((c) => c.id).sort()).toEqual([
      "open-global-graph",
      "open-local-graph",
      "toggle-tags",
    ]);
    // Each with an icon, or the mobile app shows a question mark for it in its menus.
    expect(env.app.registered.commands.map((c) => c.icon)).toEqual([
      "dandelion",
      "dandelion",
      "tags",
    ]);
    expect(env.app.registered.tabs).toHaveLength(1);
    expect(plugin.current).toBe("a.md");
    // Never visited anything before: the recently opened notes count, and the open one.
    expect([...plugin.visited].sort()).toEqual(["a.md", "c.md"]);
    expect(env.local.get("dandelion-visited")).toEqual(["c.md", "a.md"]);
  });

  it("opens a local graph that follows the open note", async () => {
    const { env } = await loaded();
    await command(env, "open-local-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    expect(view.getViewType()).toBe(LOCAL_VIEW);
    expect(view.contentEl.querySelector("canvas")).toBeTruthy();
    expect(gl.errors).toEqual([]);
    const draws = gl.draws.length;
    expect(draws).toBeGreaterThan(0);
    env.setActive("c.md");
    await wait(100);
    expect(gl.draws.length).toBeGreaterThan(draws);
    expect(view.contentEl.querySelectorAll("canvas")).toHaveLength(1);
    // Non-notes leave it on the last note; closing every note leaves a message.
    env.fire("file-open", makeFile("pic.png"));
    expect(view.contentEl.querySelector("canvas")).toBeTruthy();
    env.setActive(null);
    await wait(20);
    expect(view.contentEl.textContent).toContain("Open a note to see its links.");
  });

  it("opens one global graph, and the tag toggle redraws it without tags", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await command(env, "open-global-graph");
    expect(env.leaves.filter((l) => l.view?.getViewType() === GLOBAL_VIEW)).toHaveLength(1);
    await wait(100);
    const view = env.leaves[0]!.view!;
    const buttons = () =>
      [...view.contentEl.querySelectorAll<HTMLElement>(".dandelion-toolbar button")].map(
        (b) => b.dataset["icon"] + ":" + b.getAttribute("aria-pressed"),
      );
    expect(buttons()).toEqual([
      "home:null",
      "locate-fixed:null",
      "tag:false",
      "search:false",
      "settings:false",
    ]);
    const toggle = () => view.contentEl.querySelector<HTMLButtonElement>(".graph-tags-toggle")!;
    const slash = () => toggle().querySelector(".graph-tags-toggle-slash")!;
    // Struck through only while tags are hidden, in the toolbar beside the graph.
    expect(slashShown(slash())).toBe(false);
    toggle().click();
    expect(plugin.hideTags).toBe(true);
    expect(env.local.get("dandelion-hide-tags")).toBe(true);
    await wait(100);
    expect(buttons()).toEqual([
      "home:null",
      "locate-fixed:null",
      "tag:true",
      "search:false",
      "settings:false",
    ]);
    expect(slashShown(slash())).toBe(true);
    expect(drawnIds(view).filter((id) => id.startsWith("#"))).toEqual([]);
    // And back again.
    toggle().click();
    expect(plugin.hideTags).toBe(false);
    await wait(100);
    expect(buttons()).toEqual([
      "home:null",
      "locate-fixed:null",
      "tag:false",
      "search:false",
      "settings:false",
    ]);
    expect(slashShown(slash())).toBe(false);
    expect(drawnIds(view)).toContain("#start");
    expect(gl.errors).toEqual([]);
  });

  it("redraws its graphs when the vault changes what they show, and only then", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const canvas = env.leaves[0]!.view!.contentEl.querySelector("canvas");
    env.fire("resolved");
    await wait(900);
    // Nothing changed: the same canvas.
    expect(env.leaves[0]!.view!.contentEl.querySelector("canvas")).toBe(canvas);
    env.app.metadataCache.resolvedLinks["c.md"] = { "index.md": 1 };
    env.fire("resolved");
    await wait(1100);
    expect(env.leaves[0]!.view!.contentEl.querySelector("canvas")).not.toBe(canvas);
    expect((await plugin.vaultData()).data.get("c.md")!.links).toEqual(["index.md"]);
  });
});

/** The IDs of the nodes the view's graph holds. */
function drawnIds(view: GraphView): string[] {
  const handle = (view as unknown as { handle: { positions(): Record<string, unknown> } }).handle;
  return Object.keys(handle.positions()).sort();
}

describe("the toolbar and the global graph's settings panel", () => {
  it("keeps the graph's buttons in one pane, that outlasts a redraw", async () => {
    const { env } = await loaded();
    await command(env, "open-local-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toolbar = view.contentEl.querySelector(".dandelion-toolbar")!;
    const icons = () =>
      [...toolbar.querySelectorAll<HTMLElement>("button")].map((b) => b.dataset["icon"]);
    expect(icons()).toEqual(["tag", "maximize-2", "search"]);
    // Obsidian styles its own graph's settings panel as `.graph-controls`: not used here.
    expect(view.contentEl.querySelector(".graph-controls")).toBeNull();
    env.setActive("c.md");
    await wait(100);
    expect(view.contentEl.querySelector(".dandelion-toolbar")).toBe(toolbar);
    expect(icons()).toEqual(["tag", "maximize-2", "search"]);
  });

  it("opens the panel from the gear: Filters first and open, every option, remembered", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
    expect(toolbar.classList.contains("is-open")).toBe(false);
    toolbar.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!.click();
    expect(toolbar.classList.contains("is-open")).toBe(true);
    expect(env.local.get("dandelion-panel")).toEqual({ open: true, folded: {} });
    const sections = [...toolbar.querySelectorAll<HTMLElement>(".dandelion-panel-section")];
    expect(sections.map((s) => s.querySelector(".dandelion-panel-heading")!.textContent)).toEqual([
      "Filters",
      "Content",
      "Navigation",
      "Highlighting",
      "Appearance",
      "Organic look",
      "Lens",
      "Forces",
    ]);
    expect(sections.map((s) => s.classList.contains("is-folded"))).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    // Unfolding one is remembered.
    sections[6]!.querySelector<HTMLElement>(".dandelion-panel-header")!.click();
    expect(sections[6]!.classList.contains("is-folded")).toBe(false);
    expect(env.local.get("dandelion-panel")).toEqual({ open: true, folded: { lens: false } });
    // A setting row for each option.
    const names = [...toolbar.querySelectorAll(".setting-item-name")].map((n) =>
      n.firstChild?.textContent?.trim(),
    );
    expect(names).toContain("Orphans");
    expect(names).toContain("Magnification");
    // Tags are shown and hidden by the tag button beside the gear, not from the panel.
    expect(names).not.toContain("Tags");
    expect(names).toContain("Tag button");
    expect(names).toContain("Label background");
    expect(names).toContain("Dim the rest");
    // Every graph is click to navigate: no options for hovering. The search has its own button.
    for (const gone of ["Click to navigate", "Tap action", "Highlight on hover", "Hover delay"]) {
      expect(names).not.toContain(gone);
    }
    expect(names).not.toContain("Search files");
    expect(
      toolbar.querySelector(".dandelion-panel input[type=search], .dandelion-panel-search"),
    ).toBeNull();
    // The lens is still out of the way: the graph is redrawn under the pane, which stays.
    expect(plugin.panel.open).toBe(true);
  });

  it("closes the panel on a tap outside it on a touch screen, and keeps the tap from the graph", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
    toolbar.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!.click();
    expect(toolbar.classList.contains("is-open")).toBe(true);
    const canvas = view.contentEl.querySelector("canvas")!;
    let reached = 0;
    canvas.addEventListener("pointerdown", () => reached++);
    const press = (target: Element, pointerType: string) =>
      target.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerType }),
      );
    // A mouse leaves it open, as on Obsidian's own graph, and the graph gets the press.
    press(canvas, "mouse");
    expect(toolbar.classList.contains("is-open")).toBe(true);
    expect(reached).toBe(1);
    // A tap inside the panel leaves it open.
    press(toolbar.querySelector(".dandelion-panel-header")!, "touch");
    expect(toolbar.classList.contains("is-open")).toBe(true);
    // A tap on the graph closes it, remembered, and does nothing else.
    press(canvas, "touch");
    expect(toolbar.classList.contains("is-open")).toBe(false);
    expect(plugin.panel.open).toBe(false);
    expect(env.local.get("dandelion-panel")).toEqual({ open: false, folded: {} });
    expect(reached).toBe(1);
    // Closed, taps reach the graph.
    press(canvas, "touch");
    expect(reached).toBe(2);
  });

  it("resets the graph's options from a real button at the bottom of the panel", async () => {
    const { env, plugin } = await loaded();
    plugin.settings.globalGraph.display.lensMagnification = 9;
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    view.contentEl.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!.click();
    const reset = view.contentEl.querySelector<HTMLButtonElement>(
      ".dandelion-panel-footer > button.dandelion-panel-reset",
    )!;
    expect(reset.textContent).toBe("Reset to defaults");
    // Not one of the toolbar's bare icon buttons, which lose Obsidian's button background.
    expect(reset.closest(".dandelion-toolbar-row")).toBeNull();
    expect(declared(reset, "background")).toEqual([]);
    expect(declared(reset, "box-shadow")).toEqual([]);
    // The graph's own buttons are bare icons.
    const gear = view.contentEl.querySelector(".dandelion-panel-toggle")!;
    expect(declared(gear, "background")).toEqual(["none"]);
    // No option row gets a box of its own: the panel's rules take any away.
    const row = view.contentEl.querySelector(".dandelion-panel .setting-item")!;
    expect(declared(row, "background")).toEqual(["none"]);
    expect(declared(row, "border")).toEqual(["none"]);
    reset.click();
    await wait(50);
    expect(plugin.settings.globalGraph.display.lensMagnification).toBe(4);
  });

  it("applies the panel's changes to the graph, saves them, and tells the settings tab", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    let told = 0;
    plugin.settingTab!.settingsChanged = () => told++;
    const view = env.leaves[0]!.view!;
    made.length = 0;
    view.contentEl.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!.click();
    const toggle = made.find((c) => c.name === "Dim the rest")!.control;
    (toggle.changed as (v: boolean) => void)(false);
    expect(plugin.settings.globalGraph.focusOnHover).toBe(false);
    expect(told).toBe(1);
    const saved = (plugin as unknown as { stored: { globalGraph: { focusOnHover: boolean } } })
      .stored;
    expect(saved.globalGraph.focusOnHover).toBe(false);
  });

  it("filters the graph by the search typed into the search button's field", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    expect(drawnIds(view)).toContain("c.md");
    let told = 0;
    plugin.settingTab!.settingsChanged = () => told++;
    const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
    // A button in the toolbar's row, beside the gear; its field is shut until it is pressed.
    const button = toolbar.querySelector<HTMLButtonElement>(
      ".dandelion-toolbar-row > .dandelion-search-toggle",
    )!;
    expect(button.dataset["icon"]).toBe("search");
    expect(toolbar.classList.contains("is-searching")).toBe(false);
    made.length = 0;
    button.click();
    expect(toolbar.classList.contains("is-searching")).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    const field = toolbar.querySelector(".dandelion-search")!;
    const search = (view as unknown as { search: { inputEl: HTMLInputElement; changed: unknown } })
      .search;
    expect(field.contains(search.inputEl)).toBe(true);
    search.inputEl.value = "path:index OR file:a.md";
    (search.changed as (v: string) => void)("path:index OR file:a.md");
    await wait(450);
    expect(plugin.settings.globalGraph.search).toBe("path:index OR file:a.md");
    expect(told).toBe(1);
    await wait(400);
    expect(drawnIds(view).filter((id) => id.endsWith(".md"))).toEqual(["a.md", "index.md"]);
    const saved = (plugin as unknown as { stored: { globalGraph: { search: string } } }).stored;
    expect(saved.globalGraph.search).toBe("path:index OR file:a.md");
    // Escape shuts the field; the search stays, and the button stays lit to say so.
    search.inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(toolbar.classList.contains("is-searching")).toBe(false);
    expect(button.classList.contains("is-active")).toBe(true);
    expect(plugin.settings.globalGraph.search).toBe("path:index OR file:a.md");
    // Settings reset elsewhere (the settings tab): the field follows.
    await plugin.resetGraphSettings("globalGraph");
    expect(search.inputEl.value).toBe("");
    expect(button.classList.contains("is-active")).toBe(false);
    // The local graph has a search of its own.
    await command(env, "open-local-graph");
    await wait(100);
    const local = env.leaves.find((l) => l.view?.getViewType() === LOCAL_VIEW)!.view!;
    expect(local.contentEl.querySelector(".dandelion-search-toggle")).toBeTruthy();
  });

  it("shows attachments and notes that don't exist yet when asked to, and opens them", async () => {
    const { env, plugin } = await loaded();
    plugin.settings.globalGraph.showAttachments = true;
    plugin.settings.globalGraph.hideUnresolved = false;
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    expect(drawnIds(view)).toContain("pic.png");
    expect(drawnIds(view)).toContain("?Not yet");
    const open = (view as unknown as { openNode(n: object, e: object): void }).openNode.bind(view);
    open({ id: "?Not yet", text: "Not yet", tag: false, external: false }, {});
    expect(env.linked).toEqual(["Not yet"]);
  });

  it("leaves out orphans when asked to", async () => {
    const { env, plugin } = await loaded();
    plugin.settings.globalGraph.showTags = false;
    plugin.settings.globalGraph.showExternalLinks = false;
    plugin.settings.globalGraph.search = "-file:b.md";
    plugin.settings.globalGraph.showOrphans = false;
    await command(env, "open-global-graph");
    await wait(100);
    // c.md links only to b.md, which the search leaves out; a.md is the current note.
    expect(drawnIds(env.leaves[0]!.view!)).toEqual(["a.md", "index.md"]);
  });
});

describe("the settings tab", () => {
  function controls(items: SettingDefinitionItem[], out: { key: string; type: string }[] = []) {
    for (const item of items) {
      const any = item as {
        items?: SettingDefinitionItem[];
        control?: { key: string; type: string };
      };
      if (any.control) out.push(any.control);
      if (any.items) controls(any.items, out);
    }
    return out;
  }

  it("has a page for each graph, holding a page for each section of its options", async () => {
    const { env } = await loaded();
    const tab = env.app.registered.tabs[0] as DandelionSettingTab;
    // Graphs > Global graph > (its sections) > pages.
    type Item = { type?: string; name?: string; items?: Item[] };
    const [graphs] = tab.getSettingDefinitions() as unknown as Item[];
    expect(graphs!.items!.map((p) => p.name)).toEqual(["Local graph", "Global graph"]);
    const pages = graphs!.items![1]!.items![0]!.items!;
    expect(pages.map((p) => p.type + ":" + p.name)).toEqual([
      "page:Filters",
      "page:Content",
      "page:Navigation",
      "page:Highlighting",
      "page:Appearance",
      "page:Organic look",
      "page:Lens",
      "page:Forces",
    ]);
  });

  it("has a control for every graph option, each a setting of the right type", async () => {
    const { env, plugin } = await loaded();
    const tab = env.app.registered.tabs[0] as DandelionSettingTab;
    const found = controls(tab.getSettingDefinitions());
    const keys = found.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const kind of ["localGraph", "globalGraph"] as const) {
      const config = plugin.settings[kind];
      // The search is typed into the search button's field on the graph instead.
      const expected = [
        ...Object.keys(config).filter((k) => k !== "display" && k !== "forces" && k !== "search"),
        ...Object.keys(config.display).map((k) => "display." + k),
        ...Object.keys(config.forces).map((k) => "forces." + k),
      ].map((k) => kind + "." + k);
      expect(keys.filter((k) => k.startsWith(kind + ".")).sort()).toEqual(expected.sort());
    }
    const types: Record<string, string[]> = {
      boolean: ["toggle"],
      number: ["slider", "number"],
      string: ["dropdown", "text"],
      object: ["text"],
    };
    for (const control of found) {
      const value = getPath(plugin.settings, control.key);
      expect(types[typeof value], control.key).toContain(control.type);
    }
  });

  it("reads and writes settings by key, saving them", async () => {
    const { plugin } = await loaded();
    const tab = new DandelionSettingTab(plugin.app, plugin);
    expect(tab.getControlValue("globalGraph.display.lensMagnification")).toBe(4);
    await tab.setControlValue("globalGraph.display.lensMagnification", 3);
    await tab.setControlValue("localGraph.removeTags", "#draft, private");
    await tab.setControlValue("localGraph.depth", "nonsense");
    expect(plugin.settings.globalGraph.display.lensMagnification).toBe(3);
    expect(plugin.settings.localGraph.removeTags).toEqual(["draft", "private"]);
    expect(plugin.settings.localGraph.depth).toBe(1);
    expect(tab.getControlValue("localGraph.removeTags")).toBe("draft, private");
    const saved = (
      plugin as unknown as { stored: { globalGraph: { display: { lensMagnification: number } } } }
    ).stored;
    expect(saved.globalGraph.display.lensMagnification).toBe(3);
  });

  it("draws the classic way for Obsidian before 1.13, hiding options that don't apply", async () => {
    const { plugin } = await loaded();
    const tab = new DandelionSettingTab(plugin.app, plugin);
    made.length = 0;
    tab.display();
    const names = made.map((c) => c.name);
    expect(names).toContain("Magnification");
    // The local graph's home button is off, so its home note isn't shown; the global's is.
    expect(names.filter((n) => n === "Home note")).toHaveLength(1);
    const toggle = made.find((c) => c.name === "Home button")!;
    await (toggle.control.changed as (v: boolean) => Promise<void>)(true);
    expect(plugin.settings.localGraph.homeButton).toBe(true);
    expect(made.filter((c) => c.name === "Home note")).toHaveLength(3);
  });
});
