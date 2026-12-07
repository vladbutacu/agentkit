import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { update } from "../../src/installer/updates/update.mts";

test("the reviewed Git update pins the exact published stable release after a newer release arrives", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-reviewed-git-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin");
  const repo = join(root, "agentkit");
  const state = join(root, "state");
  mkdirSync(origin);
  const git = (cwd: string, ...args: string[]) => String(execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })).trim();
  const put = (relative: string, content: string) => {
    const target = join(origin, relative);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  git(origin, "init", "-b", "main");
  git(origin, "config", "user.name", "Agentkit fixture");
  git(origin, "config", "user.email", "fixture@example.invalid");
  git(origin, "config", "commit.gpgsign", "false");
  put(".node-version", process.versions.node + "\n");
  put("hooks/runtime/install-dependencies.json", "[]\n");
  put("hooks/runtime/install.mjs", 'console.log("Options: --refresh-native --run-auto-update");\n');
  for (const version of ["0.26.0", "0.27.0", "0.28.0"]) {
    put(".codex-plugin/plugin.json", JSON.stringify({ name: "agentkit", version }) + "\n");
    git(origin, "add", ".");
    git(origin, "commit", "-m", `Release ${version}`);
    git(origin, "tag", `v${version}`);
  }
  git(root, "clone", origin, repo);
  git(repo, "checkout", "--detach", "v0.26.0");
  const stages: string[] = [];
  const result = await update(repo, {
    automatic: true,
    state,
    loadTools: () => [],
    reviewed: {
      version: "0.27.0",
      beforeApply: async () => { stages.push("stop"); },
      afterRefresh: async () => { stages.push("verify"); },
    },
  });
  assert.equal(result, 0);
  assert.equal(git(repo, "describe", "--tags", "--exact-match"), "v0.27.0");
  assert.equal(JSON.parse(readFileSync(join(repo, ".codex-plugin", "plugin.json"), "utf8")).version, "0.27.0");
  assert.deepEqual(stages, ["stop", "verify"]);
});
