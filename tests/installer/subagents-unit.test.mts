import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "smol-toml";
import {
  kiroAgentFile, kiroAgentRoot, parseAgent, removeToolAgents, renderAgent, syncAgents,
} from "../../src/installer/subagents.mts";
import type { Tool } from "../../src/installer/paths.mts";
import { captureLog, put, withEnv, world } from "./host-unit-fixture.mts";

const windows = process.platform === "win32";
const reviewer = { name: "reviewer", description: "Review code", tools: ["Read", "Grep"], readonly: false, body: "Inspect.\n" };
const writer = { name: "builder", description: "Build things", tools: ["Read", "Edit", "Bash"], readonly: false, body: "Build.\n" };
const scout = { name: "scout", description: "Look around", tools: ["Read", "Glob", "WebSearch"], readonly: true, body: "Scout.\n" };
const web = { name: "web-researcher", description: "Search the web", tools: ["WebSearch", "WebFetch", "Custom"], readonly: false, body: "Search.\n" };
const bare = { name: "plain", description: "No tools", tools: [], readonly: false, body: "Plain.\n" };

function agentFile(w: ReturnType<typeof world>, name: string, extra = ""): void {
  put(join(w.repo, "agents", `${name}.md`), `---\nname: ${name}\ndescription: ${name} agent\n${extra}---\nDo ${name}.\n`);
}

test("agent files parse their fields and reject broken front matter", (t) => {
  const w = world(t);
  put(join(w.root, "good.md"), "---\nname: good-one\ndescription: Does good\ntools: Read, Grep ,\nreadonly: true\n---\n\n  Body text  \n");
  assert.deepEqual(parseAgent(join(w.root, "good.md")), {
    name: "good-one", description: "Does good", tools: ["Read", "Grep"], readonly: true, body: "Body text\n",
  });
  put(join(w.root, "plain.md"), "---\nname: plain\ndescription: Plain\n---\nBody\n");
  assert.deepEqual(parseAgent(join(w.root, "plain.md")).tools, []);
  put(join(w.root, "nofront.md"), "No front matter\n");
  assert.throws(() => parseAgent(join(w.root, "nofront.md")), /Invalid agent frontmatter/);
  put(join(w.root, "badname.md"), "---\nname: Bad_Name\ndescription: x\n---\nBody\n");
  assert.throws(() => parseAgent(join(w.root, "badname.md")), /Invalid agent name or description/);
  put(join(w.root, "nodesc.md"), "---\nname: ok\n---\nBody\n");
  assert.throws(() => parseAgent(join(w.root, "nodesc.md")), /Invalid agent name or description/);
});

test("each host gets the agent in its own format", () => {
  const marker = "agentkit: generated from agents/reviewer.md; install replaces this file";
  const vibe = parse(renderAgent("vibe", reviewer));
  assert.deepEqual(vibe.enabled_tools, ["read_file", "grep", "skill"]);
  assert.equal(vibe.agent_type, "subagent");
  assert.equal(parse(renderAgent("vibe", writer)).enabled_tools, undefined);
  assert.ok(renderAgent("vibe", reviewer).startsWith(`# ${marker}\n`));

  const pi = renderAgent("pi", writer);
  assert.match(pi, /tools: read, edit, bash\n/);
  assert.match(pi, /acceptanceRole: writer/);
  assert.doesNotMatch(pi, /async: true/);
  assert.match(renderAgent("pi", reviewer), /tools: read, grep\nsystemPromptMode: replace[\s\S]*acceptanceRole: read-only/);
  assert.match(renderAgent("pi", web), /tools: web_search, fetch_content, custom[\s\S]*async: true/);
  assert.doesNotMatch(renderAgent("pi", bare), /tools:/);
  assert.match(renderAgent("pi", { ...bare, readonly: true }), /acceptanceRole: read-only/);
  assert.match(pi, new RegExp(`<!-- agentkit: generated from agents/builder\\.md; install replaces this file -->\\n\\nBuild\\.\\n$`));

  const codex = parse(renderAgent("codex", reviewer, { model: "gpt-x", reasoningEffort: "high" }));
  assert.equal(codex.model, "gpt-x");
  assert.equal(codex.model_reasoning_effort, "high");
  assert.deepEqual({ ...(codex.features as object) }, { shell_tool: false });
  assert.equal(parse(renderAgent("codex", writer)).features, undefined);
  assert.equal(parse(renderAgent("codex", writer)).model, undefined);
  assert.equal(parse(renderAgent("codex", scout)).features, undefined);
  assert.deepEqual({ ...(parse(renderAgent("codex", web)).features as object) }, { shell_tool: false, apps: false, plugins: false, memories: false });

  assert.match(renderAgent("claude", reviewer), /^---\nname: reviewer\ndescription: "Review code"\ntools: Read, Grep\n---\n/);
  assert.doesNotMatch(renderAgent("claude", bare), /tools:/);
  assert.match(renderAgent("cursor", reviewer), /readonly: true\n---/);
  assert.doesNotMatch(renderAgent("cursor", writer), /readonly/);
  assert.match(renderAgent("kiro-cli", web), /tools: \["web","custom"\]/);
  assert.match(renderAgent("kiro-ide", reviewer), /tools: \["read","grep"\]/);
  assert.doesNotMatch(renderAgent("kiro-cli", bare), /tools:/);
  for (const tool of ["opencode", "kilo"] as const) {
    assert.match(renderAgent(tool, scout), /mode: subagent\npermission:\n {2}"\*": deny\n {2}read: allow\n {2}glob: allow\n {2}websearch: allow/);
    assert.match(renderAgent(tool, reviewer), /permission:\n {2}edit: deny\n {2}bash: deny/);
    assert.doesNotMatch(renderAgent(tool, writer), /permission/);
  }
});

test("the Kiro agent location follows KIRO_AGENT_CONFIG_DIR", (t) => {
  const w = world(t);
  withEnv(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  assert.equal(kiroAgentRoot(w.paths), w.tools["kiro-cli"]);
  assert.equal(kiroAgentFile(w.paths), join(w.tools["kiro-cli"], "agents", "agentkit.json"));
  withEnv(t, "KIRO_AGENT_CONFIG_DIR", join(w.root, "agents"));
  assert.equal(kiroAgentRoot(w.paths), join(w.root, "agents"));
  assert.equal(kiroAgentFile(w.paths), join(w.root, "agents", "agentkit.json"));
});

test("installing writes every selected host's agents, is stable and uninstall removes only ours", (t) => {
  const w = world(t);
  const log = captureLog(t);
  withEnv(t, "KIRO_AGENT_CONFIG_DIR", undefined);
  agentFile(w, "reviewer", "tools: Read, Grep\n");
  agentFile(w, "scout", "tools: Read, Glob\nreadonly: true\n");
  agentFile(w, "web-researcher", "tools: WebSearch, WebFetch\n");
  put(join(w.repo, "agents", "notes.txt"), "ignored");
  const selected = new Set<Tool>(["claude", "codex", "cursor", "kiro-cli", "kiro-ide", "opencode", "kilo", "vibe", "pi", "crew"]);
  const modes = { claude: "links", pi: "links" } as const;
  syncAgents(w.writer, w.paths, selected, modes, false, { model: "gpt-x", reasoningEffort: "high" });
  const files = (folder: string) => readdirSync(folder).sort();
  assert.deepEqual(files(join(w.tools.claude, "agents")), ["reviewer.md", "scout.md", "web-researcher.md"]);
  assert.deepEqual(files(join(w.tools.codex, "agents")), ["reviewer.toml", "scout.toml", "web-researcher.toml"]);
  assert.deepEqual(files(join(w.tools.vibe, "agents")), ["reviewer.toml"]);
  assert.deepEqual(files(join(w.config, "opencode", "agents")), ["reviewer.md", "scout.md", "web-researcher.md"]);
  assert.deepEqual(files(join(w.tools["kiro-cli"], "agents")), ["reviewer.md", "scout.md", "web-researcher.md"]);
  assert.match(readFileSync(join(w.tools.codex, "agents", "reviewer.toml"), "utf8"), /model = "gpt-x"/);
  const before = readFileSync(join(w.tools.pi, "agents", "reviewer.md"), "utf8");
  log.length = 0;
  syncAgents(w.writer, w.paths, selected, modes, false, { model: "gpt-x", reasoningEffort: "high" });
  assert.equal(log.filter((line) => line.startsWith("Update")).length, 0);
  assert.equal(readFileSync(join(w.tools.pi, "agents", "reviewer.md"), "utf8"), before);

  put(join(w.tools.claude, "agents", "mine.md"), "My agent\n");
  put(join(w.tools.codex, "agents", "mine.toml"), "name = 'mine'\n");
  put(join(w.tools.vibe, "agents", "mine.toml"), "# mine\n");
  syncAgents(w.writer, w.paths, new Set<Tool>(), {}, true);
  assert.deepEqual(files(join(w.tools.claude, "agents")), ["mine.md"]);
  assert.deepEqual(files(join(w.tools.codex, "agents")), ["mine.toml"]);
  assert.deepEqual(files(join(w.tools.vibe, "agents")), ["mine.toml"]);
  assert.deepEqual(files(join(w.tools.pi, "agents")), []);
});

test("a plugin-delivered host keeps no copies and drops the ones it had", (t) => {
  const w = world(t);
  captureLog(t);
  agentFile(w, "reviewer");
  syncAgents(w.writer, w.paths, new Set<Tool>(["claude", "cursor", "pi", "codex"]), { claude: "links", cursor: "links", pi: "links" });
  assert.equal(existsSync(join(w.tools.claude, "agents", "reviewer.md")), true);
  syncAgents(w.writer, w.paths, new Set<Tool>(["claude", "cursor", "pi", "codex"]), { claude: "plugin", cursor: "plugin", pi: "plugin" });
  for (const host of ["claude", "cursor", "pi"] as const) assert.equal(existsSync(join(w.tools[host], "agents", "reviewer.md")), false);
  assert.equal(existsSync(join(w.tools.codex, "agents", "reviewer.toml")), true);
});

test("an agent file the user wrote is never replaced or removed", (t) => {
  const w = world(t);
  const log = captureLog(t);
  agentFile(w, "reviewer");
  const mine = join(w.tools.claude, "agents", "reviewer.md");
  put(mine, "My reviewer\n");
  syncAgents(w.writer, w.paths, new Set<Tool>(["claude"]), {});
  assert.equal(readFileSync(mine, "utf8"), "My reviewer\n");
  assert.ok(log.some((line) => line.includes("is an agent you wrote")));
  const vibeMine = join(w.tools.vibe, "agents", "other.toml");
  put(vibeMine, "# agentkit: generated from agents/another.md; install replaces this file\n");
  syncAgents(w.writer, w.paths, new Set<Tool>(["vibe"]), {});
  assert.equal(existsSync(vibeMine), true);
  syncAgents(w.writer, w.paths, new Set<Tool>(), {}, true);
  assert.equal(readFileSync(mine, "utf8"), "My reviewer\n");
  assert.equal(existsSync(vibeMine), true);
});

test("a symlink in an agents folder is never treated as ours", { skip: windows }, (t) => {
  const w = world(t);
  captureLog(t);
  const generated = "# agentkit: generated from agents/linked.md; install replaces this file\n";
  put(join(w.root, "real.md"), generated);
  put(join(w.root, "real.toml"), generated);
  mkdirSync(join(w.tools.claude, "agents"), { recursive: true });
  mkdirSync(join(w.tools.vibe, "agents"), { recursive: true });
  symlinkSync(join(w.root, "real.md"), join(w.tools.claude, "agents", "linked.md"));
  symlinkSync(join(w.root, "real.toml"), join(w.tools.vibe, "agents", "linked.toml"));
  syncAgents(w.writer, w.paths, new Set<Tool>(["claude", "vibe"]), {});
  removeToolAgents(w.writer, w.paths, "claude");
  removeToolAgents(w.writer, w.paths, "vibe");
  assert.equal(readdirSync(join(w.tools.claude, "agents")).length, 1);
  assert.equal(readdirSync(join(w.tools.vibe, "agents")).length, 1);
});

test("syncing with no agents folder only removes what was ours", (t) => {
  const w = world(t);
  captureLog(t);
  const old = join(w.tools.codex, "agents", "old.toml");
  put(old, "# agentkit: generated from agents/old.md; install replaces this file\n");
  syncAgents(w.writer, w.paths, new Set<Tool>(["codex", "kiro-cli"]), {});
  assert.equal(existsSync(old), false);
});

test("removing one host's agents leaves the others and the user's files", (t) => {
  const w = world(t);
  captureLog(t);
  agentFile(w, "reviewer");
  syncAgents(w.writer, w.paths, new Set<Tool>(["claude", "codex", "vibe", "kiro-cli", "crew"]), {});
  put(join(w.tools.claude, "agents", "mine.md"), "mine");
  removeToolAgents(w.writer, w.paths, "claude");
  assert.deepEqual(readdirSync(join(w.tools.claude, "agents")), ["mine.md"]);
  removeToolAgents(w.writer, w.paths, "codex");
  assert.equal(existsSync(join(w.tools.codex, "agents", "reviewer.toml")), false);
  removeToolAgents(w.writer, w.paths, "vibe");
  assert.equal(existsSync(join(w.tools.vibe, "agents", "reviewer.toml")), false);
  removeToolAgents(w.writer, w.paths, "crew");
  removeToolAgents(w.writer, w.paths, "kiro-cli");
  removeToolAgents(w.writer, w.paths, "kiro-ide");
  removeToolAgents(w.writer, w.paths, "pi");
  assert.equal(readdirSync(join(w.tools["kiro-cli"], "agents")).length, 1);
});

test("an agents folder that is a symlink out of the host is refused", { skip: windows }, (t) => {
  const w = world(t);
  captureLog(t);
  agentFile(w, "reviewer");
  mkdirSync(w.tools.claude, { recursive: true });
  mkdirSync(join(w.root, "outside"));
  put(join(w.root, "outside", "orphan.md"), "agentkit: generated from agents/orphan.md");
  symlinkSync(join(w.root, "outside"), join(w.tools.claude, "agents"));
  assert.throws(() => removeToolAgents(w.writer, w.paths, "claude"), /Native configuration parent escapes|symlink/);
  assert.throws(() => syncAgents(w.writer, w.paths, new Set<Tool>(["claude"]), {}), /Native configuration parent escapes|symlink/);
  assert.equal(existsSync(join(w.root, "outside", "orphan.md")), true);
});

test("a host root used as the agents folder is validated against itself", (t) => {
  const w = world(t);
  captureLog(t);
  const folder = join(w.root, "agents-root");
  withEnv(t, "KIRO_AGENT_CONFIG_DIR", folder);
  agentFile(w, "reviewer");
  syncAgents(w.writer, w.paths, new Set<Tool>(["kiro-cli"]), {});
  assert.equal(existsSync(join(folder, "reviewer.md")), true);
  put(join(folder, "agentkit.json"), "{}");
  syncAgents(w.writer, w.paths, new Set<Tool>(["kiro-cli"]), {}, true);
  assert.equal(existsSync(join(folder, "reviewer.md")), false);
  assert.equal(existsSync(join(folder, "agentkit.json")), true);
});
