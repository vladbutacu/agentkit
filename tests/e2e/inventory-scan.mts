// Finds every interactive element Control can show, so the inventory can be
// checked against the source. HTML elements get a stable selector-style key.
// Elements the scripts build get `<file>:<function>:<tag>#<n>` keys, where the
// function is the nearest named function above the call.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const interactive = "button|a|input|select|textarea|summary|form|dialog";
const roles = "switch|button|tab|link|checkbox|menuitem|option|radio";

export const telemetryDirectory = new URL("../../hooks/telemetry/", import.meta.url);

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}(?:="([^"]*)")?(?=\\s|/?$)`).exec(attributes);
  return match ? match[1] ?? "" : undefined;
}

/** Keys for the interactive elements written in dashboard.html. */
export function scanHtml(html: string): string[] {
  const keys = new Set<string>();
  for (const match of html.matchAll(/<([a-z][a-z0-9]*)\b((?:"[^"]*"|[^>"])*)>/g)) {
    const tag = match[1]!;
    const attributes = match[2]!.trim();
    const role = attribute(attributes, "role");
    const tabindex = attribute(attributes, "tabindex");
    const isInteractive = new RegExp(`^(?:${interactive})$`).test(tag) ||
      (role !== undefined && new RegExp(`^(?:${roles})$`).test(role)) || (tabindex !== undefined && Number(tabindex) >= 0);
    if (!isInteractive) continue;
    if (tag === "input" && attribute(attributes, "type") === "hidden") continue;
    const id = attribute(attributes, "id");
    const nav = attribute(attributes, "data-nav");
    const value = attribute(attributes, "data-v");
    const range = attribute(attributes, "data-range");
    const href = attribute(attributes, "href");
    const className = attribute(attributes, "class")?.split(/\s+/)[0];
    const key = id ? `${tag}#${id}` : nav ? `${tag}[data-nav=${nav}]` : value ? `${tag}[data-v=${value}]`
      : range ? `${tag}[data-range=${range}]` : attribute(attributes, "type") === "submit" ? `${tag}[type=submit]` : attribute(attributes, "data-sheet-close") !== undefined ? `${tag}[data-sheet-close]`
        : href ? `${tag}[href=${href}]` : className ? `${tag}.${className}` : tag;
    keys.add(`dashboard.html:${key}`);
  }
  return [...keys].sort();
}

/** Keys for the interactive elements the scripts build at run time. */
export function scanScript(file: string, source: string): string[] {
  const functions = [...source.matchAll(/(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)|(?:^|\n)\s*(?:export\s+)?(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/g)]
    .map((match) => ({ at: match.index ?? 0, name: match[1] ?? match[2]! }));
  const counts = new Map<string, number>();
  const found: { at: number; kind: string }[] = [];
  for (const match of source.matchAll(new RegExp(`(?<!querySelector(?:All)?)\\(\\s*(?:doc,\\s*)?"(${interactive})"`, "g"))) found.push({ at: match.index ?? 0, kind: match[1]! });
  // A tag chosen by a conditional, as in createElement(code ? "code" : "a").
  for (const call of source.matchAll(/createElement\(([^)]*\?[^)]*)\)/g)) {
    for (const tag of call[1]!.matchAll(new RegExp(`"(${interactive})"`, "g"))) found.push({ at: (call.index ?? 0) + tag.index, kind: tag[1]! });
  }
  for (const match of source.matchAll(new RegExp(`setAttribute\\(\\s*"role",\\s*"(${roles})"`, "g"))) found.push({ at: match.index ?? 0, kind: `role=${match[1]}` });
  for (const match of source.matchAll(/\.tabIndex\s*=\s*0\b/g)) found.push({ at: match.index ?? 0, kind: "tabindex" });
  const keys: string[] = [];
  for (const { at, kind } of found.sort((a, b) => a.at - b.at)) {
    const owner = functions.filter((entry) => entry.at <= at).at(-1)?.name ?? "module";
    const base = `${file}:${owner}:${kind}`;
    const index = (counts.get(base) ?? 0) + 1;
    counts.set(base, index);
    keys.push(`${base}#${index}`);
  }
  return keys;
}

/** Every key Control currently has, from the shipped page and the scripts beside it. */
export function scanControl(directory: URL = telemetryDirectory): string[] {
  const root = fileURLToPath(directory);
  const keys = scanHtml(readFileSync(join(root, "dashboard.html"), "utf8"));
  for (const file of readdirSync(root).filter((name) => name.endsWith(".js")).sort()) {
    keys.push(...scanScript(file, readFileSync(join(root, file), "utf8")));
  }
  return keys.sort();
}

export type InventoryEntry = { id: string; area: string; pending?: string; behaviour: string; elements: string[] };
export type Inventory = { entries: InventoryEntry[] };

/** Keys the page has but no entry lists, and keys an entry lists that the page no longer has. */
export function compareElements(keys: readonly string[], inventory: Inventory): { unlisted: string[]; stale: string[] } {
  const listed = new Set(inventory.entries.flatMap((entry) => entry.elements));
  const present = new Set(keys);
  return { unlisted: keys.filter((key) => !listed.has(key)), stale: [...listed].filter((key) => !present.has(key)) };
}

/** Entry ids a browser test names with covers("id"). */
export function coveredIds(testSources: readonly string[]): Set<string> {
  const ids = new Set<string>();
  for (const source of testSources) {
    for (const call of source.matchAll(/\bcovers\(([^)]*)\)/g)) {
      for (const id of call[1]!.matchAll(/"([^"]+)"/g)) ids.add(id[1]!);
    }
  }
  return ids;
}

/** Entries with no browser test and no pending ticket, plus pending markers a test has outgrown. */
export function checkCoverage(inventory: Inventory, testSources: readonly string[]): { untested: string[]; pending: string[]; outgrown: string[] } {
  const covered = coveredIds(testSources);
  const untested: string[] = [];
  const pending: string[] = [];
  const outgrown: string[] = [];
  for (const entry of inventory.entries) {
    if (entry.pending === undefined) {
      if (!covered.has(entry.id)) untested.push(entry.id);
    } else if (covered.has(entry.id)) outgrown.push(entry.id);
    else pending.push(`${entry.id} (ticket ${entry.pending})`);
  }
  return { untested, pending, outgrown };
}

export function readInventory(): Inventory {
  return JSON.parse(readFileSync(new URL("inventory.json", import.meta.url), "utf8")) as Inventory;
}

export function readBrowserTests(): string[] {
  const directory = fileURLToPath(new URL(".", import.meta.url));
  return readdirSync(directory).filter((name) => name.endsWith(".e2e.mts")).sort().map((name) => readFileSync(join(directory, name), "utf8"));
}
