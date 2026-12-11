import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parseAgent, renderAgent, syncAgents } from "../../src/installer/subagents.mts";
import { InstallerFiles } from "../../src/installer/files.mts";
import { installPaths } from "../../src/installer/paths.mts";

const fs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");

test("agent sync rejects a host agents directory symlink before scanning outside the host root", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit subagents "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const home = join(root, "home");
  const host = join(home, ".codex");
  const external = join(root, "external");
  mkdirSync(join(repo, "agents"), { recursive: true });
  mkdirSync(host, { recursive: true });
  mkdirSync(external);
  writeFileSync(join(repo, "agents", "reviewer.md"), "---\nname: reviewer\ndescription: Review code\n---\nInspect changes.\n");
  const outsideAgent = join(external, "orphan.toml");
  writeFileSync(outsideAgent, "# agentkit: generated from agents/orphan.md; install replaces this file\n");
  symlinkSync(external, join(host, "agents"), process.platform === "win32" ? "junction" : "dir");
  const paths = installPaths(repo);
  paths.home = home;
  paths.config = join(home, "config");
  paths.tools.codex = host;
  const writer = new InstallerFiles(home, repo, join(home, "state"), join(home, "data"));
  const originalReaddir = fs.readdirSync;
  const callReaddir = originalReaddir as unknown as (...args: unknown[]) => unknown;
  let scannedOutside = false;
  fs.readdirSync = function (...args: unknown[]) {
    if (String(args[0]) === join(host, "agents")) {
      scannedOutside = true;
      throw new Error("read outside host root");
    }
    return Reflect.apply(callReaddir, fs, args);
  } as unknown as typeof fs.readdirSync;
  syncBuiltinESMExports();
  t.after(() => {
    fs.readdirSync = originalReaddir;
    syncBuiltinESMExports();
  });

  assert.throws(() => syncAgents(writer, paths, new Set(["codex"]), {}),
    /outside its configured root|escapes its configured root|Refusing to rewrite symlinked native configuration/);
  assert.equal(scannedOutside, false);
  assert.equal(existsSync(outsideAgent), true);
});

test("the scout is restricted to local discovery tools on hosts with enforceable allowlists", () => {
  const agent = parseAgent(fileURLToPath(new URL("../../agents/scout.md", import.meta.url)));
  assert.deepEqual(agent.tools, ["Read", "Glob", "Grep"]);
  assert.match(renderAgent("claude", agent), /tools: Read, Glob, Grep/);
  assert.match(renderAgent("kiro-cli", agent), /tools: \["read","glob","grep"\]/);
  assert.doesNotMatch(renderAgent("claude", agent), /WebSearch|WebFetch/);
  assert.doesNotMatch(renderAgent("kiro-cli", agent), /web_search|web_fetch/);
  assert.match(renderAgent("cursor", agent), /readonly: true/);
  assert.doesNotMatch(renderAgent("codex", agent), /shell_tool\s*=\s*false/);
  assert.match(renderAgent("opencode", agent), /permission:\n  "\*": deny\n  read: allow\n  glob: allow\n  grep: allow/);
  assert.match(renderAgent("kilo", agent), /"\*": deny/);
  assert.match(renderAgent("kilo", agent), /  read: allow\n  glob: allow\n  grep: allow/);
  const reviewer = parseAgent(fileURLToPath(new URL("../../agents/blind-reviewer.md", import.meta.url)));
  for (const host of ["opencode", "kilo"] as const) {
    assert.match(renderAgent(host, reviewer), /mode: subagent\npermission:\n  edit: deny\n  bash: deny/);
    assert.doesNotMatch(renderAgent(host, reviewer), /permissions:\n|"\*": deny/);
  }
});

test("the web researcher has web tools without local repository tools", () => {
  const agent = parseAgent(fileURLToPath(new URL("../../agents/web-researcher.md", import.meta.url)));
  assert.deepEqual(agent.tools, ["WebSearch", "WebFetch"]);
  assert.match(renderAgent("claude", agent), /tools: WebSearch, WebFetch/);
  assert.match(renderAgent("kiro-cli", agent), /tools: \["web"\]/);
  assert.match(renderAgent("cursor", agent), /readonly: true/);
  assert.match(renderAgent("opencode", agent), /permission:\n  "\*": deny\n  websearch: allow\n  webfetch: allow/);
  assert.match(renderAgent("kilo", agent), /"\*": deny\n  websearch: allow\n  webfetch: allow/);
  assert.match(renderAgent("codex", agent), /shell_tool = false/);
  assert.doesNotMatch(renderAgent("codex", agent), /sandbox_mode\s*=\s*"danger-full-access"/);
  for (const host of ["claude", "cursor", "kiro-cli", "opencode", "kilo", "codex"] as const) {
    assert.doesNotMatch(renderAgent(host, agent), /\b(Read|Glob|Grep)\b/);
  }
  const scout = parseAgent(fileURLToPath(new URL("../../agents/scout.md", import.meta.url)));
  assert.doesNotMatch(renderAgent("codex", scout), /shell_tool\s*=\s*false/);
});

test("Pi agents use pi-subagents tool names and keep read-only agents read-only", () => {
  const load = (name: string) => parseAgent(fileURLToPath(new URL(`../../agents/${name}.md`, import.meta.url)));
  const scout = renderAgent("pi", load("scout"));
  assert.match(scout, /^---\nname: scout\n/);
  assert.match(scout, /\ntools: read, find, ls, grep\nsystemPromptMode: replace\ninheritProjectContext: true\ninheritSkills: false\nacceptanceRole: read-only\n---\n/);
  assert.match(renderAgent("pi", load("blind-reviewer")), /\ntools: read, find, ls, grep\n[\s\S]*acceptanceRole: read-only\n/);
  const implementer = renderAgent("pi", load("implementer"));
  assert.match(implementer, /\ntools: read, find, ls, grep, edit, write, bash\n[\s\S]*acceptanceRole: writer\n/);
  const researcher = renderAgent("pi", load("web-researcher"));
  assert.match(researcher, /\ntools: web_search, fetch_content\n[\s\S]*acceptanceRole: read-only\nasync: true\n---\n/);
  for (const text of [scout, researcher]) assert.doesNotMatch(text, /\b(edit|write|bash|Read|Glob|Grep)\b,|tools: .*\b(edit|write|bash)\b/);
  assert.doesNotMatch(scout, /async:/);
});

test("the shipped Pi package agents match the Pi renderer", () => {
  const sources = fileURLToPath(new URL("../../agents/", import.meta.url));
  const shipped = fileURLToPath(new URL("../../hooks/runtime/profiles/pi/agents/", import.meta.url));
  const names = readdirSync(sources).filter((name) => name.endsWith(".md")).sort();
  assert.deepEqual(readdirSync(shipped).sort(), names);
  for (const name of names) {
    // Windows checkouts may convert the committed copies to CRLF.
    assert.equal(readFileSync(join(shipped, name), "utf8").replaceAll("\r\n", "\n"), renderAgent("pi", parseAgent(join(sources, name))),
      `Regenerate hooks/runtime/profiles/pi/agents/${name} from agents/${name}`);
  }
});
