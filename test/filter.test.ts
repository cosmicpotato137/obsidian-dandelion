import { describe, expect, it } from "vitest";
import { TFile, type App } from "obsidian";
import {
  globalGraphDefaults,
  mergeGraphConfig,
  type PartialGraphConfig,
} from "../src/graph/config";
import { filterVault, unresolvedId, unresolvedLink } from "../src/filter";
import type { VaultData } from "../src/vault";

const makeFile = (path: string) => new (TFile as unknown as new (path: string) => TFile)(path);

const texts: Record<string, string> = {
  "a.md": "Apples",
  "b.md": "Bananas",
  "c.md": "Cherries and apples",
};

const vault: VaultData = {
  data: new Map([
    ["a.md", { title: "A", links: ["b.md", "pic.png"], tags: ["fruit"] }],
    ["b.md", { title: "B", links: [] }],
    ["c.md", { title: "C", links: ["a.md"], tags: ["fruit/red"] }],
  ]),
  externalLinks: {},
  linkImages: {},
  unresolved: { "b.md": ["Durian"] },
  signature: "",
};

const app = {
  vault: {
    getAbstractFileByPath: (path: string) => (texts[path] !== undefined ? makeFile(path) : null),
    cachedRead: async (file: TFile) => texts[file.path] ?? "",
  },
  metadataCache: { getFileCache: () => ({ frontmatter: {} }) },
} as unknown as App;

const filter = (over: PartialGraphConfig, current: string | null = null) =>
  filterVault(app, vault, mergeGraphConfig(globalGraphDefaults, over), current);

describe("filterVault", () => {
  it("leaves the notes as they are by default", async () => {
    const { data, kinds } = await filter({});
    expect([...data.keys()]).toEqual(["a.md", "b.md", "c.md"]);
    expect(data.get("a.md")!.links).toEqual(["b.md"]);
    expect(kinds).toEqual({});
  });

  it("shows only the notes a search finds, and the current note, without links to the rest", async () => {
    const { data } = await filter({ search: "apples" }, "b.md");
    expect([...data.keys()]).toEqual(["a.md", "b.md", "c.md"]);
    const tagged = await filter({ search: "tag:#fruit -cherries" });
    expect([...tagged.data.keys()]).toEqual(["a.md"]);
    expect(tagged.data.get("a.md")!.links).toEqual([]);
  });

  it("searches only while the graph has its search button", async () => {
    const { data } = await filter({ search: "bananas", searchButton: false });
    expect([...data.keys()]).toEqual(["a.md", "b.md", "c.md"]);
  });

  it("adds attachments and notes that don't exist yet as nodes of their own", async () => {
    const { data, kinds } = await filter({ showAttachments: true, hideUnresolved: false });
    expect(data.get("a.md")!.links).toEqual(["b.md", "pic.png"]);
    expect(data.get("b.md")!.links).toEqual([unresolvedId("Durian")]);
    expect(data.get("pic.png")!.title).toBe("pic.png");
    expect(data.get(unresolvedId("Durian"))!.title).toBe("Durian");
    expect(kinds).toEqual({ "pic.png": "attachment", [unresolvedId("Durian")]: "unresolved" });
    expect(unresolvedLink(unresolvedId("Durian"))).toBe("Durian");
  });

  it("changes its signature only when what it shows does", async () => {
    const a = await filter({});
    const b = await filter({ search: "" });
    const c = await filter({ search: "bananas" });
    expect(b.signature).toBe(a.signature);
    expect(c.signature).not.toBe(a.signature);
  });
});
