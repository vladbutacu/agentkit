import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const stageEntry = join(root, ".typescript-build", "src", "distribution", "stage-plugin.mjs");

function stage(destination: string, source = root) {
  return spawnSync(process.execPath, [stageEntry, destination], { cwd: source, encoding: "utf8" });
}

test("the staged plugin runs outside the development checkout with only operational files", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit distribution "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const destination = join(temp, "installed plugin");
  const home = join(temp, "home");
  mkdirSync(home);
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: join(home, ".codex"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    XDG_STATE_HOME: join(home, ".local", "state"),
    KIRO_HOME: "",
  };

  const staged = stage(destination);
  assert.equal(staged.status, 0, staged.stderr);
  const files = readdirSync(destination, { encoding: "utf8", recursive: true }).map((file) => file.split(sep).join("/"));
  for (const name of [
    ".agents/plugins/marketplace.json",
    ".agentkit-package",
    ".claude-plugin/marketplace.json",
    ".claude-plugin/plugin.json",
    ".codex-plugin/plugin.json",
    ".cursor-plugin/plugin.json",
    "features/obsidian/vault/references/vault-setup/vault/90 System/Templates/Note.md",
    "hooks/engineering/kiro-mode.mjs",
    "hooks/hooks.json",
    "hooks/kilo/server.mjs",
    "hooks/cursor/extension/extension.cjs",
    "hooks/cursor/extension/package.json",
    "hooks/telemetry/dashboard.mjs",
    "hooks/telemetry/dashboard.html",
    "hooks/telemetry/dashboard.css",
    "hooks/telemetry/dashboard-client.js",
    "hooks/telemetry/record.mjs",
    "hooks/telemetry/store.mjs",
    "hooks/opencode/tui.tsx",
    "hooks/runtime/profiles/codex/agentkit-implementer.config.toml",
    "hooks/runtime/check-node.mjs",
    "skills/audit/SKILL.md",
    "skills/audit/references/audit.md",
    "skills/repo-ops/references/generators/workflow.md",
    "skills/repo-ops/references/install-agentkit.md",
  ]) {
    assert.ok(files.includes(name), `Missing ${name}`);
  }
  for (const name of [
    ".git", "AGENTS.md", "commands/evals.md", "evals", "node_modules", "package.json",
    "package-lock.json", "scripts/test_install.py", "skills/design/scripts/to-tickets/validate-tickets.mts",
    "skills/design/scripts/to-tickets/validate_tickets.py", "src", "tests", "tsconfig.json",
  ]) {
    assert.ok(!files.includes(name), `Shipped ${name}`);
  }
  assert.ok(!files.includes("skills/engineering/references/audit.md"));
  assert.ok(!files.some((file) => file.endsWith(".py") || file.endsWith(".mts") || /(?:^|\/)(?:__pycache__|test_[^/]+)|\.test\./.test(file)));
  const band = await import(pathToFileURL(join(destination, "hooks/band/evals-enabled.ts")).href);
  assert.equal(band.showEvals, false);
  assert.deepEqual(JSON.parse(readFileSync(join(destination, ".agents/plugins/marketplace.json"), "utf8")).plugins[0].source,
    { source: "local", path: "./" });
  const makefile = readFileSync(join(destination, "Makefile"), "utf8");
  assert.match(makefile, /^update:/m);
  assert.match(makefile, /^uninstall:/m);
  assert.doesNotMatch(makefile, /^(test|eval-dashboard|eval-skills):/m);
  if (process.platform !== "win32") {
    assert.equal(statSync(join(destination, "install.sh")).mode & 0o111, 0o111);
  }

  const status = spawnSync(process.execPath, ["hooks/runtime/install.mjs", "--status", "--tools", "codex", "--delivery", "links",
    "--plugins", "none", "--no-auto-update", "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit"], {
    cwd: destination,
    encoding: "utf8",
    env,
  });
  assert.equal(status.status, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).step, "done");

  const customRole = join(home, ".codex", "agents", "custom.toml");
  mkdirSync(join(home, ".codex", "agents"), { recursive: true });
  writeFileSync(customRole, 'name = "custom"\ndescription = "Keep me"\n');
  const configured = spawnSync(process.execPath, ["hooks/runtime/install.mjs", "--tools", "codex", "--plugins", "none",
    "--delivery", "native", "--instructions", "keep", "--codex-subagent-model", "gpt-6-luna",
    "--codex-subagent-effort", "high"], { cwd: destination, encoding: "utf8", env });
  assert.equal(configured.status, 0, configured.stdout + configured.stderr);
  for (const role of ["blind-reviewer", "scout"]) {
    const text = readFileSync(join(home, ".codex", "agents", `${role}.toml`), "utf8");
    assert.match(text, /^model = "gpt-6-luna"$/m);
    assert.match(text, /^model_reasoning_effort = "high"$/m);
  }
  assert.equal(readFileSync(customRole, "utf8"), 'name = "custom"\ndescription = "Keep me"\n');
  const refresh = spawnSync(process.execPath, ["hooks/runtime/install.mjs", "--tools", "codex", "--plugins", "none",
    "--delivery", "native", "--instructions", "keep", "--refresh-native"], { cwd: destination, encoding: "utf8", env });
  assert.equal(refresh.status, 0, refresh.stdout + refresh.stderr);
  assert.match(readFileSync(join(home, ".codex", "agents", "scout.toml"), "utf8"), /^model_reasoning_effort = "high"$/m);

  const cursor = spawnSync(process.execPath, ["hooks/engineering/engineering-mode.mjs", "cursor"], {
    cwd: destination,
    encoding: "utf8",
    env,
    input: JSON.stringify({ hook_event_name: "sessionStart", session_id: "staged-prose" }),
  });
  assert.equal(cursor.status, 0, cursor.stderr);
  assert.match(JSON.parse(cursor.stdout).additional_context, /Before drafting or revising text.*references\/prose\.md/);

  const telemetry = spawnSync(process.execPath, ["hooks/telemetry/record.mjs", "cursor"], {
    cwd: destination,
    encoding: "utf8",
    env,
    input: JSON.stringify({ hook_event_name: "sessionStart", conversation_id: "private-staged-session" }),
  });
  assert.equal(telemetry.status, 0, telemetry.stderr);
  const { readEvents } = await import(pathToFileURL(join(destination, "hooks", "telemetry", "store.mjs")).href) as
    typeof import("../../hooks/telemetry/store.mts");
  const savedEvents = readEvents({ host: "cursor" }, join(env.XDG_STATE_HOME, "agentkit", "telemetry"));
  assert.equal(savedEvents.length, 1);
  assert.equal(savedEvents[0]?.kind, "session");
  assert.notEqual(savedEvents[0]?.session, "private-staged-session");
  const dashboard = spawnSync(process.execPath, ["hooks/telemetry/dashboard.mjs", "--status"], { cwd: destination, encoding: "utf8", env });
  assert.equal(dashboard.status, 0, dashboard.stderr);
  assert.deepEqual(JSON.parse(dashboard.stdout), { collection: "automatic", retentionDays: null });

  const tickets = join(temp, "tickets");
  mkdirSync(tickets);
  writeFileSync(join(tickets, "01-example.md"), "# 01: Example\n\n**Status:** pending\n\n**Blocked by:** None (can start immediately)\n\n- [ ] A check\n");
  const helper = spawnSync(process.execPath, ["skills/design/scripts/to-tickets/validate-tickets.mjs", tickets], {
    cwd: destination,
    encoding: "utf8",
    env,
  });
  assert.equal(helper.status, 0, helper.stdout + helper.stderr);
  assert.match(helper.stdout, /1 ticket\(s\) OK/);

  const runtime = spawnSync(process.execPath, ["hooks/runtime/check-node.mjs"], { cwd: destination, encoding: "utf8" });
  assert.equal(runtime.status, 0, runtime.stderr);
  assert.deepEqual(JSON.parse(runtime.stdout), { node: process.versions.node });
});

test("the stage preserves an existing destination and fails on an incomplete source", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit stage failure "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const occupied = join(temp, "existing");
  mkdirSync(occupied);
  writeFileSync(join(occupied, "keep"), "user content");
  const repeated = stage(occupied);
  assert.equal(repeated.status, 1, repeated.stderr);
  assert.match(repeated.stderr, /already exists/);
  assert.deepEqual(readdirSync(occupied), ["keep"]);
  assert.equal(readFileSync(join(occupied, "keep"), "utf8"), "user content");

  const empty = join(temp, "incomplete source");
  mkdirSync(empty);
  const destination = join(temp, "missing required files");
  const incomplete = stage(destination, empty);
  assert.equal(incomplete.status, 1, incomplete.stderr);
  assert.match(incomplete.stderr, /missing.*LICENSE/i);
  assert.ok(!existsSync(destination));

  const staged = stage(destination);
  assert.equal(staged.status, 0, staged.stderr);
  const skill = join(destination, "skills", "design", "SKILL.md");
  renameSync(skill, join(temp, "saved skill"));
  const next = join(temp, "incomplete plugin");
  const missingSkill = stage(next, destination);
  assert.equal(missingSkill.status, 1, missingSkill.stderr);
  assert.match(missingSkill.stderr, /skills\/design\/SKILL\.md/);
  assert.ok(!existsSync(next));
});

test("the operational package registers the Cursor, Kiro, and Kilo adapters and removes their registrations", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit host adapters "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = join(temp, "home");
  const destination = join(temp, "agentkit package");
  mkdirSync(home);
  const shipped = stage(destination);
  assert.equal(shipped.status, 0, shipped.stderr);
  const config = join(home, "config");
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), XDG_STATE_HOME: join(home, "state"), XDG_DATA_HOME: join(home, "data"),
    XDG_CONFIG_HOME: config, KIRO_HOME: "", KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents") };
  const invoke = (...args: string[]) => spawnSync(process.execPath, ["hooks/runtime/install.mjs", ...args],
    { cwd: destination, env, encoding: "utf8" });
  const registrations = [
    [join(home, ".cursor", "hooks.json"), /engineering-mode\.mjs/],
    [join(home, ".kiro", "hooks", "agentkit-engineering-mode.json"), /kiro-mode\.mjs/],
    [join(config, "kilo", "plugin", "agentkit-engineering-mode.ts"), /hooks\/kilo\/server\.mjs/],
  ] as const;
  const cursor = registrations[0][0];
  mkdirSync(join(home, ".cursor"));
  writeFileSync(cursor, '{"version":1,"hooks":{}}\n');
  const installed = invoke("--tools", "cursor,kiro-ide,kiro-cli,kilo", "--plugins", "none", "--delivery", "links");
  assert.equal(installed.status, 0, installed.stdout + installed.stderr);
  for (const [path, runtime] of registrations) assert.match(readFileSync(path, "utf8"), runtime);

  const removed = invoke("--uninstall");
  assert.equal(removed.status, 0, removed.stdout + removed.stderr);
  assert.deepEqual(JSON.parse(readFileSync(cursor, "utf8")), { version: 1, hooks: {} });
  for (const [path] of registrations.slice(1)) assert.ok(!existsSync(path), `Kept ${path}`);

  const foreignKiro = registrations[1][0];
  writeFileSync(foreignKiro, "{unmanaged\n");
  const again = invoke("--uninstall");
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(readFileSync(foreignKiro, "utf8"), "{unmanaged\n");
});

test("the archive installs and refreshes a real Cursor plugin directory", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit archive copy "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const destination = join(temp, "agentkit release");
  const home = join(temp, "home");
  mkdirSync(home);
  const shipped = stage(destination);
  assert.equal(shipped.status, 0, shipped.stderr);
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), XDG_STATE_HOME: join(home, "state"), XDG_DATA_HOME: join(home, "data"),
    XDG_CONFIG_HOME: join(home, "config"), KIRO_HOME: "", KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents") };
  const denyLinks = `data:text/javascript,${encodeURIComponent(`
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    fs.symlinkSync = () => { throw new Error("Fixture disallows symlinks"); };
    syncBuiltinESMExports();
  `)}`;
  const install = (...args: string[]) => spawnSync(process.execPath, ["hooks/runtime/install.mjs", ...args],
    { cwd: destination, env, encoding: "utf8" });
  const flags = ["--tools", "cursor", "--plugins", "none", "--delivery", "native"];
  const plugin = join(home, ".cursor", "plugins", "local", "agentkit");
  const skill = join("skills", "design", "SKILL.md");
  const statusExtension = join(home, ".cursor", "extensions", "vladbutacu.agentkit-dashboard-1.0.0");
  const result = install(...flags);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(lstatSync(plugin).isSymbolicLink(), false);
  assert.equal(readFileSync(join(plugin, skill), "utf8"), readFileSync(join(destination, skill), "utf8"));
  assert.ok(!existsSync(join(plugin, "tests")));
  assert.ok(!existsSync(join(plugin, "src")));
  assert.equal(readFileSync(join(statusExtension, "extension.cjs"), "utf8"),
    readFileSync(join(destination, "hooks/cursor/extension/extension.cjs"), "utf8"));

  writeFileSync(join(destination, skill), "Updated design skill\n");
  const update = install(...flags);
  assert.equal(update.status, 0, update.stdout + update.stderr);
  assert.equal(readFileSync(join(plugin, skill), "utf8"), "Updated design skill\n");
  const removed = install("--uninstall");
  assert.equal(removed.status, 0, removed.stdout + removed.stderr);
  assert.ok(!existsSync(plugin));
  assert.ok(!existsSync(statusExtension));

  const fallback = spawnSync(process.execPath, ["--import", denyLinks, "hooks/runtime/install.mjs",
    "--tools", "cursor", "--plugins", "none", "--delivery", "links"], { cwd: destination, env, encoding: "utf8" });
  assert.equal(fallback.status, 0, fallback.stdout + fallback.stderr);
  assert.match(fallback.stdout, /links are unavailable/);
  assert.equal(lstatSync(join(home, ".cursor", "skills", "design")).isSymbolicLink(), false);
  assert.ok(!lstatSync(statusExtension).isSymbolicLink());
  assert.equal(readFileSync(join(statusExtension, ".agentkit-source"), "utf8").trim(),
    realpathSync(join(destination, "hooks", "cursor", "extension")));
});

test("the stage ignores unlisted files and refuses symlinked required files", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit stage input "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const source = join(temp, "source");
  const result = stage(source);
  assert.equal(result.status, 0, result.stderr);
  const skill = join(source, "skills", "design");
  writeFileSync(join(skill, "work-in-progress.md"), "Development notes");

  const destination = join(temp, "filtered");
  const filtered = stage(destination, source);
  assert.equal(filtered.status, 0, filtered.stderr);
  assert.ok(!existsSync(join(destination, "skills", "design", "work-in-progress.md")));

  const outside = join(temp, "untrusted design");
  renameSync(skill, outside);
  symlinkSync(outside, skill, process.platform === "win32" ? "junction" : "dir");
  const rejected = join(temp, "rejected");
  const linked = stage(rejected, source);
  assert.equal(linked.status, 1, linked.stderr);
  assert.match(linked.stderr, /Expected a regular plugin file without symlinks: skills\/design\/SKILL\.md/);
  assert.ok(!existsSync(rejected));
});

test("an extracted package uses release archives without updating an enclosing Git checkout", (t) => {
  const outer = mkdtempSync(join(tmpdir(), "agentkit enclosing checkout "));
  t.after(() => rmSync(outer, { recursive: true, force: true }));
  const git = spawnSync("git", ["init", "-q", outer], { encoding: "utf8" });
  assert.equal(git.status, 0, git.stderr);
  const destination = join(outer, "extracted release");
  const staged = stage(destination);
  assert.equal(staged.status, 0, staged.stderr);

  const { version } = JSON.parse(readFileSync(join(destination, ".codex-plugin", "plugin.json"), "utf8"));
  const release = {
    tag_name: `v${version}`, draft: false, prerelease: false, immutable: true,
    assets: [{ name: "agentkit.tar.gz", state: "uploaded", size: 1, digest: "sha256:" + "0".repeat(64) }],
  };
  const metadata = join(outer, "release.json");
  writeFileSync(metadata, JSON.stringify(release));
  const preload = new URL("../installer/archive-release-preload.mjs", import.meta.url).href;
  const entry = join(destination, "hooks", "runtime", "install.mjs");
  const env = { ...process.env, XDG_STATE_HOME: join(outer, "state") };
  const update = spawnSync(process.execPath, ["--import", preload, entry, "--update"], {
    cwd: outer,
    env: { ...env, AGENTKIT_TEST_RELEASE_METADATA: metadata },
    encoding: "utf8",
  });
  assert.equal(update.status, 0, update.stderr);
  assert.match(update.stdout, /Checked the archive release/);
  assert.doesNotMatch(update.stdout, /git fetch/);
  const inside = spawnSync(process.execPath, [entry, "--update"], { cwd: destination, env, encoding: "utf8" });
  assert.notEqual(inside.status, 0);
  assert.match(inside.stderr, /from outside the installation directory/);

  const otherDirectory = spawnSync("make", ["-f", join(destination, "Makefile"), "update"], {
    cwd: outer,
    encoding: "utf8",
  });
  assert.notEqual(otherDirectory.status, 0);
  assert.match(otherDirectory.stderr, /Run make in the Agentkit package directory/);
  assert.doesNotMatch(otherDirectory.stdout, /git fetch/);
});
