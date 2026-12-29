import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { hosts } from "../../hooks/telemetry/contracts.mts";

// The test script builds the TypeScript sources first; the built list imports cleanly without a loader.
const { pluginFiles: controlFiles } = await import(new URL("../../src/distribution/plugin-files.mts", import.meta.url).href) as { pluginFiles: string[] };
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const page = read("hooks/telemetry/dashboard.html");
const css = read("hooks/telemetry/control.css") + read("hooks/telemetry/dashboard.css");
const shippedUi = ["dashboard.html", "control-ui.js", "control-setup.js", "control-updates.js", "control-sheet.js", "control-icons.js",
  "inventory-view.js", "dashboard-client.js", "dashboard-start.js", "dashboard-vault.js", "skill-insights.js", "heatmap.js", "release-markdown.js"];

test("Control screens: one navigation rail and one tab row per page", () => {
  for (const screen of ["overview", "analytics", "settings", "setup"]) {
    assert.match(page, new RegExp(`data-control-page="${screen}"`));
  }
  assert.doesNotMatch(page, /data-control-page="updates"/);
  const rail = page.slice(page.indexOf('<nav class="rail"'), page.indexOf("</nav>", page.indexOf('<nav class="rail"')));
  assert.match(rail, />Integrations<\/a>/);
  assert.match(rail, /data-nav="analytics">.*Analytics<\/a>/);
  assert.match(rail, /data-nav="settings">.*Settings<\/a>/);
  assert.doesNotMatch(rail, /data-nav="(analytics|settings)\//);
  const tabs = page.match(/<nav class="tabs" aria-label="Analytics pages">.*?<\/nav>/s)?.[0] ?? "";
  for (const tab of ["overview", "skills", "references", "sessions"]) assert.match(tabs, new RegExp(`data-nav="analytics/${tab}"`));
  const settings = page.slice(page.indexOf('data-control-page="settings"'), page.indexOf('data-control-page="analytics"'));
  assert.equal([...settings.matchAll(/<h1 class="t-page"[^>]*>Settings<\/h1>/g)].length, 1, "one shared Settings heading");
  assert.equal([...settings.matchAll(/<nav class="tabs" aria-label="Settings pages">/g)].length, 1);
  assert.doesNotMatch(settings, /class="subtabs"|sset-h/);
  assert.doesNotMatch(rail, /\?view=(tools|features|updates)/);
  assert.match(page, /<nav class="mbar"/);
  for (const section of ["general", "updates"]) assert.match(page, new RegExp(`data-settings-section="${section}"`));
  for (const tab of ["overview", "skills", "references", "sessions"]) assert.match(page, new RegExp(`data-analytics-tab="${tab}"`));
  for (const id of ["control-check-releases", "release-changes", "control-update-scope", "control-policy", "control-startup", "control-repair", "control-uninstall", "control-remember-browser", "retention-mode"]) {
    assert.match(page, new RegExp(`id="${id}"`));
  }
  assert.match(page, /id="control-release-notice" hidden/);
  assert.match(page, /id="codex-hook-notice" role="status" hidden/);
  assert.match(page, /data-range="1"[^>]*>Today</);
  const telemetry = page.slice(page.indexOf('data-control-page="analytics"'), page.indexOf('<aside class="sheet"'));
  for (const id of ["filters", "chart", "skill-rows", "reference-rows", "heat-chart", "sessions", "eval-file"]) {
    assert.match(telemetry, new RegExp(`id="${id}"`));
  }
  // The reference sections stay visible side by side below the session lists.
  const refs = telemetry.slice(telemetry.indexOf('<div class="refs">'));
  for (const title of ["Turn recording", "Session metrics", "What each host reports"]) assert.match(refs, new RegExp(`>${title}<`));
});

test("sections have no introductions and rows have no helper lines", () => {
  const settings = page.slice(page.indexOf('data-control-page="settings"'), page.indexOf('data-control-page="analytics"'));
  // A heading is followed by its rows, never by a sentence.
  assert.doesNotMatch(settings, /<\/h2><p /);
  for (const copy of ["How Control looks", "How long Analytics keeps", "Open Control from a bookmark", "The local service that runs",
    "Rewrites service files", "Stops Control.", "Agentkit on this computer", "What this release adds"]) {
    assert.doesNotMatch(page, new RegExp(copy), copy);
  }
  const panel = read("hooks/telemetry/control-ui.js");
  for (const copy of ["How this tool loads Agentkit", "Shared notes from your Obsidian vault", "Relinks skills", "Takes out skills"]) {
    assert.doesNotMatch(panel, new RegExp(copy), copy);
  }
  // State values that are data stay.
  assert.match(page, /id="control-retention"/);
  assert.match(page, /id="control-browser-status">Not remembered</);
  assert.match(settings, /<h2 class="t-sec">Preferences<\/h2>/);
  assert.match(settings, /class="settings-heading"><h2 class="t-sec">Control service<\/h2><span class="st none" id="control-service-state"/);
  assert.match(css, /@container updates \(max-width:720px\)/);
  assert.match(css, /@media\(max-width:640px\)\{\s*\.sset-b.rows/);
});

test("the satin background has a value with the System theme in light and dark", () => {
  // light-dark() takes colours only; a percentage inside it drops the whole background declaration.
  assert.doesNotMatch(css, /light-dark\(\s*-?[\d.]+%/);
  assert.match(css, /:root\{--satin-1:light-dark\([^)]*\);--satin-2:light-dark\([^)]*\);--satin-a:42%;--satin-b:40%\}/);
  assert.match(css, /@media \(prefers-color-scheme:dark\)\{:root:not\(\[data-theme=light\]\)\{--satin-a:30%;--satin-b:34%\}\}/);
  assert.match(css, /:root\[data-theme=dark\]\{--satin-a:30%;--satin-b:34%\}/);
  assert.match(css, /body\{background:\s*radial-gradient/);
});

test("the shipped UI has no collapsible sections", () => {
  for (const file of shippedUi) {
    const source = read(`hooks/telemetry/${file}`);
    assert.doesNotMatch(source, /<details|<summary|createElement\("details"\)|createElement\("summary"\)|HTMLDetailsElement/, file);
  }
  assert.doesNotMatch(css, /\bdetails\b|\bsummary\b/);
});

test("Custom dates is a popover anchored under the time range control", () => {
  const start = page.indexOf('id="range-label-title"');
  const range = page.slice(start, page.indexOf("</form>", start));
  assert.match(range, /id="range-custom" data-pop="range-picker" aria-haspopup="dialog" aria-expanded="false"[^>]*>Custom</);
  assert.match(range, /<div class="pop" id="range-picker" role="dialog" aria-label="Custom dates" hidden>/);
  // The popover is a child of the time range field, so it hangs from it instead of pushing content down.
  assert.ok(range.indexOf('class="pop"') > range.indexOf('id="range-custom"'));
  assert.match(css, /\.filters \.fl\{position:relative\}/);
  assert.match(css, /\.pop\{position:absolute;[^}]*top:calc\(100% \+ 8px\)/);
  assert.match(css, /\.filters \.fl>\.pop\{right:0;left:auto\}/);
  assert.match(css, /@media \(max-width:640px\)\{\.filters \.fl>\.pop\{right:auto;left:0;/);
});

test("chart data is also a visually hidden table for screen readers", () => {
  const table = page.slice(page.indexOf('id="chart-details"') - 20, page.indexOf("</table>", page.indexOf('id="chart-details"')));
  assert.match(table, /<div class="vh" id="chart-details"><table><caption>/);
  assert.match(table, /<tbody id="chart-table">/);
  assert.match(css, /\.vh\{position:absolute!important;width:1px;height:1px;[^}]*clip-path:inset\(50%\)/);
});

test("every telemetry host has a name, a chart colour, a report line and a logo", async () => {
  const { toolLabel, toolMark } = await import("../../hooks/telemetry/inventory-view.js");
  const client = read("hooks/telemetry/dashboard-client.js");
  const insights = read("hooks/telemetry/skill-insights.js");
  const coverage = page.slice(page.indexOf('id="coverage-title"'), page.indexOf("</dl>", page.indexOf('id="coverage-title"')));
  const images: string[] = [];
  const fakeDocument = { createElement: () => ({ append(child: { src?: string }) { if (child.src) images.push(child.src); }, setAttribute() {}, className: "", classList: { remove() {} }, firstElementChild: null }) } as unknown as Document;
  for (const host of hosts) {
    const name = toolLabel(host);
    assert.notEqual(name, host, `${host} has a display name`);
    assert.match(client, new RegExp(`${host}: "`), `dashboard-client names ${host}`);
    assert.match(insights, new RegExp(`${host}: "`), `skill-insights names ${host}`);
    assert.match(coverage, new RegExp(`<dt class="t-item">${toolLabel(host === "kiro" ? "kiro" : host)}</dt>`), `What each host reports covers ${host}`);
    assert.match(css, new RegExp(`\\.${host}\\{--c:var\\(--c\\d+\\)\\}`), `${host} has a chart colour`);
  }
  for (const tool of [...hosts, "kiro-cli", "kiro-ide", "freehand", "vibe", "crew"]) {
    images.length = 0;
    toolMark(fakeDocument, tool);
    assert.ok(images.length, `${tool} has an official logo`);
    for (const src of images) {
      const file = `assets/logos/${src.replace("/control-logos/", "")}`;
      assert.ok(existsSync(new URL(`../../${file}`, import.meta.url)), `${file} exists`);
      assert.ok(controlFiles.includes(file), `${file} ships in the package`);
      assert.match(read("assets/logos/README.md"), new RegExp(`\`${file.slice("assets/logos/".length).replace(".", "\\.")}\``), `${file} has a source row`);
    }
  }
  // Single-colour marks ship a light and a dark file.
  for (const tool of ["codex", "pi"]) {
    images.length = 0;
    toolMark(fakeDocument, tool);
    assert.equal(images.length, 2, `${tool} switches its mark with the theme`);
  }
});

test("fonts ship locally with their licence and load from this origin only", () => {
  const faces = [...css.matchAll(/@font-face\{[^}]*src:url\("([^"]+)"\)/g)].map(match => match[1] ?? "");
  assert.equal(faces.length, 7);
  for (const face of faces) {
    assert.match(face, /^\/fonts\/ibm-plex-[a-z]+-latin-\d00-normal\.woff2$/);
    assert.ok(controlFiles.includes(`hooks/telemetry${face}`), `${face} ships`);
  }
  assert.ok(controlFiles.includes("hooks/telemetry/fonts/LICENSE-ibm-plex-OFL.txt"));
  assert.match(read("THIRD-PARTY-NOTICES.md"), /IBM Plex[\s\S]*SIL Open Font License/);
  assert.doesNotMatch(css + page, /fonts\.googleapis|https?:\/\/[^"')\s]*\.woff2/);
});

test("release Markdown preserves structure and active HTML stays text", async () => {
  const { renderReleaseMarkdown } = await import("../../hooks/telemetry/release-markdown.js");
  class Node {
    readonly children: Array<Node | string> = [];
    href = "";
    readonly tag: string;
    constructor(tag: string) { this.tag = tag; }
    append(...children: Array<Node | string>) { this.children.push(...children); }
    replaceChildren(...children: Node[]) { this.children.splice(0, this.children.length, ...children); }
  }
  const document = { createElement: (tag: string) => new Node(tag) } as unknown as Document;
  const root = new Node("div");
  renderReleaseMarkdown(document, root as unknown as HTMLElement,
    "## Vault\n\n- Preserve **per-tool settings**.\n- Open [release notes](https://example.com/notes).\n\n```sh\nagentkit --status\n```\n\n<script>plain text</script>\n\n[Unsafe](javascript:alert(1))");
  const rendered = JSON.stringify(root);
  for (const tag of ["h3", "ul", "li", "strong", "pre", "code", "a"]) assert.match(rendered, new RegExp(`"tag":"${tag}"`));
  assert.match(rendered, /<script>plain text<\/script>/);
  assert.doesNotMatch(rendered, /"tag":"script"|"href":"javascript:/);
});

test("release Markdown renders inline code, emphasis and numbered lists", async () => {
  const { renderReleaseMarkdown } = await import("../../hooks/telemetry/release-markdown.js");
  class Node {
    readonly children: Array<Node | string> = [];
    readonly tag: string;
    constructor(tag: string) { this.tag = tag; }
    get localName() { return this.tag; }
    append(...children: Array<Node | string>) { this.children.push(...children); }
    replaceChildren(...children: Node[]) { this.children.splice(0, this.children.length, ...children); }
  }
  const document = { createElement: (tag: string) => new Node(tag) } as unknown as Document;
  const root = new Node("div");
  renderReleaseMarkdown(document, root as unknown as HTMLElement, "1. Run `agentkit` now\n2) Be *careful*");
  const [list] = root.children as Node[];
  assert.equal(list?.tag, "ol");
  const [first, second] = list!.children as Node[];
  assert.deepEqual(first!.children.map((child) => typeof child === "string" ? child : `${child.tag}:${child.children}`), ["Run ", "code:agentkit", " now"]);
  assert.deepEqual(second!.children.map((child) => typeof child === "string" ? child : `${child.tag}:${child.children}`), ["Be ", "em:careful", ""]);
});

// A small DOM: enough tree, attributes and selector matching for control-sheet.js.
class FakeElement {
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  parent: FakeElement | null = null;
  hidden = false;
  focused = 0;
  readonly classes = new Set<string>();
  readonly classList = { toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); } };
  readonly tag: string;
  id: string;
  constructor(tag: string, id = "", classes: string[] = [], data: Record<string, string> = {}) {
    this.tag = tag;
    this.id = id;
    for (const name of classes) this.classes.add(name);
    Object.assign(this.dataset, data);
  }
  connected = true;
  get isConnected() { return this.connected; }
  add(...children: FakeElement[]) { for (const child of children) { child.parent = this; this.children.push(child); } return this; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  focus() { this.focused++; }
  simple(part: string): boolean {
    if (part.startsWith("#")) return this.id === part.slice(1);
    if (part.startsWith(".")) return this.classes.has(part.slice(1));
    const attribute = /^\[data-([a-z-]+)\]$/.exec(part);
    if (attribute) return (attribute[1] ?? "").replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()) in this.dataset;
    if (part === "[aria-selected]") return this.attributes.has("aria-selected");
    if (part === "[aria-current=true]") return this.attributes.get("aria-current") === "true";
    return this.tag === part;
  }
  matches(selector: string): boolean {
    return selector.split(",").map(part => part.trim()).some(part => {
      const [parent, child] = part.split(">").map(item => item.trim());
      if (child) return this.simple(child) && Boolean(this.parent?.simple(parent ?? ""));
      return this.simple(part);
    });
  }
  closest(selector: string): FakeElement | null {
    for (let node: FakeElement | null = this as FakeElement; node; node = node.parent) if (node.matches(selector)) return node;
    return null;
  }
  *walk(): Generator<FakeElement> { for (const child of this.children) { yield child; yield* child.walk(); } }
}

function controlPage() {
  const root = new FakeElement("body");
  const app = new FakeElement("div", "app");
  const scrim = new FakeElement("div", "scrim");
  const row = new FakeElement("button", "", ["tr"], { sheetOpener: "" });
  const other = new FakeElement("button", "", ["tr"], { sheetOpener: "" });
  const content = new FakeElement("p", "content");
  const sheet = new FakeElement("aside", "sheet");
  const pane = new FakeElement("div", "inventory-tools");
  const close = new FakeElement("button", "", [], { sheetClose: "" });
  const custom = new FakeElement("button", "range-custom", [], { pop: "range-picker" });
  const pop = new FakeElement("div", "range-picker", ["pop"]);
  const inPop = new FakeElement("input", "range-from");
  pop.add(inPop);
  pane.add(close);
  sheet.add(pane, new FakeElement("div", "session-detail"));
  app.add(row, other, content, custom, pop, sheet);
  root.add(app, scrim);
  sheet.hidden = scrim.hidden = pop.hidden = pane.hidden = true;
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const document = {
    activeElement: row as FakeElement | null,
    getElementById: (id: string) => [...root.walk()].find(node => node.id === id) ?? null,
    querySelectorAll: (selector: string) => [...root.walk()].filter(node => node.matches(selector)),
    querySelector: (selector: string) => [...root.walk()].find(node => node.matches(selector)) ?? null,
    addEventListener: (name: string, listener: (event: unknown) => void) => listeners.set(name, [...listeners.get(name) ?? [], listener]),
  };
  const fire = (name: string, event: object) => { for (const listener of listeners.get(name) ?? []) listener(event); };
  return { document, sheet, scrim, app, row, other, content, close, custom, pop, inPop, pane,
    click: (target: FakeElement) => fire("click", { target }), key: (key: string) => fire("keydown", { key }) };
}

test("the detail panel closes on Esc, its close button and any click outside it, and a row click keeps it", async () => {
  Object.assign(globalThis, { Element: FakeElement });
  const sheet = await import("../../hooks/telemetry/control-sheet.js");
  const view = controlPage();
  sheet.installSheet(view.document as unknown as Document);
  let closed = 0;
  const open = () => { sheet.openSheet("inventory-tools", () => { closed++; }); };

  open();
  assert.equal(view.sheet.hidden, false);
  assert.equal(view.pane.hidden, false);
  assert.ok(view.app.classes.has("sheet-open"));
  view.click(view.pane);
  assert.equal(view.sheet.hidden, false, "a click inside the panel keeps it open");
  view.click(view.other);
  assert.equal(view.sheet.hidden, false, "another row switches the panel instead of closing it");
  view.click(view.content);
  assert.equal(view.sheet.hidden, true, "a click outside closes it");
  assert.equal(view.scrim.hidden, true);
  assert.equal(closed, 1);

  open();
  view.key("Escape");
  assert.equal(view.sheet.hidden, true, "Esc closes it");
  assert.equal(view.row.focused, 1, "focus returns to the row that opened it");

  open();
  view.click(view.close);
  assert.equal(view.sheet.hidden, true, "the close button closes it");
  assert.equal(closed, 3);

  // A page change closes the panel without asking the page to navigate again.
  open();
  sheet.closeSheet({ notify: false });
  assert.equal(view.sheet.hidden, true);
  assert.equal(closed, 3);
});

test("closing the panel returns focus to the current tool row when the opener was redrawn", async () => {
  Object.assign(globalThis, { Element: FakeElement });
  const sheet = await import("../../hooks/telemetry/control-sheet.js");
  const view = controlPage();
  sheet.installSheet(view.document as unknown as Document);
  sheet.openSheet("inventory-tools");
  // The list was rebuilt while the panel was open: the first opener is gone, the second row is current.
  view.row.connected = false;
  view.other.setAttribute("aria-current", "true");
  sheet.closeSheet({ notify: false });
  assert.equal(view.other.focused, 1);
  assert.equal(view.row.focused, 0);
  assert.equal(view.other.getAttribute("aria-current"), null, "the row stops being current");
  // Closing with a page change leaves focus alone.
  sheet.openSheet("inventory-tools");
  view.other.setAttribute("aria-current", "true");
  view.row.connected = false;
  sheet.closeSheet({ notify: false, restoreFocus: false });
  assert.equal(view.other.focused, 1);
});

test("the Custom dates popover opens under its button and closes on Esc or an outside click", async () => {
  Object.assign(globalThis, { Element: FakeElement });
  const sheet = await import("../../hooks/telemetry/control-sheet.js");
  const view = controlPage();
  sheet.installSheet(view.document as unknown as Document);
  view.click(view.custom);
  assert.equal(view.pop.hidden, false);
  assert.equal(view.custom.getAttribute("aria-expanded"), "true");
  view.click(view.inPop);
  assert.equal(view.pop.hidden, false, "typing a date keeps it open");
  view.click(view.content);
  assert.equal(view.pop.hidden, true);
  assert.equal(view.custom.getAttribute("aria-expanded"), "false");
  view.click(view.custom);
  view.key("Escape");
  assert.equal(view.pop.hidden, true);
});

test("Refresh sits in the Analytics header, not in the filter row", () => {
  const head = page.slice(page.indexOf('<h1 class="t-page" tabindex="-1">Analytics</h1>'), page.indexOf('<nav class="tabs" aria-label="Analytics pages">'));
  assert.match(head, /id="refresh"/);
  const filters = page.slice(page.indexOf('<form class="filters"'), page.indexOf("</form>", page.indexOf('<form class="filters"')));
  assert.doesNotMatch(filters, /id="refresh"/);
});

test("the bucket still filling is drawn as a dashed tail without fill or end dot", () => {
  const insights = read("hooks/telemetry/skill-insights.js");
  assert.match(insights, /const partial = latest !== undefined && latest\.at \+ data\.seriesIntervalMs > Date\.now\(\);/);
  assert.match(insights, /tail\.setAttribute\("class", "ln-s partial"\)/);
  assert.match(insights, /values\.at\(open \? -2 : -1\)/);
  assert.match(insights, /· so far/);
  assert.match(css, /\.ln-s\.partial\{stroke-dasharray:/);
});


// A small element for control-updates.js: text, visibility, children and the nested status icon.
class UpdateNode {
  textContent = "";
  hidden = false;
  className = "";
  title = "";
  value = "";
  disabled = false;
  children: UpdateNode[] = [];
  readonly attributes = new Map<string, string>();
  get childNodes() { return this.children; }
  get firstElementChild(): UpdateNode { return this.children[0] ?? this.add(new UpdateNode()); }
  get lastElementChild(): UpdateNode { return this.children.at(-1) ?? this.add(new UpdateNode()); }
  add(child: UpdateNode) { this.children.push(child); return child; }
  append(...nodes: UpdateNode[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: UpdateNode[]) { this.children = [...nodes]; }
  hasChildNodes() { return this.children.length > 0; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  addEventListener() {}
  get text(): string { return [this.textContent, ...this.children.map(child => child.text)].join(" ").trim(); }
}

async function updatesTab(release: Record<string, unknown>) {
  const nodes = new Map<string, UpdateNode>();
  const state = new UpdateNode();
  state.add(new UpdateNode()).add(new UpdateNode());
  state.add(new UpdateNode());
  nodes.set("control-update-state", state);
  Object.assign(globalThis, { document: {
    getElementById: (id: string) => nodes.get(id) ?? nodes.set(id, new UpdateNode()).get(id),
    createElement: () => new UpdateNode(),
  } });
  // Loaded by URL so the type checker does not pull the untyped browser module into the build.
  const { startReleaseControls } = await import(new URL("../../hooks/telemetry/control-updates.js", import.meta.url).href) as {
    startReleaseControls(options: { request: () => Promise<unknown>; showReview: () => void }): { refresh(): Promise<void>; setInventory(value: unknown): void } };
  const controls = startReleaseControls({ request: async () => release, showReview: () => {} });
  controls.setInventory({ tools: [{ id: "pi", enrolled: true, version: { value: "0.29.0", status: "current" } }] });
  await controls.refresh();
  return { scope: nodes.get("control-update-scope")!, tools: nodes.get("control-update-tools")! };
}

const finishedResults = [{ id: "pi", name: "Pi", state: "current", version: null, observed: null }];

test("a finished update hides Tools included instead of repeating its saved results", async () => {
  const { scope, tools } = await updatesTab({ installed: "0.29.0", latest: "0.29.0", checkedAt: 1, policy: "check", releases: [],
    job: { id: "j1", status: "done", version: "0.29.0", results: finishedResults } });
  assert.equal(scope.hidden, true);
  assert.doesNotMatch(tools.text, /Installed version unknown/);
});

test("a failed update shows Tools included with each tool's result", async () => {
  const { scope, tools } = await updatesTab({ installed: "0.29.0", latest: "0.29.0", checkedAt: 1, policy: "check", releases: [],
    job: { id: "j2", status: "failed", version: "0.29.0", results: finishedResults } });
  assert.equal(scope.hidden, false);
  assert.match(tools.text, /Pi Installed version unknown · Running version unknown/);
});

test("an available update lists the enrolled tools from the live inventory", async () => {
  const { scope, tools } = await updatesTab({ installed: "0.29.0", latest: "0.30.0", checkedAt: 1, policy: "check", releases: [],
    job: { id: "j3", status: "done", version: "0.29.0", results: finishedResults } });
  assert.equal(scope.hidden, false);
  assert.match(tools.text, /Pi 0\.29\.0 → 0\.30\.0/);
});

test("a failed Vault change shows its reason when Control has one", async () => {
  // Loaded by URL so the type checker does not pull the untyped browser module into the build.
  const { failureText } = await import(new URL("../../hooks/telemetry/dashboard-vault.js", import.meta.url).href) as {
    failureText(label: string, job: { outcome?: string; message?: string }): string };
  assert.equal(failureText("Vault change", { outcome: "partial", message: "The selected Vault dream runner is unavailable." }),
    "Vault change failed: The selected Vault dream runner is unavailable.");
  assert.equal(failureText("Vault change", { outcome: "partial" }), "Vault change failed · partial.");
  assert.equal(failureText("Change", { outcome: "interrupted" }), "Change failed · interrupted.");
  assert.equal(failureText("Change", {}), "Change failed.");
});
