import { describe, expect, it } from "vitest";
import { settingsFromText, settingsToText } from "../src/transfer";
import { defaultSettings } from "../src/settings";

describe("exporting and importing settings", () => {
  it("writes every setting of both graphs, and reads them back as they were", () => {
    const settings = defaultSettings();
    settings.localGraph.depth = 3;
    settings.globalGraph.search = "tag:#book";
    settings.globalGraph.display.graphStyle = "goo";
    const text = settingsToText(settings);
    const parsed = JSON.parse(text) as Record<string, Record<string, unknown>>;
    expect(Object.keys(parsed)).toEqual(["localGraph", "globalGraph"]);
    expect(Object.keys(parsed.globalGraph!).sort()).toEqual(
      Object.keys(defaultSettings().globalGraph).sort(),
    );
    expect(settingsFromText(text)).toEqual({ settings, ignored: [] });
  });

  it("fills in what is left out, and renames and drops options as saved settings are", () => {
    const { settings, ignored } = settingsFromText(
      JSON.stringify({
        localGraph: { depth: 2, gone: true, display: { lens: "scroll" } },
        globalGraph: { forces: { repelForce: 15 } },
      }),
    );
    const expected = defaultSettings();
    expected.localGraph.depth = 2;
    expected.localGraph.display.lensMode = "fixed";
    expected.globalGraph.forces.repelForce = 15;
    expect(settings).toEqual(expected);
    expect(ignored).toEqual([]);
  });

  it("keeps the default for a value of the wrong type, and says which", () => {
    const { settings, ignored } = settingsFromText(
      JSON.stringify({
        localGraph: { depth: "two", display: { arrows: 1 }, forces: "none" },
        globalGraph: { homePage: "start" },
      }),
    );
    expect(settings.localGraph.depth).toBe(1);
    expect(settings.localGraph.display.arrows).toBe(false);
    expect(settings.localGraph.forces).toEqual(defaultSettings().localGraph.forces);
    expect(settings.globalGraph.homePage).toBe("start");
    expect(ignored.sort()).toEqual([
      "localGraph.depth",
      "localGraph.display.arrows",
      "localGraph.forces",
    ]);
  });

  it("refuses text that isn't settings, saying why", () => {
    expect(() => settingsFromText("{ localGraph: ")).toThrow(/^Not valid JSON/);
    expect(() => settingsFromText("[1, 2]")).toThrow(/localGraph/);
    expect(() => settingsFromText('{ "depth": 2 }')).toThrow(/localGraph/);
  });
});
