// @vitest-environment happy-dom
// The plugin as Obsidian runs it, against the stand-in API in __mocks__/obsidian.ts: loading,
// opening both views, following the open note, the tag toggle, and the settings tab.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { Platform, Setting, TFile } from "obsidian";
// The stand-in's record of the controls the classic tab made (typed here, as tsc sees the real API).
import { madeControls as made, notices, openModals } from "./__mocks__/obsidian";
import type { SettingDefinitionItem } from "obsidian";
import DandelionPlugin, { loadPanelState } from "../src/main";
import { getPath } from "../src/settings";
import { COFFEE_URL } from "../src/coffee";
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
 * Whether styles.css shows a toggle's slash, `slash` (the tag toggle's, unless `cls` names
 * another), where it is in the page now: the last rule for the slash that selects it says (none:
 * shown).
 */
function slashShown(slash: Element, cls = "graph-tags-toggle-slash"): boolean {
  // Tests run from the project folder.
  const css = readFileSync("styles.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  let shown = true;
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!selector!.includes(cls) || !slash.matches(selector!.trim())) continue;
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
      "export-import-settings",
      "open-global-graph",
      "open-local-graph",
      "toggle-external-links",
      "toggle-tags",
    ]);
    // Each with an icon, or the mobile app shows a question mark for it in its menus.
    expect(env.app.registered.commands.map((c) => c.icon)).toEqual([
      "dandelion",
      "dandelion",
      "tags",
      "globe",
      "clipboard-copy",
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
      "arrow-left:null",
      "arrow-right:null",
      "home:null",
      "locate-fixed:null",
      "tag:false",
      "globe:false",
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
      "arrow-left:null",
      "arrow-right:null",
      "home:null",
      "locate-fixed:null",
      "tag:true",
      "globe:false",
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
      "arrow-left:null",
      "arrow-right:null",
      "home:null",
      "locate-fixed:null",
      "tag:false",
      "globe:false",
      "search:false",
      "settings:false",
    ]);
    expect(slashShown(slash())).toBe(false);
    expect(drawnIds(view)).toContain("#start");
    expect(gl.errors).toEqual([]);
  });

  it("hides external links in every graph from the external link toggle, remembered", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toggle = () => view.contentEl.querySelector<HTMLButtonElement>(".graph-links-toggle")!;
    const slash = () => toggle().querySelector(".graph-links-toggle-slash")!;
    expect(drawnIds(view)).toContain("https://example.com");
    expect(slashShown(slash(), "graph-links-toggle-slash")).toBe(false);
    toggle().click();
    expect(plugin.hideExternalLinks).toBe(true);
    expect(env.local.get("dandelion-hide-external-links")).toBe(true);
    await wait(100);
    expect(drawnIds(view)).not.toContain("https://example.com");
    expect(toggle().getAttribute("aria-pressed")).toBe("true");
    expect(slashShown(slash(), "graph-links-toggle-slash")).toBe(true);
    // The command flips it back.
    await command(env, "toggle-external-links");
    await wait(100);
    expect(plugin.hideExternalLinks).toBe(false);
    expect(drawnIds(view)).toContain("https://example.com");
    // Without External links, no button.
    plugin.settings.globalGraph.showExternalLinks = false;
    await plugin.saveSettings();
    await wait(400);
    expect(view.contentEl.querySelector(".graph-links-toggle")).toBeNull();
  });

  it("keeps the trail of highlighted nodes through a redraw", async () => {
    const { env } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const handle = () =>
      (view as unknown as { handle: { focus(id: string | null): void; hovered(): string | null } })
        .handle;
    const back = () => view.contentEl.querySelector<HTMLButtonElement>(".graph-back")!;
    // Opened on the open note: nowhere to go back to yet.
    expect(handle().hovered()).toBe("a.md");
    expect(back().disabled).toBe(true);
    handle().focus("index.md");
    expect(back().disabled).toBe(false);
    // The tag toggle redraws the graph, with nothing highlighted.
    await command(env, "toggle-tags");
    await wait(100);
    expect(handle().hovered()).toBeNull();
    back().click();
    expect(handle().hovered()).toBe("index.md");
    back().click();
    expect(handle().hovered()).toBe("a.md");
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

describe("the toolbar and the graphs' settings panels", () => {
  it("keeps the graph's buttons in one pane, that outlasts a redraw", async () => {
    const { env } = await loaded();
    await command(env, "open-local-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toolbar = view.contentEl.querySelector(".dandelion-toolbar")!;
    // The local graph has no search button unless asked for.
    const icons = () =>
      [...toolbar.querySelectorAll<HTMLButtonElement>("button")]
        .filter((b) => !b.hidden)
        .map((b) => b.dataset["icon"]);
    expect(icons()).toEqual(["tag", "globe", "maximize-2", "settings"]);
    // Obsidian styles its own graph's settings panel as `.graph-controls`: not used here.
    expect(view.contentEl.querySelector(".graph-controls")).toBeNull();
    env.setActive("c.md");
    await wait(100);
    expect(view.contentEl.querySelector(".dandelion-toolbar")).toBe(toolbar);
    expect(icons()).toEqual(["tag", "globe", "maximize-2", "settings"]);
  });

  it("keeps the buttons in one row, scrolling sideways rather than wrapping", async () => {
    const { env } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
    const row = toolbar.querySelector<HTMLElement>(".dandelion-toolbar-row")!;
    const graphButtons = row.querySelector<HTMLElement>(".dandelion-graph-buttons")!;
    const last = (el: Element, property: string) => declared(el, property).at(-1);
    for (const el of [row, graphButtons]) expect(last(el, "flex-wrap")).toBe("nowrap");
    // The row narrows to the toolbar and scrolls; nothing in it narrows.
    expect(last(graphButtons, "flex-shrink")).toBe("0");
    expect(last(row, "overflow-x")).toBe("auto");
    expect(last(row, "max-width")).toBe("100%");
    for (const button of row.querySelectorAll("button")) {
      expect(last(button, "flex-shrink")).toBe("0");
    }
    // Opening the search field or the panel widens the toolbar to at least Obsidian's panel
    // width, and to the row's width if that is wider: it never squeezes the row.
    for (const cls of ["is-searching", "is-open"]) {
      toolbar.classList.add(cls);
      expect(last(toolbar, "width")).toBe("max-content");
      expect(last(toolbar, "min-width")).toBe("var(--graph-controls-width, 240px)");
      toolbar.classList.remove(cls);
    }
    // Neither the field nor the panel widens it themselves.
    for (const el of toolbar.querySelectorAll(".dandelion-search, .dandelion-panel")) {
      expect(last(el, "contain")).toBe("inline-size");
    }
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
    expect(env.local.get("dandelion-panel")).toEqual({
      open: { localGraph: false, globalGraph: true },
      folded: {},
    });
    const sections = [...toolbar.querySelectorAll<HTMLElement>(".dandelion-panel-section")];
    expect(sections.map((s) => s.querySelector(".dandelion-panel-heading")!.textContent)).toEqual([
      "Filters",
      "Content",
      "Navigation",
      "Appearance",
      "Organic",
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
    ]);
    // Unfolding one is remembered.
    sections[5]!.querySelector<HTMLElement>(".dandelion-panel-header")!.click();
    expect(sections[5]!.classList.contains("is-folded")).toBe(false);
    expect(env.local.get("dandelion-panel")).toEqual({
      open: { localGraph: false, globalGraph: true },
      folded: { lens: false },
    });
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
    expect(names).toContain("Highlight on click");
    // Every graph is click to navigate: no options for hovering. The search has its own button.
    for (const gone of ["Click to navigate", "Tap action", "Highlight on hover", "Hover delay"]) {
      expect(names).not.toContain(gone);
    }
    expect(names).not.toContain("Search files");
    expect(
      toolbar.querySelector(".dandelion-panel input[type=search], .dandelion-panel-search"),
    ).toBeNull();
    // The lens is still out of the way: the graph is redrawn under the pane, which stays.
    expect(plugin.panel.open.globalGraph).toBe(true);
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
    expect(plugin.panel.open.globalGraph).toBe(false);
    expect(env.local.get("dandelion-panel")).toEqual({
      open: { localGraph: false, globalGraph: false },
      folded: {},
    });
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
    const toggle = made.find((c) => c.name === "Highlight on click")!.control;
    (toggle.changed as (v: boolean) => void)(false);
    expect(plugin.settings.globalGraph.focusNodes).toBe(false);
    expect(told).toBe(1);
    const saved = (plugin as unknown as { stored: { globalGraph: { focusNodes: boolean } } })
      .stored;
    expect(saved.globalGraph.focusNodes).toBe(false);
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
    // The local graph has a search of its own, whose button is off until asked for.
    await command(env, "open-local-graph");
    await wait(100);
    const local = env.leaves.find((l) => l.view?.getViewType() === LOCAL_VIEW)!.view!;
    const localButton = local.contentEl.querySelector<HTMLButtonElement>(
      ".dandelion-search-toggle",
    )!;
    expect(localButton.hidden).toBe(true);
    expect(declared(localButton, "display")).toContain("none");
    plugin.settings.localGraph.searchButton = true;
    await plugin.saveSettings();
    expect(localButton.hidden).toBe(false);
    // Turned off, the button goes, its field shuts, and the graph isn't searched.
    plugin.settings.globalGraph.search = "file:a.md";
    button.click();
    expect(toolbar.classList.contains("is-searching")).toBe(true);
    plugin.settings.globalGraph.searchButton = false;
    await plugin.saveSettings();
    expect(button.hidden).toBe(true);
    expect(toolbar.classList.contains("is-searching")).toBe(false);
    await wait(400);
    expect(drawnIds(view)).toContain("c.md");
  });

  it("gives the local graph a gear and a panel of its own, for its own settings", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-local-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
    const gear = toolbar.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!;
    expect(gear.getAttribute("aria-label")).toBe("Local graph settings");
    made.length = 0;
    gear.click();
    expect(toolbar.classList.contains("is-open")).toBe(true);
    expect(env.local.get("dandelion-panel")).toEqual({
      open: { localGraph: true, globalGraph: false },
      folded: {},
    });
    const toggle = made.find((c) => c.name === "Highlight on click")!.control;
    (toggle.changed as (v: boolean) => void)(true);
    expect(plugin.settings.localGraph.focusNodes).toBe(true);
    expect(plugin.settings.globalGraph.focusNodes).toBe(true);
    (toggle.changed as (v: boolean) => void)(false);
    expect(plugin.settings.localGraph.focusNodes).toBe(false);
    expect(plugin.settings.globalGraph.focusNodes).toBe(true);
    // The global graph's panel stays shut.
    await command(env, "open-global-graph");
    await wait(100);
    const global = env.leaves.find((l) => l.view?.getViewType() === GLOBAL_VIEW)!.view!;
    expect(
      global.contentEl.querySelector(".dandelion-toolbar")!.classList.contains("is-open"),
    ).toBe(false);
  });

  it("keeps the toolbar clear of the status bar over the bottom of the pane", async () => {
    const { env } = await loaded();
    const rect = (left: number, top: number, right: number, bottom: number) => () =>
      ({ left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect;
    // Obsidian's status bar, over the bottom right of the window; and one hidden away.
    const status = document.body.createDiv({ cls: "status-bar" });
    status.getBoundingClientRect = rect(600, 574, 1000, 600);
    const navbar = document.body.createDiv({ cls: "mobile-navbar" });
    navbar.getBoundingClientRect = rect(0, 0, 0, 0);
    try {
      await command(env, "open-global-graph");
      await wait(100);
      const view = env.leaves[0]!.view!;
      view.contentEl.getBoundingClientRect = rect(200, 40, 1000, 600);
      const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
      toolbar.getBoundingClientRect = rect(752, 48, 992, 300);
      toolbar.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!.click();
      expect(toolbar.style.getPropertyValue("--dandelion-covered")).toBe("26px");
      expect(declared(toolbar, "max-height")).toEqual([
        "calc(100% - 2 * var(--size-4-2) - var(--dandelion-covered, 0px))",
      ]);
      // A panel taller than that scrolls; the buttons and search field above it keep their height.
      expect(declared(toolbar.querySelector(".dandelion-panel")!, "flex-shrink")).toEqual([]);
      for (const cls of [".dandelion-toolbar-row", ".dandelion-search"])
        expect(declared(toolbar.querySelector(cls)!, "flex-shrink")).toEqual(["0"]);
      // Away from the toolbar, it covers nothing it holds.
      status.getBoundingClientRect = rect(200, 574, 700, 600);
      env.fire("resize");
      expect(toolbar.style.getPropertyValue("--dandelion-covered")).toBe("0px");
    } finally {
      status.remove();
      navbar.remove();
    }
  });

  it("keeps the toolbar clear of a phone's floating navigation bar, shown or slid away", async () => {
    const { env } = await loaded();
    const rect = (left: number, top: number, right: number, bottom: number) => () =>
      ({ left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect;
    // A pill floating 34px above the bottom of the screen (and of the pane, which reaches it).
    const navbar = document.body.createDiv({ cls: "mobile-navbar" });
    navbar.getBoundingClientRect = rect(16, 664, 374, 734);
    const computed = window.getComputedStyle;
    let slid = 0;
    window.getComputedStyle = ((el: Element) =>
      el === navbar
        ? ({ transform: slid ? `matrix(1, 0, 0, 1, 0, ${slid})` : "none" } as CSSStyleDeclaration)
        : computed(el)) as typeof window.getComputedStyle;
    const innerHeight = window.innerHeight;
    Platform.isMobile = true;
    try {
      await command(env, "open-global-graph");
      await wait(100);
      const view = env.leaves[0]!.view!;
      view.contentEl.getBoundingClientRect = rect(0, 100, 390, 768);
      const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
      toolbar.getBoundingClientRect = rect(142, 108, 382, 700);
      toolbar.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!.click();
      expect(toolbar.style.getPropertyValue("--dandelion-covered")).toBe("104px");
      // Slid down out of sight, it still counts: it comes back.
      slid = 120;
      navbar.getBoundingClientRect = rect(16, 784, 374, 854);
      env.fire("resize");
      expect(toolbar.style.getPropertyValue("--dandelion-covered")).toBe("104px");
      // No bar beside it: only the strip kept clear at the bottom of the screen.
      navbar.getBoundingClientRect = rect(0, 0, 0, 0);
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 768 });
      document.body.style.setProperty("--safe-area-inset-bottom", "34px");
      env.fire("resize");
      expect(toolbar.style.getPropertyValue("--dandelion-covered")).toBe("34px");
      // A pane ending above the strip needn't allow for it.
      view.contentEl.getBoundingClientRect = rect(0, 100, 390, 688);
      env.fire("resize");
      expect(toolbar.style.getPropertyValue("--dandelion-covered")).toBe("0px");
    } finally {
      Platform.isMobile = false;
      window.getComputedStyle = computed;
      Object.defineProperty(window, "innerHeight", { configurable: true, value: innerHeight });
      document.body.style.removeProperty("--safe-area-inset-bottom");
      navbar.remove();
    }
  });

  it("shows a number beside its name in a short box", async () => {
    const { env } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    const view = env.leaves[0]!.view!;
    const toolbar = view.contentEl.querySelector<HTMLElement>(".dandelion-toolbar")!;
    toolbar.querySelector<HTMLButtonElement>(".dandelion-panel-toggle")!.click();
    const row = [...toolbar.querySelectorAll<HTMLElement>(".dandelion-panel .setting-item")].find(
      (r) => r.querySelector(".setting-item-name")?.textContent === "Stop threshold",
    )!;
    expect(row.classList.contains("dandelion-panel-number")).toBe(true);
    expect(row.classList.contains("dandelion-panel-stacked")).toBe(false);
    const input = row.querySelector("input")!;
    expect(input.inputMode).toBe("decimal");
    expect(declared(input, "width")).toEqual(["6em"]);
    expect(declared(row.querySelector(".setting-item-control")!, "flex").at(-1)).toBe("0 1 auto");
  });

  it("remembers which panels are open, reading what older versions saved", () => {
    expect(loadPanelState({ open: true, folded: { lens: false } })).toEqual({
      open: { localGraph: false, globalGraph: true },
      folded: { lens: false },
    });
    expect(loadPanelState({ open: { localGraph: true }, folded: { x: "no" } })).toEqual({
      open: { localGraph: true, globalGraph: false },
      folded: {},
    });
    expect(loadPanelState(null)).toEqual({
      open: { localGraph: false, globalGraph: false },
      folded: {},
    });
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

describe("the export and import window", () => {
  it("opens from the command with every setting, and imports pasted settings", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await wait(100);
    let told = 0;
    plugin.settingTab!.settingsChanged = () => told++;
    await command(env, "export-import-settings");
    const modal = openModals.at(-1)!;
    const text = modal.contentEl.querySelector<HTMLTextAreaElement>(".dandelion-transfer-text")!;
    expect(JSON.parse(text.value)).toEqual(JSON.parse(JSON.stringify(plugin.settings)));
    const buttons = [...modal.contentEl.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Copy", "Import"]);
    const importButton = buttons[1]!;
    // Text that isn't settings is refused, and says why; nothing changes.
    text.value = "not json";
    importButton.click();
    expect(modal.contentEl.querySelector(".dandelion-transfer-error")!.textContent).toMatch(
      /^Not valid JSON/,
    );
    expect(openModals).toContain(modal);
    // Settings replace the current ones, are saved, and every graph and the tab hear of it.
    const pasted = JSON.parse(JSON.stringify(plugin.settings)) as typeof plugin.settings;
    pasted.globalGraph.display.lensMagnification = 9;
    pasted.localGraph.depth = "far" as unknown as number;
    text.value = JSON.stringify(pasted);
    importButton.click();
    await wait(20);
    expect(plugin.settings.globalGraph.display.lensMagnification).toBe(9);
    expect(plugin.settings.localGraph.depth).toBe(1);
    const saved = (
      plugin as unknown as { stored: { globalGraph: { display: { lensMagnification: number } } } }
    ).stored;
    expect(saved.globalGraph.display.lensMagnification).toBe(9);
    expect(told).toBe(1);
    expect(notices.at(-1)).toBe("Dandelion: settings imported, except localGraph.depth.");
    expect(openModals).not.toContain(modal);
  });

  it("opens from the settings tab", async () => {
    const { env } = await loaded();
    const tab = env.app.registered.tabs[0] as DandelionSettingTab;
    type Item = { heading?: string; items?: { name?: string; action?: () => void }[] };
    const groups = tab.getSettingDefinitions() as unknown as Item[];
    const group = groups.find((g) => g.heading === "Export and import")!;
    const before = openModals.length;
    group.items![0]!.action!();
    expect(openModals).toHaveLength(before + 1);
    openModals.at(-1)!.close();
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
      "page:Appearance",
      "page:Organic",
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
    await tab.setControlValue("localGraph.homePage", "notes/start");
    await tab.setControlValue("localGraph.depth", "nonsense");
    expect(plugin.settings.globalGraph.display.lensMagnification).toBe(3);
    expect(plugin.settings.localGraph.homePage).toBe("notes/start");
    expect(plugin.settings.localGraph.depth).toBe(1);
    expect(tab.getControlValue("localGraph.homePage")).toBe("notes/start");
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

  it("ends with a Buy me a coffee button, alone and centred, drawn either way", async () => {
    const { plugin } = await loaded();
    const tab = new DandelionSettingTab(plugin.app, plugin);
    type Item = {
      heading?: string;
      cls?: string;
      name?: string;
      items?: Item[];
      render?: (s: Setting, g: unknown) => void;
    };
    // A group of its own only for the definitions' sake: no heading, its card styled away.
    const last = (tab.getSettingDefinitions() as unknown as Item[]).at(-1)!;
    expect(last.heading).toBeUndefined();
    expect(last.cls).toBe("dandelion-coffee-group");
    expect(last.items).toHaveLength(1);
    const setting = new Setting(document.createElement("div"));
    const group = { listEl: document.createElement("div") };
    last.items![0]!.render!(setting, group);
    expect(group.listEl.classList).toContain("dandelion-coffee-list");
    expect(setting.settingEl.classList).toContain("dandelion-coffee-row");
    const link = setting.controlEl.querySelector<HTMLAnchorElement>("a.dandelion-coffee")!;
    expect(link.href).toBe(COFFEE_URL);
    expect(link.textContent).toBe("Buy me a coffee");
    // Buy Me a Coffee's cup: the coffee, then its outline over it.
    const paths = [...link.querySelectorAll("svg.dandelion-coffee-cup path")];
    expect(paths.map((p) => p.getAttribute("class"))).toEqual([
      "dandelion-coffee-fill",
      "dandelion-coffee-outline",
    ]);
    for (const p of paths) expect(p.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+/);
    // Before 1.13: the last row of the classic tab, with no heading of its own.
    tab.display();
    const links = tab.containerEl.querySelectorAll("a.dandelion-coffee");
    expect(links).toHaveLength(1);
    const row = tab.containerEl.lastElementChild!;
    expect(row.classList).toContain("dandelion-coffee-row");
    expect(row.contains(links[0]!)).toBe(true);
    expect(row.previousElementSibling!.textContent).toContain("Export or import settings");
  });
});
