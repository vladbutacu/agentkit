import assert from "node:assert/strict";
import { test } from "node:test";
import { renderInventory, toolLabel, toolMark } from "../../hooks/telemetry/inventory-view.js";

class Node {
  textContent = "";
  className = "";
  type = "";
  checked = false;
  attributes: Record<string,string> = {};
  children: Node[] = [];
  replaceChildren(...nodes: Node[]) { this.children = nodes; }
  append(...nodes: Node[]) { this.children.push(...nodes); }
  addEventListener(_name: string, callback: () => void) { this.change = () => { this.checked = !this.checked; callback(); }; }
  change = () => {};
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
}

test("inventory view identifies tools and wires a scoped Vault control", () => {
  const root = new Node();
  const created: Node[] = [];
  let choice = "";
  const document = { createElement: () => { const node = new Node(); created.push(node); return node; }, createTextNode: () => new Node() } as unknown as Document;
  renderInventory(document, root as unknown as HTMLElement, {
    agentkit: { version: "0.26.0" },
    globalSelection: { features: ["obsidian"], offered: ["obsidian"] },
    tools: [{ id: "claude", detected: true, enrolled: true, delivery: "plugin", features: [
      { id: "obsidian", status: "unknown" },
    ], version: { value: "0.25.0", status: "outdated" }, runningVersion: { value: "0.24.0", observedAt: 1 } },
      { id: "kiro-cli", detected: true, enrolled: false, delivery: null, features: [], version: null, runningVersion: null },
      { id: "freehand", detected: true, enrolled: false, delivery: null, features: [], version: null, runningVersion: null }],
  }, (tool, enabled) => { choice = `${tool}:${enabled}`; });
  const content = JSON.stringify(root);
  assert.match(content, /Claude Code/);
  assert.match(content, /unknown/);
  assert.match(content, /Saved global feature selection/);
  assert.match(content, /Installed version 0\.25\.0/);
  assert.match(content, /Last observed version 0\.24\.0/);
  assert.match(content, /Agentkit release 0\.26\.0/);
  assert.match(content, /Kiro CLI/);
  assert.match(content, /Freehand/);
  const toggle = created.find((node) => node.type === "checkbox");
  assert.ok(toggle);
  assert.equal(toggle.checked, false);
  toggle.change();
  assert.equal(choice, "claude:true");
});

test("inventory view uses text nodes for server supplied strings", () => {
  const root = new Node();
  const document = { createElement: () => new Node(), createTextNode: () => new Node() } as unknown as Document;
  renderInventory(document, root as unknown as HTMLElement, {
    agentkit: { version: "<img src=x>" },
    globalSelection: { features: [], offered: [] }, tools: [],
  }, () => {});
  assert.match(JSON.stringify(root), /<img src=x>/);
});

test("inventory exposes only supported actions and sends the selected tool", () => {
  const root = new Node();
  const created: Node[] = [];
  let selected: unknown;
  const document = { createElement: () => { const node = new Node(); created.push(node); return node; }, createTextNode: () => new Node() } as unknown as Document;
  renderInventory(document, root as unknown as HTMLElement, {
    agentkit: { version: "0.26.0" },
    globalSelection: { features: [], offered: [] },
    tools: [
      { id: "codex", detected: true, enrolled: true, delivery: "links", features: [], version: null, runningVersion: null,
        actions: [{ id: "repair" }, { id: "delivery", value: "native" }], hostActions: ["Start a new Codex session after changing delivery."] },
      { id: "crew", detected: false, enrolled: false, delivery: null, features: [], version: null, runningVersion: null, actions: [] },
    ],
  }, () => {}, (choice) => { selected = choice; });
  assert.match(JSON.stringify(root), /Start a new Codex session/);
  const repair = created.find((node) => node.textContent === "Repair Agentkit");
  assert.ok(repair);
  repair.change();
  assert.deepEqual(selected, { tool: "codex", action: "repair" });
  assert.ok(!created.some((node) => node.textContent === "Install Agentkit"));
});

test("inventory shows the release source, feature rows, notices and the delivery choice it was given", () => {
  const root = new Node();
  const created: Node[] = [];
  let selected: unknown;
  const document = { createElement: () => { const node = new Node(); created.push(node); return node; }, createTextNode: () => new Node() } as unknown as Document;
  renderInventory(document, root as unknown as HTMLElement, {
    agentkit: { version: "0.26.0", source: "github" },
    globalSelection: { features: ["desloppify"], offered: ["desloppify"] },
    cachedPlugins: [{ id: "agentkit", ref: "main", revision: "0123456789abcdef" }],
    tools: [
      { id: "codex", detected: true, enrolled: true, delivery: "links", status: "outdated", version: null, runningVersion: null,
        features: [
          { id: "desloppify", status: "enabled", scope: "shared", controlNotice: "Managed outside Control." },
          { id: "other", status: "missing" },
        ],
        actions: [{ id: "delivery", value: "native" }, { id: "delivery", value: "links" }, { id: "unknown" } as never] },
      // A tool whose server answer has no feature list and no known installation method.
      { id: "mystery", detected: true, enrolled: true, delivery: "other", version: null, runningVersion: null } as never,
    ],
  }, () => {}, (choice) => { selected = choice; });
  const content = JSON.stringify(root);
  assert.match(content, /Agentkit release 0\.26\.0 · github/);
  assert.match(content, /Cached agentkit · main · 0123456789ab/);
  assert.match(content, /Desloppify · enabled · Shared/);
  assert.match(content, /other · missing/);
  assert.match(content, /Managed outside Control\./);
  assert.match(content, /Installation method unknown/);
  assert.match(content, /Enrolled · Linked skills · outdated/);
  assert.match(content, /mystery/);
  assert.ok(!created.some((node) => node.textContent === "unknown"));
  created.find((node) => node.textContent === "Use native plugin")?.change();
  assert.deepEqual(selected, { tool: "codex", action: "delivery", value: "native" });
  assert.ok(created.some((node) => node.textContent === "Link skills"));
});

/** A DOM node with just what toolMark touches. */
class Tile {
  className = "";
  textContent = "";
  src = "";
  alt = "";
  attributes: Record<string, string> = {};
  children: Tile[] = [];
  classes = new Set<string>();
  get firstElementChild() { return this.children[0]; }
  get classList() { return { remove: (name: string) => { this.classes.delete(name); } }; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  append(...nodes: Tile[]) { this.children.push(...nodes); }
}

test("tool marks use the official logo, a light and dark pair, or initials for an unknown tool", () => {
  const document = { createElement: () => new Tile() } as unknown as Document;
  const single = toolMark(document, "claude") as unknown as Tile;
  assert.equal(single.className, "mark logo");
  assert.equal(single.children.length, 1);
  assert.equal(single.children[0]?.src, "/control-logos/claude-code.svg");
  const pair = toolMark(document, "codex") as unknown as Tile;
  assert.deepEqual(pair.children.map((image) => image.className), ["lg-l", "lg-d"]);
  const initials = toolMark(document, "kiro-ide") as unknown as Tile;
  assert.equal(initials.children[0]?.src, "/control-logos/kiro.svg");
  const unknownTwoWords = toolMark(document, "acme-tool") as unknown as Tile;
  assert.equal(unknownTwoWords.className, "mark");
  assert.equal(unknownTwoWords.textContent, "AT");
  const unknownOneWord = toolMark(document, "zed") as unknown as Tile;
  assert.equal(unknownOneWord.textContent, "ze");
  assert.equal(toolLabel("zed"), "zed");
  assert.equal(toolLabel("kiro-cli"), "Kiro CLI");
});

test("tools without an official logo get a letter tile from their name", () => {
  const document = { createElement: () => new Node() } as unknown as Document;
  const tile = (id: string) => toolMark(document, id) as unknown as Node;
  assert.equal(tile("my-tool").textContent, "MT");
  assert.equal(tile("zed").textContent, "ze");
  assert.equal(tile("my-tool").className, "mark");
});
