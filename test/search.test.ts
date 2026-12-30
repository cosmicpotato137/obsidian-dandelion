import { describe, expect, it } from "vitest";
import { matchQuery, needsContent, parseQuery, type SearchTarget } from "../src/search";

const note = (over: Partial<SearchTarget> = {}): SearchTarget => ({
  path: "Projects/Garden plan.md",
  name: "Garden plan.md",
  tags: ["project/garden", "Idea"],
  properties: { status: "Draft", aliases: ["Allotment", "Plot"], year: 2026 },
  content: "Tomatoes and beans.\nWater the beans daily.\nCompost in spring.",
  ...over,
});

const finds = (query: string, target = note()) => {
  const q = parseQuery(query);
  return q === null ? true : matchQuery(q, target);
};

describe("parseQuery and matchQuery", () => {
  it("finds every note for an empty query", () => {
    expect(parseQuery("")).toBeNull();
    expect(parseQuery("   ")).toBeNull();
  });

  it("needs every word, in the path or the text, in any case", () => {
    expect(finds("garden TOMATOES")).toBe(true);
    expect(finds("garden potatoes")).toBe(false);
  });

  it("matches quoted phrases as written, and regular expressions", () => {
    expect(finds('"water the beans"')).toBe(true);
    expect(finds('"beans water"')).toBe(false);
    expect(finds("/Tom[a-z]+es/")).toBe(true);
    expect(finds("/tom[a-z]+es/")).toBe(false);
  });

  it("negates, ors and groups", () => {
    expect(finds("-potatoes")).toBe(true);
    expect(finds("-beans")).toBe(false);
    expect(finds("potatoes OR beans")).toBe(true);
    expect(finds("(potatoes OR peas) compost")).toBe(false);
    expect(finds("(potatoes OR beans) -(roses OR lilies)")).toBe(true);
  });

  it("looks only where file:, path:, content: and line: say", () => {
    expect(finds("file:garden")).toBe(true);
    expect(finds("file:projects")).toBe(false);
    expect(finds("path:projects/")).toBe(true);
    expect(finds("content:garden")).toBe(false);
    expect(finds("content:compost")).toBe(true);
    expect(finds("file:(plan OR list)")).toBe(true);
    expect(finds("line:(water beans)")).toBe(true);
    expect(finds("line:(tomatoes daily)")).toBe(false);
  });

  it("finds tags, and the tags nested in them", () => {
    expect(finds("tag:#project")).toBe(true);
    expect(finds("tag:project/garden")).toBe(true);
    expect(finds("tag:#garden")).toBe(false);
    expect(finds("tag:#idea")).toBe(true);
    expect(finds("tag:#proj")).toBe(false);
  });

  it("finds properties, and property values", () => {
    expect(finds("[status]")).toBe(true);
    expect(finds("[status:draft]")).toBe(true);
    expect(finds("[status:final]")).toBe(false);
    expect(finds("[aliases:plot]")).toBe(true);
    expect(finds("[year:2026]")).toBe(true);
    expect(finds("[missing]")).toBe(false);
  });

  it("reads Obsidian's other operators as text, and survives stray brackets", () => {
    expect(finds("task:beans")).toBe(true);
    expect(finds("beans )")).toBe(true);
    expect(finds("( beans")).toBe(true);
    expect(finds("/[unclosed/")).toBe(false);
  });

  it("knows which queries need the notes' text", () => {
    expect(needsContent(parseQuery("file:garden tag:#idea [status]"))).toBe(false);
    expect(needsContent(parseQuery("file:garden beans"))).toBe(true);
    expect(needsContent(parseQuery("line:(a b)"))).toBe(true);
    expect(needsContent(null)).toBe(false);
  });
});
