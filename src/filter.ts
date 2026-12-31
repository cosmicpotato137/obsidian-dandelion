// Obsidian's graph filters, applied to the vault before a graph is drawn: the notes a search
// finds, attachments, links to notes that don't exist yet. (Orphans are left out by the model,
// which knows every link, tags and external links included; see `showOrphans` in layout.ts.)

import { TFile, type App } from "obsidian";
import type { GraphConfig } from "./graph/config";
import type { ContentDetails } from "./graph/layout";
import { matchQuery, needsContent, parseQuery, type SearchTarget } from "./search";
import type { VaultData } from "./vault";

/** What a node that isn't a note, a tag or an external link is. */
export type NodeKind = "attachment" | "unresolved";

export interface FilteredVault {
  /** The notes shown, with the attachments and missing notes they link to as nodes of their own. */
  data: Map<string, ContentDetails>;
  /** Which of those nodes are attachments or missing notes, by ID. */
  kinds: Record<string, NodeKind>;
  /** A string that changes whenever what the graph would draw does. */
  signature: string;
}

/** The ID of a missing note's node: what links name it, so it can't be taken for a file's path. */
export function unresolvedId(linktext: string): string {
  return "?" + linktext;
}

/** The note (`linktext`) a missing note's node stands for. */
export function unresolvedLink(id: string): string {
  return id.slice(1);
}

/** The notes the search in `config` finds, or null when it finds every note. */
async function searchedNotes(
  app: App,
  vault: VaultData,
  search: string,
): Promise<Set<string> | null> {
  const query = parseQuery(search);
  if (!query) return null;
  const withText = needsContent(query);
  const found = new Set<string>();
  for (const [path, details] of vault.data) {
    const file = app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) continue;
    const target: SearchTarget = {
      path,
      name: file.name,
      tags: details.tags ?? [],
      properties: app.metadataCache.getFileCache(file)?.frontmatter ?? {},
    };
    if (withText) {
      try {
        target.content = await app.vault.cachedRead(file);
      } catch (_err) {
        target.content = "";
      }
    }
    if (matchQuery(query, target)) found.add(path);
  }
  return found;
}

/** The part of `vault` a graph with `config` draws, round `current` (always shown). */
export async function filterVault(
  app: App,
  vault: VaultData,
  config: GraphConfig,
  current: string | null,
): Promise<FilteredVault> {
  // The search is typed into the search button's field: without the button, there is none.
  const found = await searchedNotes(app, vault, config.searchButton ? (config.search ?? "") : "");
  const shown = (path: string) => found === null || found.has(path) || path === current;
  const data = new Map<string, ContentDetails>();
  const kinds: Record<string, NodeKind> = {};

  for (const [path, details] of vault.data) {
    if (!shown(path)) continue;
    const links: string[] = [];
    for (const dest of details.links ?? []) {
      if (vault.data.has(dest)) {
        // A note left out by the search takes its links with it.
        if (shown(dest)) links.push(dest);
      } else if (config.showAttachments) {
        links.push(dest);
        if (!data.has(dest)) {
          data.set(dest, { title: dest.split("/").pop() ?? dest, links: [] });
          kinds[dest] = "attachment";
        }
      }
    }
    if (!config.hideUnresolved) {
      for (const linktext of vault.unresolved[path] ?? []) {
        const id = unresolvedId(linktext);
        links.push(id);
        if (!data.has(id)) {
          data.set(id, { title: linktext, links: [] });
          kinds[id] = "unresolved";
        }
      }
    }
    data.set(path, { ...details, links });
  }

  const signature = JSON.stringify([
    [...data].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
    kinds,
    vault.externalLinks,
    vault.linkImages,
  ]);
  return { data, kinds, signature };
}
