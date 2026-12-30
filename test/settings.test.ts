import { describe, expect, it } from "vitest";
import { globalGraphDefaults, localGraphDefaults } from "../src/graph/config";
import { defaultSettings, getPath, mergeSettings, setPath } from "../src/settings";

describe("settings", () => {
  it("default to the local and global graph defaults, as separate copies", () => {
    const a = defaultSettings();
    const b = defaultSettings();
    expect(a.localGraph).toEqual(localGraphDefaults);
    expect(a.globalGraph).toEqual(globalGraphDefaults);
    a.localGraph.display.lensMagnification = 9;
    expect(b.localGraph.display.lensMagnification).toBe(
      localGraphDefaults.display.lensMagnification,
    );
    expect(globalGraphDefaults.display).not.toBe(localGraphDefaults.display);
  });

  it("merge saved values over the defaults, group by group", () => {
    const merged = mergeSettings({
      localGraph: { depth: 2, display: { lensMagnification: 3 } },
      globalGraph: { forces: { repelForce: 5 }, display: "nonsense" },
    });
    expect(merged.localGraph.depth).toBe(2);
    expect(merged.localGraph.display.lensMagnification).toBe(3);
    expect(merged.localGraph.display.graphStyle).toBe("cells");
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
        removeTags: ["draft"],
        focusOnHover: false,
        search: "tag:#a",
        display: { hoverDelay: 200, hoverShift: 1, hoverFade: 300, lensLabelRadius: 120 },
        forces: { nope: 1, hoverRestHold: 1000 },
      },
    });
    for (const gone of ["hover", "clickToNavigate", "tapAction", "removeTags", "focusOnHover"]) {
      expect(merged.globalGraph).not.toHaveProperty(gone);
    }
    expect(merged.globalGraph.display).not.toHaveProperty("hoverDelay");
    expect(merged.globalGraph.display).not.toHaveProperty("hoverShift");
    expect(merged.globalGraph.display).not.toHaveProperty("lensLabelRadius");
    expect(merged.globalGraph.forces).not.toHaveProperty("nope");
    expect(merged.globalGraph.forces).not.toHaveProperty("hoverRestHold");
    // focusNodes isn't focusOnHover under a new name: it keeps its default.
    expect(merged.globalGraph.focusNodes).toBe(true);
    // What it still has is kept.
    expect(merged.globalGraph.search).toBe("tag:#a");
    expect(merged.globalGraph.display.hoverFade).toBe(300);
  });

  it("rename settings saved under the old names, by Dandelion 1.4 and earlier", () => {
    const old = (display: object, extra: object = {}) =>
      mergeSettings({
        localGraph: {
          focusCurrent: true,
          display: {
            lens: "scroll",
            organic: true,
            organicStyle: "goo",
            lensSmoothing: 0.5,
            ...display,
          },
          forces: { hoverSettleFade: 250 },
          ...extra,
        },
      }).localGraph;
    const migrated = old({});
    expect(migrated.focusCurrentOnOpen).toBe(true);
    expect(migrated).not.toHaveProperty("focusCurrent");
    expect(migrated.display).toMatchObject({
      lensMode: "fixed",
      graphStyle: "goo",
      lensSmoothing: 50,
    });
    expect(migrated.display).not.toHaveProperty("lens");
    expect(migrated.display).not.toHaveProperty("organic");
    expect(migrated.display).not.toHaveProperty("organicStyle");
    expect(migrated.forces.simulationStopTime).toBe(250);
    expect(migrated.forces).not.toHaveProperty("hoverSettleFade");
    expect(old({ lens: "focus", organic: false }).display).toMatchObject({
      lensMode: "follow",
      graphStyle: "none",
    });
    expect(old({ lens: "auto" }).display.lensMode).toBe("auto");
    // Settings saved under today's names are left as they are.
    const today = mergeSettings({
      localGraph: { display: { lensMode: "fixed", graphStyle: "none", lensSmoothing: 40 } },
    }).localGraph.display;
    expect(today).toMatchObject({ lensMode: "fixed", graphStyle: "none", lensSmoothing: 40 });
  });

  it("read and write values by dotted path", () => {
    const s = defaultSettings();
    expect(getPath(s, "globalGraph.display.lensMode")).toBe("auto");
    expect(getPath(s, "globalGraph.nope.lensMode")).toBeUndefined();
    expect(setPath(s, "globalGraph.display.lensMode", "follow")).toBe(true);
    expect(s.globalGraph.display.lensMode).toBe("follow");
    expect(setPath(s, "globalGraph.nope.lensMode", 1)).toBe(false);
  });
});
