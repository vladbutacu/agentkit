import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const stageEntry = join(root, "src", "distribution", "stage-plugin.mts");

function stage(destination: string, source = root) {
  return spawnSync(process.execPath, [stageEntry, destination], { cwd: source, encoding: "utf8" });
}

test("the staged release provides portable practices without a host contract", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit practices "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const release = join(temp, "release");
  const staged = stage(release);
  assert.equal(staged.status, 0, staged.stderr);
  assert.ok(!existsSync(join(release, "features/mission-control")));
  for (const leaf of [
    "writing/references/support-triage", "inquiry/references/data-analysis", "engineering/references/incident-response",
    "engineering/references/code-review", "engineering/references/infrastructure-change", "design/references/product-discovery",
    "engineering/references/release-readiness", "frontend/references/search-discovery"
  ]) {
    const content = readFileSync(join(release, "skills", leaf + ".md"), "utf8");
    assert.doesNotMatch(content, /Mission Control|gbrain_|read_skill|read_task|propose_rule|<proposed_plan>|tech_debt_capture/i);
  }
});

test("the staged plugin runs outside the development checkout with only operational files", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit distribution "));
  let dashboardPid: number | undefined;
  t.after(async () => {
    if (dashboardPid) {
      try { process.kill(dashboardPid, "SIGTERM"); } catch (error) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "ESRCH") throw error;
      }
      const deadline = Date.now() + 2_000;
      while (Date.now() < deadline) {
        try { process.kill(dashboardPid, 0); } catch { break; }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    }
    rmSync(temp, { recursive: true, force: true });
  });
  const home = join(temp, "home");
  const destination = join(home, "installed plugin");
  mkdirSync(home);
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: join(home, ".codex"),
    FREEHAND_HOME: join(home, ".freehand"), PI_CODING_AGENT_DIR: join(home, ".pi", "agent"), VIBE_HOME: join(home, ".vibe"),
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
    "hooks/telemetry/dashboard-start.js",
    "hooks/telemetry/skill-insights.js",
    "hooks/telemetry/record.mjs",
    "hooks/telemetry/store.mjs",
    "hooks/opencode/tui.tsx",
    "hooks/runtime/profiles/codex/agentkit-implementer.config.toml",
    "hooks/runtime/check-node.mjs",
    "hooks/runtime/process.mjs",
    "skills/audit/SKILL.md",
    "skills/audit/references/audit.md",
    "skills/repo-ops/references/generators/workflow.md",
    "skills/repo-ops/references/install-agentkit.md",
  ]) {
    assert.ok(files.includes(name), `Missing ${name}`);
  }
  const installerBundle = readFileSync(join(destination, "hooks", "runtime", "install.mjs"), "utf8");
  assert.equal(readFileSync(join(destination, "hooks", "runtime", "install-dependencies.json"), "utf8").replaceAll("\r\n", "\n"), "[]\n");
  assert.doesNotMatch(installerBundle, /(?:from|import\()\s*["']\.\//);
  rmSync(join(destination, "hooks", "runtime", "process.mjs"));
  const installerHelp = spawnSync(process.execPath, [join(destination, "hooks", "runtime", "install.mjs"), "--help"], {
    cwd: destination, encoding: "utf8", env: { ...env, NODE_OPTIONS: "" },
  });
  assert.equal(installerHelp.status, 0, installerHelp.stderr);
  assert.match(installerHelp.stdout, /^Options:/m);
  for (const name of [
    ".git", "AGENTS.md", "commands/evals.md", "evals", "node_modules",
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
  assert.deepEqual(JSON.parse(readFileSync(join(destination, "package.json"), "utf8")), {
    name: "agentkit", private: true,
    pi: { skills: ["./skills"], extensions: ["./hooks/pi/extension.mjs"], prompts: [], themes: [] },
    "pi-subagents": { agents: ["./hooks/runtime/profiles/pi/agents"] },
  });
  for (const agent of ["blind-reviewer", "implementer", "scout", "web-researcher"]) {
    assert.ok(files.includes(`hooks/runtime/profiles/pi/agents/${agent}.md`), agent);
  }
  const makefile = readFileSync(join(destination, "Makefile"), "utf8");
  assert.match(makefile, /^update:/m);
  assert.match(makefile, /^uninstall:/m);
  assert.doesNotMatch(makefile, /^(test|eval-dashboard|eval-skills):/m);
  assert.equal(existsSync(join(destination, "install.sh")), false);
  assert.equal(existsSync(join(destination, "hooks/runtime/release.mjs")), false);

  const status = spawnSync(process.execPath, ["hooks/runtime/install.mjs", "--status", "--tools", "codex", "--delivery", "links",
    "--plugins", "none", "--no-auto-update", "--codex-subagent-model", "inherit", "--codex-subagent-effort", "inherit"], {
    cwd: destination,
    encoding: "utf8",
    env,
  });
  assert.equal(status.status, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).step, "done");

  const marker = join(home, "update-check.json");
  writeFileSync(marker, JSON.stringify({ checked: Date.now() / 1000, message: "release entry must not run here" }));
  const invalidPositionals = spawnSync(process.execPath, ["hooks/runtime/install.mjs", destination, marker], {
    cwd: destination, encoding: "utf8", env,
  });
  assert.notEqual(invalidPositionals.status, 0);
  assert.doesNotMatch(invalidPositionals.stdout, /release entry must not run here/);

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
  const manifest = JSON.parse(readFileSync(join(destination, ".cursor-plugin", "plugin.json"), "utf8"));
  assert.deepEqual(savedEvents.map(({ kind, name }) => [kind, name]), [["session", undefined], ["plugin-version", manifest.version]]);
  assert.notEqual(savedEvents[0]?.session, "private-staged-session");
  const dashboard = spawnSync(process.execPath, ["hooks/telemetry/dashboard.mjs", "--status"], { cwd: destination, encoding: "utf8", env });
  assert.equal(dashboard.status, 0, dashboard.stderr);
  assert.deepEqual(JSON.parse(dashboard.stdout), { collection: "automatic", retentionDays: null });
  {
    const preload = join(temp, "capture-dashboard-child.mjs");
    const browserChild = join(temp, "capture-browser-command.mjs");
    writeFileSync(browserChild, `
      import { writeFileSync } from "node:fs";
      writeFileSync(process.env.AGENTKIT_BROWSER_CAPTURE, JSON.stringify(process.argv.slice(2)), { mode: 0o600 });
    `);
    writeFileSync(preload, `
      import childProcess from "node:child_process";
      import { writeFileSync } from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      Object.defineProperty(process, "platform", { value: process.env.AGENTKIT_TEST_PLATFORM, configurable: true });
      const original = childProcess.spawn;
      childProcess.spawn = function(command, args, options) {
        if (Array.isArray(args) && args.includes("--background")) {
          const child = original.call(this, command, args, options);
          writeFileSync(process.env.AGENTKIT_DASHBOARD_PID, String(child.pid), { mode: 0o600 });
          return child;
        }
        return original.call(this, process.execPath, [process.env.AGENTKIT_BROWSER_CHILD, command, ...args], options);
      };
      syncBuiltinESMExports();
    `);
    for (const [platform, command, args] of [
      ["linux", "xdg-open", []], ["darwin", "open", []], ["win32", "rundll32.exe", ["url.dll,FileProtocolHandler"]],
    ] as const) {
      const capture = join(temp, `browser-${platform}`);
      const launched = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, "hooks/telemetry/dashboard.mjs", "--open"], {
        cwd: destination,
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...env,
          AGENTKIT_BROWSER_CAPTURE: capture,
          AGENTKIT_BROWSER_CHILD: browserChild,
          AGENTKIT_DASHBOARD_PID: join(temp, `dashboard-pid-${platform}`),
          AGENTKIT_TEST_PLATFORM: platform,
          TMPDIR: temp, TEMP: temp, TMP: temp, LOCALAPPDATA: join(temp, "appdata"),
        },
      });
      assert.equal(launched.status, 0, `${platform} staged dashboard launcher should exit successfully: ${launched.stderr}`);
      dashboardPid = Number(readFileSync(join(temp, `dashboard-pid-${platform}`), "utf8"));
      assert.ok(Number.isSafeInteger(dashboardPid) && dashboardPid > 0, `${platform} launcher should start a background server`);
      const [browserCommand, ...browserArgs] = JSON.parse(readFileSync(capture, "utf8")) as string[];
      assert.equal(browserCommand, command);
      const urlText = browserArgs.at(-1) ?? "";
      assert.deepEqual(browserArgs.slice(0, -1), args);
      const handoff = new URL(urlText);
      assert.equal(handoff.protocol, "file:", "the browser should receive a private file path");
      assert.equal(handoff.hash, "", "browser arguments must not contain credentials");
      const html = readFileSync(fileURLToPath(handoff), "utf8");
      const target = /location\.replace\(("(?:[^"\\]|\\.)*")\)/.exec(html)?.[1];
      assert.ok(target, "the private page should redirect to the dashboard");
      const address = new URL(JSON.parse(target));
      assert.equal(address.hostname, "127.0.0.1", "dashboard should bind to loopback");
      assert.match(address.port, /^\d+$/, "dashboard URL should contain an explicit port");
      assert.match(address.hash, /^#[a-f0-9]{64}$/, "dashboard URL should contain a 64-character token fragment");
      const response = await fetch(new URL("/api/settings", address.origin), {
        headers: { Authorization: `Bearer ${address.hash.slice(1)}` },
        signal: AbortSignal.timeout(2_000),
      });
      assert.equal(response.status, 200, "captured dashboard token should authenticate after launcher exit");
      assert.deepEqual(await response.json(), { retentionDays: null });
      const pid = dashboardPid;
      process.kill(pid, "SIGTERM");
      const deadline = Date.now() + 2_000;
      while (Date.now() < deadline) {
        try { process.kill(pid, 0); } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "ESRCH") break;
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      dashboardPid = undefined;
    }
  }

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

test("the package inventory includes every generated runtime artifact", async () => {
  const { generatedRuntimeFiles } = await import(pathToFileURL(join(root, "src/distribution/runtime-inventory.mts")).href);
  const { pluginFiles } = await import(pathToFileURL(join(root, "src/distribution/plugin-files.mts")).href);
  for (const file of generatedRuntimeFiles) {
    assert.ok(pluginFiles.includes(file), `Missing generated runtime ${file}`);
  }
});

test("staging rejects literal relative imports missing from the completed package tree", async (t) => {
  const { validateRelativeRuntimeImports } = await import(pathToFileURL(join(root, "src/distribution/runtime-dependencies.mts")).href);
  const temp = mkdtempSync(join(tmpdir(), "agentkit missing runtime dependency "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const importer = join(temp, "hooks", "telemetry", "dashboard.mjs");
  mkdirSync(join(temp, "hooks", "telemetry"), { recursive: true });
  writeFileSync(importer, 'import "./missing-contract.mjs";\n');

  assert.throws(
    () => validateRelativeRuntimeImports(temp, ["hooks/telemetry/dashboard.mjs"]),
    /hooks\/telemetry\/dashboard\.mjs.*\.\/missing-contract\.mjs/,
  );

  const source = join(temp, "source");
  const initial = stage(source);
  assert.equal(initial.status, 0, initial.stderr);
  const dashboard = join(source, "hooks/telemetry/dashboard.mjs");
  const dashboardSource = readFileSync(dashboard, "utf8");
  writeFileSync(dashboard, 'import "./missing-contract.mjs";\n');
  const destination = join(temp, "rejected package");
  const staged = stage(destination, source);
  assert.equal(staged.status, 1);
  assert.match(staged.stderr, /Missing runtime dependency: hooks\/telemetry\/dashboard\.mjs/);
  assert.ok(!existsSync(destination));

  writeFileSync(dashboard, dashboardSource);
  const tui = join(source, "hooks", "opencode", "tui.tsx");
  writeFileSync(tui, 'import "./missing-tui-runtime.mjs";\n');
  const rejectedTui = stage(join(temp, "rejected TUI package"), source);
  assert.equal(rejectedTui.status, 1);
  assert.match(rejectedTui.stderr, /Missing runtime dependency: hooks\/opencode\/tui\.tsx.*missing-tui-runtime\.mjs/);
});

test("staging rejects directories as runtime import targets", async (t) => {
  const { validateRelativeRuntimeImports } = await import(pathToFileURL(join(root, "src/distribution/runtime-dependencies.mts")).href);
  const temp = mkdtempSync(join(tmpdir(), "agentkit directory runtime dependency "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const importer = join(temp, "hooks", "telemetry", "dashboard.mjs");
  mkdirSync(join(temp, "hooks", "telemetry"), { recursive: true });
  mkdirSync(join(temp, "hooks", "telemetry", "module"));
  writeFileSync(importer, 'import "./module";\n');

  assert.throws(
    () => validateRelativeRuntimeImports(temp, ["hooks/telemetry/dashboard.mjs"]),
    /Missing runtime dependency: hooks\/telemetry\/dashboard\.mjs.*\.\/module/,
  );
});

test("staging validates Claude band source imports and generated TypeScript files", async (t) => {
  const { validateRelativeRuntimeImports } = await import(pathToFileURL(join(root, "src/distribution/runtime-dependencies.mts")).href);
  const temp = mkdtempSync(join(tmpdir(), "agentkit band imports "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const band = join(temp, "hooks", "band");
  mkdirSync(band, { recursive: true });
  writeFileSync(join(band, "register.tsx"), 'import { helper } from "./evidence";\n');
  writeFileSync(join(band, "evidence.ts"), "export const helper = 1;\n");
  writeFileSync(join(band, "evals-enabled.ts"), 'export { helper } from "./missing";\n');

  assert.throws(
    () => validateRelativeRuntimeImports(temp, ["hooks/band/register.tsx", "hooks/band/evals-enabled.ts"]),
    /hooks\/band\/evals-enabled\.ts.*\.\/missing/,
  );
  writeFileSync(join(band, "missing.ts"), "export {};\n");
  assert.doesNotThrow(() => validateRelativeRuntimeImports(temp, ["hooks/band/register.tsx", "hooks/band/evals-enabled.ts"]));
});

test("the staged ticket preflight resolves its validator from the package", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit staged preflight "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const destination = join(temp, "installed plugin");
  const repo = join(temp, "consumer checkout");
  mkdirSync(repo);
  const staged = stage(destination);
  assert.equal(staged.status, 0, staged.stderr);
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  };
  git("init", "-q");
  const feature = join(repo, ".scratch", "fixture");
  const issues = join(feature, "issues");
  mkdirSync(issues, { recursive: true });
  writeFileSync(join(feature, "status.md"), "# Status\n\n**Design approval:** approved\n\n**Ticket approval:** pending\n");
  writeFileSync(join(feature, "design.md"), "# Approved design\n\nBehavior.\n");
  writeFileSync(join(feature, "plan.md"), "# Plan\n\nRun mode: tickets.\n");
  writeFileSync(join(issues, "01-first.md"), "# 01: First behavior\n\n**What to build:** Implement it.\n\n**Blocked by:** None (can start immediately)\n\n**Status:** Draft\n\n- [ ] It works.\n");
  git("add", ".scratch/fixture");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
  const entry = join(destination, "hooks", "runtime", "ticket-execution.mjs");
  const invoke = () => spawnSync(process.execPath, [entry, "preflight", ".scratch/fixture", "--snapshot"], {
    cwd: repo, encoding: "utf8",
  });
  const captured = invoke();
  assert.equal(captured.status, 0, captured.stderr);
  writeFileSync(join(feature, "status.md"), "# Status\n\n**Design approval:** approved\n\n**Ticket approval:** approved\n");
  const valid = spawnSync(process.execPath, [entry, "preflight", ".scratch/fixture"], { cwd: repo, encoding: "utf8" });
  assert.equal(valid.status, 0, valid.stderr);
  writeFileSync(join(issues, "02-bad.md"), "not a ticket\n");
  const malformed = spawnSync(process.execPath, [entry, "preflight", ".scratch/fixture"], { cwd: repo, encoding: "utf8" });
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /ticket graph is invalid/i);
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

test("stage failure retains the copy diagnostic when cleanup also fails", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit stage cleanup "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const preload = join(temp, "fail-stage.mjs");
  const run = (cleanupFails: boolean) => {
    const destination = join(temp, cleanupFails ? "double failure" : "copy failure");
    writeFileSync(preload, `
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const originalCopy = fs.copyFileSync;
const originalRemove = fs.rmSync;
fs.copyFileSync = () => { throw new Error("copy failed https://user:secret@example.invalid/repo?token=hidden"); };
fs.rmSync = (path, options) => {
  if (String(path) === process.env.AGENTKIT_TEST_STAGE_DESTINATION && process.env.AGENTKIT_TEST_STAGE_CLEANUP === "true") {
    throw new Error("cleanup failed password=hidden");
  }
  return originalRemove(path, options);
};
syncBuiltinESMExports();
`);
    return { destination, result: spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, stageEntry, destination], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        AGENTKIT_TEST_STAGE_DESTINATION: destination,
        AGENTKIT_TEST_STAGE_CLEANUP: String(cleanupFails),
      },
    }) };
  };

  const copyFailure = run(false);
  assert.equal(copyFailure.result.status, 1);
  assert.match(copyFailure.result.stderr, /copy failed https:\/\/\[redacted\]@example\.invalid\/repo\?token=\[redacted\]/);
  assert.doesNotMatch(copyFailure.result.stderr, /Operation and cleanup failed/);
  assert.equal(existsSync(copyFailure.destination), false);

  const bothFailures = run(true);
  assert.equal(bothFailures.result.status, 1);
  assert.match(bothFailures.result.stderr, /Operation and cleanup failed at plugin staging/);
  assert.match(bothFailures.result.stderr, /copy failed https:\/\/\[redacted\]@example\.invalid\/repo\?token=\[redacted\]/);
  assert.match(bothFailures.result.stderr, /cleanup failed password=\[redacted\]/);
  assert.equal(existsSync(bothFailures.destination), true);
});

test("the operational package registers the Cursor, Kiro, Kilo, Vibe and Freehand adapters and removes their registrations", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "agentkit host adapters "));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const home = join(temp, "home");
  const destination = join(home, "agentkit package");
  mkdirSync(home);
  const shipped = stage(destination);
  assert.equal(shipped.status, 0, shipped.stderr);
  const config = join(home, "config");
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), FREEHAND_HOME: join(home, ".freehand"), PI_CODING_AGENT_DIR: join(home, ".pi", "agent"), VIBE_HOME: join(home, ".vibe"), XDG_STATE_HOME: join(home, "state"), XDG_DATA_HOME: join(home, "data"),
    XDG_CONFIG_HOME: config, KIRO_HOME: "", KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents") };
  const invoke = (...args: string[]) => spawnSync(process.execPath, ["hooks/runtime/install.mjs", ...args],
    { cwd: destination, env, encoding: "utf8" });
  const registrations = [
    [join(home, ".cursor", "hooks.json"), /engineering-mode\.mjs/],
    [join(home, ".kiro", "hooks", "agentkit-engineering-mode.json"), /kiro-mode\.mjs/],
    [join(config, "kilo", "plugin", "agentkit-engineering-mode.ts"), /hooks\/kilo\/server\.mjs/],
    [join(home, ".kiro", "hooks", "agentkit-analytics.json"), /telemetry[\\/]+record\.mjs.*\bkiro\b/],
    [join(home, ".vibe", "hooks.toml"), /telemetry[\\/]+record\.mjs.*\bvibe\b/],
    [join(home, ".freehand", "config.json"), /telemetry[\\/]+record\.mjs.*\bfreehand\W+--agentkit-managed/],
  ] as const;
  const cursor = registrations[0][0];
  mkdirSync(join(home, ".cursor"));
  writeFileSync(cursor, '{"version":1,"hooks":{}}\n');
  const installed = invoke("--tools", "cursor,kiro-ide,kiro-cli,kilo,vibe,freehand", "--plugins", "none", "--delivery", "links");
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
  const home = join(temp, "home");
  const destination = join(home, "agentkit release");
  mkdirSync(home);
  const shipped = stage(destination);
  assert.equal(shipped.status, 0, shipped.stderr);
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, ".codex"),
    CLAUDE_CONFIG_DIR: join(home, ".claude"), FREEHAND_HOME: join(home, ".freehand"), PI_CODING_AGENT_DIR: join(home, ".pi", "agent"), VIBE_HOME: join(home, ".vibe"), XDG_STATE_HOME: join(home, "state"), XDG_DATA_HOME: join(home, "data"),
    XDG_CONFIG_HOME: join(home, "config"), KIRO_HOME: "", KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents") };
  const denyLinks = `data:text/javascript,${encodeURIComponent(`
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    fs.symlinkSync = () => { throw Object.assign(new Error("Fixture disallows symlinks"), { code: "EPERM" }); };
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
  const env = { ...process.env, FREEHAND_HOME: join(outer, ".freehand"), PI_CODING_AGENT_DIR: join(outer, ".pi", "agent"), VIBE_HOME: join(outer, ".vibe"), XDG_STATE_HOME: join(outer, "state") };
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

test("OpenAI package exposes setup, hooks and actionable skill metadata", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "openai-package-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const out = join(temp, "plugin");
  assert.equal(stage(out).status, 0);
  const read = (file: string) => readFileSync(join(out, file), "utf8");
  const manifest = JSON.parse(read("plugin.json"));
  const extension = manifest.extensions["com.openai"];
  assert.equal(manifest.version, JSON.parse(read(".codex-plugin/plugin.json")).version);
  assert.match(read(extension.onboardingSkill), /install-agentkit/);
  assert.ok(JSON.parse(read(extension.hooks)).hooks.SessionStart);
  assert.ok(extension.interface.defaultPrompt.length);
  assert.equal(extension.interface.websiteURL, JSON.parse(read(".codex-plugin/plugin.json")).homepage);
  for (const name of readdirSync(join(out, "skills"))) {
    assert.ok(read("skills/" + name + "/agents/openai.yaml").includes("$" + name + " "));
  }
});

test("the built plugin owns all generated runtime files and the checkout owns none", async () => {
  const { generatedRuntimeFiles } = await import("../../src/distribution/runtime-inventory.mts");
  for (const file of generatedRuntimeFiles) {
    assert.ok(!existsSync(join(root, file)), file);
    assert.ok(statSync(join(root, "dist", file)).isFile(), file);
  }
  assert.equal(readFileSync(join(root, "dist", ".agentkit-package"), "utf8"), "agentkit\n");
});
