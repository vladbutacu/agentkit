import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { syncHooks } from "../../src/installer/engineering-wiring.mts";
import { commandLine } from "../../src/installer/installer-commands.mts";

test("linked and native Codex hooks identify their purpose", () => {
  const expected = {
    SessionStart: "Agentkit · Load engineering mode",
    UserPromptSubmit: "Agentkit · Handle mode and stats commands",
    SubagentStart: "Agentkit · Load engineering mode for subagent",
  };
  const linked = {} as { hooks: Record<string, { hooks: { statusMessage: string }[] }[]> };
  syncHooks(linked, "codex", true, "/agentkit", "python");
  const native = JSON.parse(readFileSync(new URL("../../hooks/codex-mode.json", import.meta.url), "utf8")) as typeof linked;
  for (const settings of [linked, native]) {
    for (const [event, label] of Object.entries(expected)) {
      assert.equal(settings.hooks[event]?.[0]?.hooks[0]?.statusMessage, label, event);
    }
  }
});

test("Codex registers the stable Node path when it points to the installer runtime", { skip: process.platform === "win32" }, (t) => {
  const bin = mkdtempSync(join(tmpdir(), "agentkit node "));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const stableNode = join(bin, "node");
  symlinkSync(process.execPath, stableNode);
  const previousPath = process.env.PATH;
  process.env.PATH = bin;
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
  });

  const repo = "/Agentkit Repo";
  const settings = { hooks: { SessionStart: [] as { hooks: { command: string }[] }[] } };
  const script = join(repo, "hooks", "engineering", "engineering-mode.mjs");
  syncHooks(settings, "codex", true, repo, "python");
  assert.equal(settings.hooks.SessionStart[0]?.hooks[0]?.command,
    commandLine([stableNode, script, "codex"]));
  rmSync(stableNode);
  syncHooks(settings, "codex", true, repo, "python");
  assert.equal(settings.hooks.SessionStart[0]?.hooks[0]?.command,
    commandLine([process.execPath, script, "codex"]));
});

test("installer removes its old launcher and leaves foreign commands and matchers intact", () => {
  const repository = process.platform === "win32" ? "C:\\Agentkit Repo" : "/Agentkit Repo";
  const launcher = process.platform === "win32" ? "C:\\Agentkit Home\\python.cmd" : "/Agentkit Home/python";
  const argv = [launcher, join(repository, "scripts/engineering_mode.py"), "codex"];
  const command = process.platform === "win32" ? argv.map((part) => `"${part}"`).join(" ")
    : `'${argv[0]}' '${argv[1]}' ${argv[2]}`;
  const legacy = { type: "command", command };
  const annotatedLegacy = { ...legacy, timeout: 10 };
  const nodeArgv = ["node", join(repository, "hooks", "engineering", "engineering-mode.mjs"), "codex"];
  const formerNode = { type: "command", command: process.platform === "win32"
    ? nodeArgv.map((part) => `"${part}"`).join(" ") : `node '${nodeArgv[1]}' codex` };
  const foreign = { type: "command", command: "echo foreign" };
  const settings = { hooks: { SessionStart: [{ matcher: "startup", hooks: [annotatedLegacy, foreign] }, { matcher: "next", hooks: [formerNode] }] } };

  syncHooks(settings, "codex", true, repository, launcher);
  const [group, owned] = settings.hooks.SessionStart;
  assert.deepEqual(group, { matcher: "startup", hooks: [foreign] });
  assert.match(owned?.hooks[0]?.command ?? "", /engineering-mode\.mjs/);
  syncHooks(settings, "codex", false, repository, launcher);
  assert.deepEqual(settings, { hooks: { SessionStart: [{ matcher: "startup", hooks: [foreign] }] } });
});
