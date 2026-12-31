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

/** The labels of the last label pass drawn: each one's box, how opaque it is and its scale. */
function lastLabels() {
  const draw = mock.draws.filter((d) => d.vs.includes("a_uv")).at(-1);
  const out: { x: number; y: number; w: number; h: number; alpha: number; scale: number }[] = [];
  for (let i = 0; i < (draw?.instances ?? 0); i++) {
    const d = draw!.data!.subarray(i * 10, i * 10 + 10);
    out.push({ x: d[0]!, y: d[1]!, w: d[2]!, h: d[3]!, alpha: Math.abs(d[8]!), scale: d[9]! });
  }
  return out;
}

/** A pointer event at (x, y) on the canvas, from a mouse or a finger. */
function at(x: number, y: number, pointerType = "mouse") {
  return { clientX: x, clientY: y, pointerId: 1, pointerType, button: 0, bubbles: true };
}

/** A click (or a tap) at (x, y) on `canvas`. */
function click(canvas: HTMLCanvasElement, x: number, y: number, pointerType = "mouse") {
  canvas.dispatchEvent(new PointerEvent("pointerdown", at(x, y, pointerType)));
  canvas.dispatchEvent(new PointerEvent("pointerup", at(x, y, pointerType)));
}

/** The label drawn under (or over) the node drawn at node record `i`, and a point on it. */
function labelUnder(nodes: Float32Array, i: number) {
  const [x, y, r] = [nodes[i * 14]!, nodes[i * 14 + 1]!, nodes[i * 14 + 2]!];
  const label = lastLabels().find(
    (l) =>
      Math.abs(l.x + l.w / 2 - x) < 1 &&
      (Math.abs(l.y - (y + r + 5 * l.scale)) < 1 ||
        Math.abs(l.y + l.h - (y - r - 5 * l.scale)) < 1),
  );
  // Towards its end, clear of its node and the nodes' few pixels of slack.
  return label ? { label, p: [label.x + label.w * 0.9, label.y + label.h / 2] as const } : null;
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
    expect(icons).toEqual(["arrow-left", "arrow-right", "home", "locate-fixed", "tag", "globe"]);
    // focusCurrentOnOpen highlights the current note.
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
    expect([...buttons].map((b) => b.dataset["icon"])).toEqual(["tag", "globe", "maximize-2"]);
    buttons[2]!.click();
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
        config: { ...mergeGraphConfig(globalGraphDefaults), focusCurrentOnOpen: false },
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

  it("opens a node clicked on the local graph at once, or with focusNodes, at the second click", async () => {
    for (const focusNodes of [false, true]) {
      let handle: GraphHandle | null = null;
      const h = host({
        attach: (x) => (handle = x),
        config: mergeGraphConfig(localGraphDefaults, {
          focusNodes,
          display: { lensMode: "follow", lensMagnification: 1 },
        }),
      });
      const teardown = await renderGraph(container, h);
      await wait(400);
      const canvas = container.querySelector("canvas")!;
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
      const nodes = lastNodes();
      // The first node drawn.
      const x = nodes[0]!;
      const y = nodes[1]!;
      canvas.dispatchEvent(new PointerEvent("pointermove", at(x, y)));
      await wait(100);
      expect(handle!.hovered()).toBeNull();
      expect(canvas.style.cursor).toBe("pointer");
      click(canvas, x, y);
      if (focusNodes) {
        const clicked = handle!.hovered();
        expect(clicked).toBeTruthy();
        expect(h.opened).toEqual([]);
        click(canvas, x, y);
        expect(h.opened).toEqual([clicked]);
      } else {
        // Nothing is highlighted: the click opened the node.
        expect(handle!.hovered()).toBeNull();
        expect(h.opened).toHaveLength(1);
      }
      teardown();
    }
  });

  it("selects a node by its label, with a click or a tap", async () => {
    const matchMedia = window.matchMedia;
    for (const pointerType of ["mouse", "touch"]) {
      // A touch screen: no hover, so labels show without a mouse over the graph.
      if (pointerType === "touch") {
        window.matchMedia = ((q: string) => ({
          matches: /hover: none|coarse/.test(q),
        })) as unknown as typeof window.matchMedia;
      }
      let handle: GraphHandle | null = null;
      const h = host({
        attach: (x) => (handle = x),
        config: mergeGraphConfig(globalGraphDefaults, {
          focusCurrentOnOpen: false,
          display: {
            lensMode: pointerType === "mouse" ? "follow" : "fixed",
            lensMagnification: 1,
            textFadeThreshold: -1,
          },
        }),
      });
      const teardown = await renderGraph(container, h);
      await wait(100);
      const canvas = container.querySelector("canvas")!;
      canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
      // A mouse over the canvas shows the labels.
      if (pointerType === "mouse") canvas.dispatchEvent(new PointerEvent("pointermove", at(1, 1)));
      await wait(800);
      const nodes = lastNodes();
      const on = labelUnder(nodes, 0);
      expect(on, pointerType).toBeTruthy();
      // Clear of every node: only the label is there.
      for (let i = 0; i < nodes.length; i += 14) {
        expect(Math.hypot(on!.p[0] - nodes[i]!, on!.p[1] - nodes[i + 1]!)).toBeGreaterThan(
          nodes[i + 2]! + 4,
        );
      }
      click(canvas, on!.p[0], on!.p[1], pointerType);
      expect(handle!.hovered(), pointerType).toBe("index.md");
      expect(h.opened).toEqual([]);
      teardown();
    }
    window.matchMedia = matchMedia;
  });

  it("highlights a clicked node, opens it on a second click, and clears on a click off it", async () => {
    let handle: GraphHandle | null = null;
    const h = host({
      attach: (x) => (handle = x),
      config: mergeGraphConfig(globalGraphDefaults, {
        focusCurrentOnOpen: false,
        display: { lensMode: "follow", lensMagnification: 1 },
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
    // Resting on a node highlights nothing.
    canvas.dispatchEvent(new PointerEvent("pointermove", at(x, y)));
    await wait(100);
    expect(handle!.hovered()).toBeNull();
    // The first click highlights it, without opening it.
    click(canvas, x, y);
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
    click(canvas, x, y);
    expect(h.opened).toEqual(["index.md"]);
    expect(handle!.hovered()).toBe("index.md");
    // A click on empty space only clears the highlight.
    canvas.dispatchEvent(new PointerEvent("pointermove", at(empty![0], empty![1])));
    click(canvas, empty![0], empty![1]);
    expect(handle!.hovered()).toBeNull();
    expect(h.opened).toEqual(["index.md"]);
    await wait(100);
    expect(handle!.hovered()).toBeNull();
    teardown();
  });

  it("shows a highlighted neighbourhood's labels with the mouse off the canvas", async () => {
    let handle: GraphHandle | null = null;
    const teardown = await renderGraph(container, host({ attach: (x) => (handle = x) }));
    // The mouse never comes over the graph: only b's neighbourhood (b, a, Home and its external
    // link) is labelled.
    handle!.focus("b.md");
    await wait(800);
    const lit = lastLabels();
    expect(lit).toHaveLength(4);
    for (const l of lit) expect(l.alpha).toBeGreaterThan(0.5);
    // Walking the trail from the buttons shows where it has gone.
    handle!.focus("c.md");
    container.querySelector<HTMLButtonElement>(".graph-back")!.click();
    await wait(800);
    expect(handle!.hovered()).toBe("b.md");
    const back = lastLabels();
    expect(back).toHaveLength(4);
    for (const l of back) expect(l.alpha).toBeGreaterThan(0.5);
    teardown();
  });

  it("goes back and forward through the nodes highlighted, as a browser through its pages", async () => {
    let handle: GraphHandle | null = null;
    const trail = { ids: [] as string[], at: -1 };
    let teardown = await renderGraph(container, host({ attach: (x) => (handle = x), trail }));
    await wait(50);
    const button = (cls: string) => container.querySelector<HTMLButtonElement>("." + cls)!;
    // The node highlighted, and whether back and forward are greyed out.
    const state = () => [
      handle!.hovered(),
      button("graph-back").disabled,
      button("graph-forward").disabled,
    ];
    // The graph opens on the current note, highlighted: nothing before it yet.
    expect(state()).toEqual(["a.md", true, true]);
    handle!.focus("index.md");
    handle!.focus("b.md");
    // The same node again goes down once.
    handle!.focus("b.md");
    expect(trail).toEqual({ ids: ["a.md", "index.md", "b.md"], at: 2 });
    expect(state()).toEqual(["b.md", false, true]);
    button("graph-back").click();
    expect(state()).toEqual(["index.md", false, false]);
    button("graph-back").click();
    expect(state()).toEqual(["a.md", true, false]);
    button("graph-forward").click();
    expect(state()).toEqual(["index.md", false, false]);
    // Highlighting another node from there lets go of the ones gone back past.
    handle!.focus("c.md");
    expect(trail).toEqual({ ids: ["a.md", "index.md", "c.md"], at: 2 });
    expect(state()).toEqual(["c.md", false, true]);
    // With nothing highlighted, back highlights the last one again.
    handle!.focus(null);
    expect(state()).toEqual([null, false, true]);
    button("graph-back").click();
    expect(state()).toEqual(["c.md", false, true]);
    // The host's trail outlasts a redraw, whose back button steps past a node gone from the graph.
    teardown();
    const data = vault();
    data.delete("index.md");
    teardown = await renderGraph(
      container,
      host({ attach: (x) => (handle = x), trail, data, view: { zoom: 1, centre: null } }),
    );
    await wait(50);
    expect(state()).toEqual([null, false, true]);
    button("graph-back").click();
    expect(handle!.hovered()).toBe("c.md");
    button("graph-back").click();
    expect(state()).toEqual(["a.md", true, false]);
    expect(trail.at).toBe(0);
    teardown();
    // Without the option, no buttons, though the trail is still kept.
    teardown = await renderGraph(
      container,
      host({
        attach: (x) => (handle = x),
        trail,
        config: mergeGraphConfig(globalGraphDefaults, { historyButtons: false }),
      }),
    );
    await wait(50);
    expect(container.querySelector(".graph-back, .graph-forward")).toBeNull();
    handle!.focus("b.md");
    expect(trail).toEqual({ ids: ["a.md", "b.md"], at: 1 });
    teardown();
  });

  it("hides external links while the external link toggle is on, if the graph has one", async () => {
    let handle: GraphHandle | null = null;
    let flips = 0;
    let teardown = await renderGraph(
      container,
      host({
        attach: (x) => (handle = x),
        hideExternalLinks: true,
        toggleExternalLinks: () => flips++,
      }),
    );
    await wait(50);
    expect(Object.keys(handle!.positions())).not.toContain("https://example.com");
    const toggle = container.querySelector<HTMLButtonElement>(".graph-links-toggle")!;
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toBe("Show external links");
    expect(toggle.querySelector(".graph-links-toggle-slash")).toBeTruthy();
    toggle.click();
    expect(flips).toBe(1);
    teardown();
    // A graph without the button shows them.
    teardown = await renderGraph(
      container,
      host({
        attach: (x) => (handle = x),
        hideExternalLinks: true,
        config: mergeGraphConfig(globalGraphDefaults, { externalLinkToggle: false }),
      }),
    );
    await wait(50);
    expect(Object.keys(handle!.positions())).toContain("https://example.com");
    expect(container.querySelector(".graph-links-toggle")).toBeNull();
    teardown();
  });

  // Holds index.md down (moving it `by` CSS px, in steps) and gives back where every node is
  // then, and where it was before.
  async function holdIndex(focusNodes: boolean, by: [number, number]) {
    let handle: GraphHandle | null = null;
    const h = host({
      attach: (x) => (handle = x),
      // index.md links to a.md and b.md; c.md, in a cluster of its own, links to a.md.
      data: new Map<string, ContentDetails>([
        ["index.md", { title: "Home", links: ["a.md", "b.md"] }],
        ["a.md", { title: "A", links: ["b.md"] }],
        ["b.md", { title: "B", links: [] }],
        ["c.md", { title: "C", links: ["a.md", "d.md", "e.md", "f.md", "g.md"] }],
        ["d.md", { title: "D", links: ["e.md"] }],
        ["e.md", { title: "E", links: ["f.md"] }],
        ["f.md", { title: "F", links: ["g.md"] }],
        ["g.md", { title: "G", links: ["d.md"] }],
      ]),
      config: mergeGraphConfig(globalGraphDefaults, {
        focusNodes,
        focusCurrentOnOpen: false,
        showTags: false,
        showExternalLinks: false,
        display: { lensMode: "follow", lensMagnification: 1, lensReach: 0 },
      }),
    });
    const teardown = await renderGraph(container, h);
    await wait(1500);
    const canvas = container.querySelector("canvas")!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: W, height: H }) as DOMRect;
    const nodes = lastNodes();
    // index.md, drawn first.
    const [x, y] = [nodes[0]!, nodes[1]!];
    const before = handle!.positions();
    canvas.dispatchEvent(new PointerEvent("pointerdown", at(x, y)));
    for (let i = 1; i <= 10; i++) {
      canvas.dispatchEvent(
        new PointerEvent("pointermove", at(x + (by[0] * i) / 10, y + (by[1] * i) / 10)),
      );
      await wait(40);
    }
    await wait(400);
    const during = handle!.positions();
    canvas.dispatchEvent(new PointerEvent("pointerup", at(x + by[0], y + by[1])));
    teardown();
    return { before, during };
  }

  for (const focusNodes of [true, false]) {
    it(`simulates a dragged node's neighbours apart from the rest (focusNodes ${focusNodes})`, async () => {
      const held = await holdIndex(focusNodes, [0, 0]);
      const { before, during } = await holdIndex(focusNodes, [-120, 60]);
      const moved = (id: string) =>
        Math.hypot(during[id]![0] - before[id]![0], during[id]![1] - before[id]![1]);
      // The dragged node went with the pointer, and its neighbours followed it...
      expect(moved("index.md")).toBeGreaterThan(100);
      expect(moved("a.md")).toBeGreaterThan(30);
      // ...but the rest of the graph, joined to them only by the link from c.md to a.md, went
      // where it goes when the node is only held: the drag didn't pull it along.
      for (const id of ["c.md", "d.md", "e.md", "f.md", "g.md"]) {
        const apart = Math.hypot(
          during[id]![0] - held.during[id]![0],
          during[id]![1] - held.during[id]![1],
        );
        expect(apart).toBeLessThan(0.1 * moved("index.md"));
      }
    });
  }
});
