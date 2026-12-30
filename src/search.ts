// Obsidian's search syntax, for the graph's "Search files" filter: the part of it that picks notes.
//
// - Words must all be found (in any case) in the note's path or text; `"a phrase"` as written.
// - `OR` between terms finds either; `-term` leaves out notes that have it; `( ... )` groups.
// - `/regex/` matches a JavaScript regular expression.
// - `file:`, `path:` and `content:` look only in the file name, the path or the text; `tag:#t`
//   finds notes tagged #t or a tag nested in it (#t/u); `line:( ... )` needs every term on one
//   line. Each takes a term or a group: `file:(draft OR idea)`.
// - `[property]` finds notes with that property; `[property:value]` with a value containing it.
//
// Obsidian's other operators (`section:`, `block:`, `task:` and so on) look in the text here.

export type Field = "any" | "file" | "path" | "content" | "tag" | "line";

type Matcher = { kind: "text"; value: string } | { kind: "regex"; re: RegExp };

export type Query =
  | { type: "and"; items: Query[] }
  | { type: "or"; items: Query[] }
  | { type: "not"; item: Query }
  | { type: "term"; field: Field; match: Matcher }
  | { type: "line"; item: Query }
  | { type: "property"; name: string; match: Matcher | null };

/** What a note is matched against. `content` is needed only if `needsContent` says so. */
export interface SearchTarget {
  path: string;
  /** The file name, with its extension. */
  name: string;
  /** Its tags, without their `#`. */
  tags: string[];
  /** Its frontmatter. */
  properties: Record<string, unknown>;
  content?: string;
}

type Token =
  | { t: "(" }
  | { t: ")" }
  | { t: "or" }
  | { t: "not" }
  | { t: "op"; field: Field | "line" }
  | { t: "term"; match: Matcher }
  | { t: "property"; name: string; value: Matcher | null };

const OPERATORS: Record<string, Field> = {
  file: "file",
  path: "path",
  content: "content",
  tag: "tag",
  line: "line",
  // Not told apart here: they look in the text.
  section: "content",
  block: "content",
  task: "content",
  "task-todo": "content",
  "task-done": "content",
  "match-case": "content",
  "ignore-case": "content",
};

/** A word, quoted phrase or regular expression starting at `text[i]`, and where it ends. */
function readTerm(text: string, i: number): { match: Matcher; end: number } {
  if (text[i] === '"') {
    let j = i + 1;
    let value = "";
    while (j < text.length && text[j] !== '"') {
      if (text[j] === "\\" && j + 1 < text.length) j++;
      value += text[j];
      j++;
    }
    return { match: { kind: "text", value: value.toLowerCase() }, end: j + 1 };
  }
  if (text[i] === "/") {
    let j = i + 1;
    while (j < text.length && text[j] !== "/") {
      if (text[j] === "\\") j++;
      j++;
    }
    if (j < text.length) {
      const flags = /^[gimsuy]*/.exec(text.slice(j + 1))?.[0] ?? "";
      try {
        const re = new RegExp(text.slice(i + 1, j), flags.replace(/g/g, ""));
        return { match: { kind: "regex", re }, end: j + 1 + flags.length };
      } catch (_err) {
        // Not a valid expression: read as a word below.
      }
    }
  }
  let j = i;
  while (j < text.length && !/[\s()]/.test(text[j]!)) j++;
  return { match: { kind: "text", value: text.slice(i, j).toLowerCase() }, end: j };
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === "(" || c === ")") {
      tokens.push({ t: c });
      i++;
      continue;
    }
    if (c === "-" && i + 1 < text.length && !/\s/.test(text[i + 1]!)) {
      tokens.push({ t: "not" });
      i++;
      continue;
    }
    if (c === "[") {
      const close = text.indexOf("]", i);
      if (close > i) {
        const inner = text.slice(i + 1, close);
        const colon = inner.indexOf(":");
        const name = (colon < 0 ? inner : inner.slice(0, colon)).trim().replace(/^"|"$/g, "");
        const raw = colon < 0 ? "" : inner.slice(colon + 1).trim();
        tokens.push({
          t: "property",
          name: name.toLowerCase(),
          value: raw === "" ? null : readTerm(raw, 0).match,
        });
        i = close + 1;
        continue;
      }
    }
    const op = /^([a-z-]+):/i.exec(text.slice(i));
    if (op && OPERATORS[op[1]!.toLowerCase()]) {
      tokens.push({ t: "op", field: OPERATORS[op[1]!.toLowerCase()]! });
      i += op[0].length;
      continue;
    }
    const { match, end } = readTerm(text, i);
    if (match.kind === "text" && match.value === "or" && text.slice(i, end) === "OR") {
      tokens.push({ t: "or" });
    } else if (match.kind === "regex" || match.value !== "") {
      tokens.push({ t: "term", match });
    }
    i = Math.max(end, i + 1);
  }
  return tokens;
}

/** `query` with its unqualified terms looking in `field`. */
function withField(query: Query, field: Field): Query {
  switch (query.type) {
    case "term":
      return query.field === "any" ? { ...query, field } : query;
    case "and":
    case "or":
      return { ...query, items: query.items.map((q) => withField(q, field)) };
    case "not":
      return { ...query, item: withField(query.item, field) };
    default:
      return query;
  }
}

/** The query `text` asks for, or null if it asks for nothing (every note). */
export function parseQuery(text: string): Query | null {
  const tokens = tokenize(text);
  let at = 0;

  function parseOr(): Query | null {
    const items: Query[] = [];
    const first = parseAnd();
    if (first) items.push(first);
    while (tokens[at]?.t === "or") {
      at++;
      const next = parseAnd();
      if (next) items.push(next);
    }
    if (items.length === 0) return null;
    return items.length === 1 ? items[0]! : { type: "or", items };
  }

  function parseAnd(): Query | null {
    const items: Query[] = [];
    while (at < tokens.length && tokens[at]!.t !== ")" && tokens[at]!.t !== "or") {
      const item = parseUnary();
      if (item) items.push(item);
    }
    if (items.length === 0) return null;
    return items.length === 1 ? items[0]! : { type: "and", items };
  }

  function parseUnary(): Query | null {
    if (tokens[at]?.t === "not") {
      at++;
      const item = parseUnary();
      return item ? { type: "not", item } : null;
    }
    return parsePrimary();
  }

  function parsePrimary(): Query | null {
    const token = tokens[at++];
    if (!token) return null;
    switch (token.t) {
      case "(": {
        const inner = parseOr();
        if (tokens[at]?.t === ")") at++;
        return inner;
      }
      case "op": {
        const operand = tokens[at]?.t === "(" || tokens[at]?.t === "term" ? parsePrimary() : null;
        if (!operand) return null;
        if (token.field === "line") return { type: "line", item: withField(operand, "line") };
        return withField(operand, token.field);
      }
      case "term":
        return { type: "term", field: "any", match: token.match };
      case "property":
        return { type: "property", name: token.name, match: token.value };
      default:
        // A stray ")" or "OR": skipped.
        return null;
    }
  }

  let query: Query | null = null;
  const parts: Query[] = [];
  while (at < tokens.length) {
    const part = parseOr();
    if (part) parts.push(part);
    // Skip a ")" with no "(" before it.
    if (tokens[at]?.t === ")") at++;
  }
  if (parts.length === 1) query = parts[0]!;
  else if (parts.length > 1) query = { type: "and", items: parts };
  return query;
}

/** Whether matching `query` needs the notes' text. */
export function needsContent(query: Query | null): boolean {
  if (!query) return false;
  switch (query.type) {
    case "and":
    case "or":
      return query.items.some(needsContent);
    case "not":
      return needsContent(query.item);
    case "term":
      return query.field === "any" || query.field === "content" || query.field === "line";
    case "line":
      return true;
    default:
      return false;
  }
}

function found(match: Matcher, text: string): boolean {
  return match.kind === "regex" ? match.re.test(text) : text.toLowerCase().includes(match.value);
}

function tagFound(match: Matcher, tags: string[]): boolean {
  if (match.kind === "regex") return tags.some((t) => match.re.test("#" + t));
  const want = match.value.replace(/^#/, "");
  if (want === "") return tags.length > 0;
  return tags.some((t) => {
    const tag = t.toLowerCase();
    return tag === want || tag.startsWith(want + "/");
  });
}

function propertyValues(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(propertyValues);
  if (typeof value === "object") return [JSON.stringify(value)];
  return [String(value)];
}

/** Whether `target` is found by `query`; `line` is the line a `line:` group is looking at. */
export function matchQuery(query: Query, target: SearchTarget, line?: string): boolean {
  switch (query.type) {
    case "and":
      return query.items.every((q) => matchQuery(q, target, line));
    case "or":
      return query.items.some((q) => matchQuery(q, target, line));
    case "not":
      return !matchQuery(query.item, target, line);
    case "line":
      return (target.content ?? "").split("\n").some((l) => matchQuery(query.item, target, l));
    case "property": {
      const key = Object.keys(target.properties).find((k) => k.toLowerCase() === query.name);
      if (key === undefined) return false;
      const values = propertyValues(target.properties[key]);
      if (!query.match) return values.length > 0;
      const match = query.match;
      return values.some((v) => found(match, v));
    }
    case "term":
      switch (query.field) {
        case "file":
          return found(query.match, target.name);
        case "path":
          return found(query.match, target.path);
        case "content":
          return found(query.match, target.content ?? "");
        case "line":
          return found(query.match, line ?? target.content ?? "");
        case "tag":
          return tagFound(query.match, target.tags);
        default:
          return found(query.match, target.path) || found(query.match, target.content ?? "");
      }
  }
}
