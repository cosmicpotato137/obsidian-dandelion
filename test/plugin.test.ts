// @vitest-environment happy-dom
// The plugin as Obsidian runs it, against the stand-in API in __mocks__/obsidian.ts: loading,
// opening both views, following the open note, the tag toggle, and the settings tab.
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
    "a.md": { links: ["b.md"], tags: [], text: "" },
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
    commands: { id: string; callback: () => unknown }[];
    tabs: unknown[];
  };
  const local = new Map<string, unknown>();
  let active: TFile | null = files.get("a.md")!;
  const opened: string[] = [];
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
      ),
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

describe("the plugin", () => {
  it("loads with the default settings, its views, commands and settings tab", async () => {
    const { env, plugin } = await loaded();
    expect(Object.keys(env.app.registered.views).sort()).toEqual([GLOBAL_VIEW, LOCAL_VIEW].sort());
    expect(env.app.registered.commands.map((c) => c.id).sort()).toEqual([
      "open-global-graph",
      "open-local-graph",
      "toggle-tags",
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
    expect(view.contentEl.textContent).toContain("No note is open.");
  });

  it("opens one global graph, and the tag toggle redraws it without tags", async () => {
    const { env, plugin } = await loaded();
    await command(env, "open-global-graph");
    await command(env, "open-global-graph");
    expect(env.leaves.filter((l) => l.view?.getViewType() === GLOBAL_VIEW)).toHaveLength(1);
    await wait(100);
    const view = env.leaves[0]!.view!;
    const buttons = () =>
      [...view.contentEl.querySelectorAll<HTMLElement>(".graph-controls button")].map(
        (b) => b.dataset["icon"] + ":" + b.getAttribute("aria-pressed"),
      );
    expect(buttons()).toEqual(["home:null", "locate-fixed:null", "tag:false"]);
    view.contentEl.querySelector<HTMLButtonElement>(".graph-tags-toggle")!.click();
    expect(plugin.hideTags).toBe(true);
    expect(env.local.get("dandelion-hide-tags")).toBe(true);
    await wait(100);
    expect(buttons()).toEqual(["home:null", "locate-fixed:null", "tag:true"]);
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

  it("has a control for every graph option, each a setting of the right type", async () => {
    const { env, plugin } = await loaded();
    const tab = env.app.registered.tabs[0] as DandelionSettingTab;
    const found = controls(tab.getSettingDefinitions());
    const keys = found.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const kind of ["localGraph", "globalGraph"] as const) {
      const config = plugin.settings[kind];
      const expected = [
        ...Object.keys(config).filter((k) => k !== "display" && k !== "forces"),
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
    expect(tab.getControlValue("globalGraph.display.lensMagnification")).toBe(5);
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
