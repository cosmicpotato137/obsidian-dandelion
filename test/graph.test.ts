// @vitest-environment happy-dom
// The graph end to end, without a GPU: drawn into a mock WebGL2 context, driven through the host
// interface the views use.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { globalGraphDefaults, localGraphDefaults, mergeGraphConfig } from "../src/graph/config";
import { renderGraph, type GraphHandle, type GraphHost } from "../src/graph/host";
import type { ContentDetails } from "../src/graph/layout";
import { makeGl, type GlMock } from "./glmock";

const W = 400;
const H = 300;

let mock: GlMock;
let container: HTMLElement;

beforeEach(() => {
  mock = makeGl();
  const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  proto["getContext"] = function (kind: string) {
    if (kind === "webgl2") return mock.gl;
    // Labels are measured and drawn on a 2D canvas.
    return new Proxy(
      { measureText: (t: string) => ({ width: 6 * t.length }) },
      {
        get: (target, key: string) =>
          key in target ? (target as Record<string, unknown>)[key] : () => undefined,
        set: () => true,
      },
    );
  };
  // Frames 16 ms apart, as a browser gives them (happy-dom's come back to back).
  window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16)) as unknown as typeof window.requestAnimationFrame;
  container = document.createElement("div");
  document.body.appendChild(container);
  Object.defineProperty(container, "clientWidth", { configurable: true, get: () => W });
  Object.defineProperty(container, "clientHeight", { configurable: true, get: () => H });
});

afterEach(() => {
  container.remove();
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function vault(): Map<string, ContentDetails> {
  return new Map<string, ContentDetails>([
    ["index.md", { title: "Home", links: ["a.md", "b.md"], tags: ["start"] }],
    ["a.md", { title: "A", links: ["b.md"], tags: ["Start"] }],
    ["b.md", { title: "B", links: [] }],
    ["c.md", { title: "C", links: ["a.md"] }],
  ]);
}

function host(over: Partial<GraphHost> = {}): GraphHost & { opened: string[] } {
  const opened: string[] = [];
  return {
    config: mergeGraphConfig(globalGraphDefaults),
    data: vault(),
    externalLinks: { "b.md": [{ url: "https://example.com", text: "Example" }] },
    linkImages: {},
    current: "a.md",
    visited: new Set(["a.md"]),
    homeId: "index.md",
    hideTags: false,
    open: (node) => opened.push(node.id),
    toggleTags: () => undefined,
    icon: (el, name) => {
      el.dataset["icon"] = name;
      el.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg"));
    },
    imageUrl: (src) => src,
    fetchImage: async () => new Blob(),
    opened,
    ...over,
  };
}

/** The node records of the last node pass drawn (14 floats each: x, y, r, ...). */
function lastNodes(): Float32Array {
  const draw = mock.draws.filter((d) => d.vs.includes("a_shape")).at(-1);
  expect(draw?.data).toBeTruthy();
  return draw!.data!.subarray(0, draw!.instances * 14);
}

describe("renderGraph", () => {
  it("draws every node of the global graph, with buttons, and tears down cleanly", async () => {
    let handle: GraphHandle | null = null;
    const teardown = await renderGraph(
      container,
      host({
        attach: (h) => (handle = h),
      }),
    );
    await wait(200);
    expect(mock.errors).toEqual([]);
    expect(container.querySelector("canvas")).toBeTruthy();
    // 4 notes, 1 tag (#start, in either case), 1 external link.
    expect(Object.keys(handle!.positions()).sort()).toEqual([
      "#start",
      "a.md",
      "b.md",
      "c.md",
      "https://example.com",
      "index.md",
    ]);
    const icons = [...container.querySelectorAll<HTMLElement>(".dandelion-controls button")].map(
      (b) => b.dataset["icon"],
    );
    expect(icons).toEqual(["home", "locate-fixed", "tag"]);
    // focusCurrent highlights the current note.
    expect(handle!.hovered()).toBe("a.md");
    // Drawn somewhere real (a highlighted neighbourhood may reach past the canvas).
    const nodes = lastNodes();
    for (let i = 0; i < nodes.length; i += 14) {
      expect(Number.isFinite(nodes[i]) && Number.isFinite(nodes[i + 1])).toBe(true);
    }
    teardown();
    expect(container.querySelector("canvas")).toBeNull();
    const drawn = mock.draws.length;
    await wait(100);
    expect(mock.draws.length).toBe(drawn);
  });

  it("draws the local graph round the current note, with a button to open the global graph", async () => {
    let handle: GraphHandle | null = null;
    let global = 0;
    const teardown = await renderGraph(
      container,
      host({
        config: mergeGraphConfig(localGraphDefaults),
        current: "c.md",
        attach: (h) => (handle = h),
        openGlobal: () => global++,
      }),
    );
    await wait(50);
    expect(Object.keys(handle!.positions()).sort()).toEqual(["a.md", "c.md"]);
    const buttons = container.querySelectorAll<HTMLButtonElement>(".dandelion-controls button");
    expect([...buttons].map((b) => b.dataset["icon"])).toEqual(["tag", "maximize-2"]);
    buttons[1]!.click();
    expect(global).toBe(1);
    teardown();
  });

  it("resizes in place, keeping its nodes where they are", async () => {
    let handle: GraphHandle | null = null;
    const teardown = await renderGraph(container, host({ attach: (h) => (handle = h) }));
    await wait(100);
    const before = handle!.positions();
    const madeBefore = mock.targets.length;
    handle!.resize(200, 500);
    await wait(50);
    const canvas = container.querySelector("canvas")!;
    expect(canvas.style.width).toBe("200px");
    expect(canvas.style.height).toBe("500px");
    // The membrane's targets are made again at the new size.
    expect(mock.targets.slice(madeBefore)).toContainEqual([200, 500]);
    const after = handle!.positions();
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    const nodes = lastNodes();
    for (let i = 0; i < nodes.length; i += 14) {
      expect(nodes[i]).toBeLessThanOrEqual(200);
      expect(nodes[i + 1]).toBeLessThanOrEqual(500);
    }
    expect(mock.errors).toEqual([]);
    teardown();
  });

  it("starts from the positions and view it is handed, without opening on the current note", async () => {
    let first: GraphHandle | null = null;
    const t1 = await renderGraph(container, host({ attach: (h) => (first = h) }));
    await wait(300);
    const positions = first!.positions();
    const view = first!.viewState();
    t1();
    let second: GraphHandle | null = null;
    const t2 = await renderGraph(
      container,
      host({ attach: (h) => (second = h), positions, view: { zoom: 2, centre: view.centre } }),
    );
    // Where they were, give or take the first frame's step of the physics.
    const at = second!.positions();
    for (const id of Object.keys(positions)) {
      expect(
        Math.hypot(at[id]![0] - positions[id]![0], at[id]![1] - positions[id]![1]),
      ).toBeLessThan(3);
    }
    expect(second!.hovered()).toBeNull();
    expect(second!.viewState().zoom).toBe(2);
    t2();
  });

  it("recolours the current note when it changes", async () => {
    let handle: GraphHandle | null = null;
    const teardown = await renderGraph(
      container,
      host({
        attach: (h) => (handle = h),
        config: { ...mergeGraphConfig(globalGraphDefaults), focusCurrent: false },
      }),
    );
    await wait(100);
    // Node records: fill at 4..6. The current note (a.md) is drawn in the secondary colour.
    const fills = () => {
      const nodes = lastNodes();
      const out: string[] = [];
      for (let i = 0; i < nodes.length; i += 14)
        out.push([nodes[i + 4], nodes[i + 5], nodes[i + 6]].join());
      return out;
    };
    const before = fills();
    handle!.setCurrent("c.md", new Set(["a.md", "c.md"]));
    await wait(50);
    const after = fills();
    expect(after).not.toEqual(before);
    teardown();
  });

  it("opens a node clicked with the mouse", async () => {
    let handle: GraphHandle | null = null;
    const h = host({
      attach: (x) => (handle = x),
      config: mergeGraphConfig(globalGraphDefaults, {
        focusCurrent: false,
        clickToNavigate: false,
        display: { lens: "focus", lensMagnification: 1, hoverDelay: 0 },
      }),
    });
    const teardown = await renderGraph(container, h);
    await wait(400);
    const canvas = container.querySelector("canvas")!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
    const nodes = lastNodes();
    // The first node drawn (model order: notes first, so index.md).
    const x = nodes[0]!;
    const y = nodes[1]!;
    const init = {
      clientX: x,
      clientY: y,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      bubbles: true,
    };
    canvas.dispatchEvent(new PointerEvent("pointermove", init));
    canvas.dispatchEvent(new PointerEvent("pointerdown", init));
    canvas.dispatchEvent(new PointerEvent("pointerup", init));
    expect(h.opened).toEqual(["index.md"]);
    expect(handle).toBeTruthy();
    teardown();
  });

  it("with clickToNavigate, highlights a clicked node, opens it on a second click, and clears on a click off it", async () => {
    let handle: GraphHandle | null = null;
    const h = host({
      attach: (x) => (handle = x),
      // The global graph's default; no delay, so a hover would highlight at once.
      config: mergeGraphConfig(globalGraphDefaults, {
        focusCurrent: false,
        display: { lens: "focus", lensMagnification: 1, hoverDelay: 0 },
      }),
    });
    expect(h.config.clickToNavigate).toBe(true);
    const teardown = await renderGraph(container, h);
    await wait(400);
    const canvas = container.querySelector("canvas")!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
    const nodes = lastNodes();
    // The first node drawn (model order: notes first, so index.md).
    const x = nodes[0]!;
    const y = nodes[1]!;
    // A spot well clear of every node and of the edges (where the mouse would pan the view).
    let empty: [number, number] | null = null;
    for (let ex = 80; ex <= W - 80 && !empty; ex += 5) {
      for (let ey = 80; ey <= H - 80 && !empty; ey += 5) {
        let clear = true;
        for (let i = 0; i < nodes.length; i += 14) {
          const gap = Math.hypot(ex - nodes[i]!, ey - nodes[i + 1]!) - nodes[i + 2]!;
          if (gap < 30) clear = false;
        }
        if (clear) empty = [ex, ey];
      }
    }
    expect(empty).toBeTruthy();
    const at = (px: number, py: number) => ({
      clientX: px,
      clientY: py,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      bubbles: true,
    });
    const click = (px: number, py: number) => {
      canvas.dispatchEvent(new PointerEvent("pointerdown", at(px, py)));
      canvas.dispatchEvent(new PointerEvent("pointerup", at(px, py)));
    };
    // Resting on a node highlights nothing.
    canvas.dispatchEvent(new PointerEvent("pointermove", at(x, y)));
    await wait(100);
    expect(handle!.hovered()).toBeNull();
    // The first click highlights it, without opening it.
    click(x, y);
    expect(handle!.hovered()).toBe("index.md");
    expect(h.opened).toEqual([]);
    // The highlight stays when the mouse leaves the canvas, and wherever it goes.
    canvas.dispatchEvent(new PointerEvent("pointerleave", at(W + 50, y)));
    await wait(100);
    expect(handle!.hovered()).toBe("index.md");
    canvas.dispatchEvent(new PointerEvent("pointermove", at(empty![0], empty![1])));
    // Long enough for the lens to have let go of the pull from outside.
    await wait(1000);
    expect(handle!.hovered()).toBe("index.md");
    // A second click on it opens it (it is pinned where it was clicked).
    canvas.dispatchEvent(new PointerEvent("pointermove", at(x, y)));
    click(x, y);
    expect(h.opened).toEqual(["index.md"]);
    expect(handle!.hovered()).toBe("index.md");
    // A click on empty space only clears the highlight.
    canvas.dispatchEvent(new PointerEvent("pointermove", at(empty![0], empty![1])));
    click(empty![0], empty![1]);
    expect(handle!.hovered()).toBeNull();
    expect(h.opened).toEqual(["index.md"]);
    await wait(100);
    expect(handle!.hovered()).toBeNull();
    teardown();
  });
});
