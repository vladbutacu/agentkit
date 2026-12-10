import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const page = readFileSync(new URL("../../hooks/telemetry/dashboard.html", import.meta.url), "utf8");

test("Control screens include the existing telemetry dashboard and inline release disclosure", () => {
  for (const screen of ["overview", "analytics", "settings", "setup"]) {
    assert.match(page, new RegExp(`data-control-page="${screen}"`));
  }
  const telemetry = page.slice(page.indexOf('data-control-page="analytics"'), page.indexOf('<dialog id="settings"'));
  const settings = page.slice(page.indexOf('data-control-page="settings"'), page.indexOf('data-control-page="analytics"'));
  assert.doesNotMatch(page, /data-control-page="updates"/);
  assert.match(settings, /id="control-check-releases"/);
  assert.match(settings, /id="release-changes"/);
  assert.match(page, /href="\?view=settings&(?:amp;)?section=updates"/);
  const nav = page.slice(page.indexOf('<nav aria-label="Agentkit Control"'), page.indexOf("</nav>"));
  assert.match(nav, />Integrations<\/a>/);
  assert.doesNotMatch(nav, /\?view=(tools|features|updates)/);
  assert.match(page, /id="control-release-notice" hidden/);
  assert.match(page, /id="codex-hook-notice" role="status" hidden/);
  assert.match(page, /<option value="1">Today<\/option>/);
  for (const id of ["filters", "chart", "skill-routing", "reference-rows", "heat-chart", "sessions", "eval-file"]) {
    assert.match(telemetry, new RegExp(`id="${id}"`));
  }
  assert.match(page, /<details[^>]+id="release-changes"/);
  assert.doesNotMatch(page, /<details[^>]+id="release-changes"[^>]+\bopen\b/);
  assert.match(page, /href="\?view=settings"[^>]*>\s*<svg/);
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
