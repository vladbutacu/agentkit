import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { syncHooks } from "../../src/installer/engineering-wiring.mts";

test("installer removes its old launcher and leaves foreign commands and matchers intact", () => {
  const repository = process.platform === "win32" ? "C:\\Agentkit Repo" : "/Agentkit Repo";
  const launcher = process.platform === "win32" ? "C:\\Agentkit Home\\python.cmd" : "/Agentkit Home/python";
  const argv = [launcher, join(repository, "scripts/engineering_mode.py"), "codex"];
  const command = process.platform === "win32" ? argv.map((part) => `"${part}"`).join(" ")
    : `'${argv[0]}' '${argv[1]}' ${argv[2]}`;
  const legacy = { type: "command", command };
  const nodeArgv = ["node", join(repository, "hooks", "engineering", "engineering-mode.mjs"), "codex"];
  const formerNode = { type: "command", command: process.platform === "win32"
    ? nodeArgv.map((part) => `"${part}"`).join(" ") : `node '${nodeArgv[1]}' codex` };
  const foreign = { type: "command", command: "echo foreign" };
  const settings = { hooks: { SessionStart: [{ matcher: "startup", hooks: [legacy, foreign] }, { matcher: "next", hooks: [formerNode] }] } };

  syncHooks(settings, "codex", true, repository, launcher);
  const [group, owned] = settings.hooks.SessionStart;
  assert.deepEqual(group, { matcher: "startup", hooks: [foreign] });
  assert.match(owned?.hooks[0]?.command ?? "", /engineering-mode\.mjs/);
  assert.ok(owned?.hooks[0]?.command.includes(process.execPath));
  syncHooks(settings, "codex", false, repository, launcher);
  assert.deepEqual(settings, { hooks: { SessionStart: [{ matcher: "startup", hooks: [foreign] }] } });
});
