import { describe, expect, it } from "vitest";
import { globalGraphDefaults, localGraphDefaults } from "../src/graph/config";
import { defaultSettings, getPath, mergeSettings, parseTagList, setPath } from "../src/settings";

describe("settings", () => {
  it("default to the local and global graph defaults, as separate copies", () => {
    const a = defaultSettings();
    const b = defaultSettings();
    expect(a.localGraph).toEqual(localGraphDefaults);
    expect(a.globalGraph).toEqual(globalGraphDefaults);
    a.localGraph.display.lensMagnification = 9;
    a.localGraph.removeTags.push("x");
    expect(b.localGraph.display.lensMagnification).toBe(
      localGraphDefaults.display.lensMagnification,
    );
    expect(localGraphDefaults.removeTags).toEqual([]);
    expect(globalGraphDefaults.display).not.toBe(localGraphDefaults.display);
  });

  it("merge saved values over the defaults, group by group", () => {
    const merged = mergeSettings({
      localGraph: { depth: 2, display: { lensMagnification: 3 }, removeTags: ["a", 4] },
      globalGraph: { forces: { repelForce: 5 }, display: "nonsense" },
    });
    expect(merged.localGraph.depth).toBe(2);
    expect(merged.localGraph.display.lensMagnification).toBe(3);
    expect(merged.localGraph.display.organic).toBe(true);
    expect(merged.localGraph.removeTags).toEqual(["a"]);
    expect(merged.globalGraph.forces.repelForce).toBe(5);
    expect(merged.globalGraph.forces.linkForce).toBe(globalGraphDefaults.forces.linkForce);
    expect(merged.globalGraph.display).toEqual(globalGraphDefaults.display);
    expect(mergeSettings(null)).toEqual(defaultSettings());
  });

  it("drop saved options Dandelion no longer has, such as those for hovering", () => {
    const merged = mergeSettings({
      globalGraph: {
        hover: true,
        clickToNavigate: false,
        tapAction: "open",
        search: "tag:#a",
        display: { hoverDelay: 200, hoverShift: 1, hoverFade: 300 },
        forces: { nope: 1 },
      },
    });
    expect(merged.globalGraph).not.toHaveProperty("hover");
    expect(merged.globalGraph).not.toHaveProperty("clickToNavigate");
    expect(merged.globalGraph).not.toHaveProperty("tapAction");
    expect(merged.globalGraph.display).not.toHaveProperty("hoverDelay");
    expect(merged.globalGraph.display).not.toHaveProperty("hoverShift");
    expect(merged.globalGraph.forces).not.toHaveProperty("nope");
    // What it still has is kept.
    expect(merged.globalGraph.search).toBe("tag:#a");
    expect(merged.globalGraph.display.hoverFade).toBe(300);
  });

  it("read and write values by dotted path", () => {
    const s = defaultSettings();
    expect(getPath(s, "globalGraph.display.lens")).toBe("auto");
    expect(getPath(s, "globalGraph.nope.lens")).toBeUndefined();
    expect(setPath(s, "globalGraph.display.lens", "focus")).toBe(true);
    expect(s.globalGraph.display.lens).toBe("focus");
    expect(setPath(s, "globalGraph.nope.lens", 1)).toBe(false);
  });

  it("read tag lists separated by commas or spaces, without their #", () => {
    expect(parseTagList("#draft, private  draft,,a/b")).toEqual(["draft", "private", "a/b"]);
    expect(parseTagList("  ")).toEqual([]);
  });
});
