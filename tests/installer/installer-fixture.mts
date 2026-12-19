import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { isolatedGitEnvironment } from "../git-fixture.mts";

export function put(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
}

export function putJson(file: string, value: unknown): void {
  put(file, JSON.stringify(value, null, 2) + "\n");
}

export function skill(path: string, name: string): void {
  put(join(path, "SKILL.md"), `---\nname: ${name}\ndescription: Synthetic ${name} skill\n---\n`);
}

export function snapshot(folder: string): [string, string][] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" }).sort().flatMap((name): [string, string][] => {
    const path = join(folder, name);
    const info = lstatSync(path);
    if (info.isSymbolicLink()) return [[name, readlinkSync(path)]];
    return info.isFile() ? [[name, createHash("sha256").update(readFileSync(path)).digest("hex")]] : [];
  });
}

export function assertSuccess(result: { status: number | null; stdout: string; stderr: string; error?: Error }): void {
  assert.equal(result.status, 0, result.error?.message || result.stderr + result.stdout);
}

export function installerFixture(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit installer parity "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "home");
  const repo = join(home, "repository");
  const claude = join(home, ".claude");
  const codex = join(home, ".codex");
  const config = join(home, "config");
  const data = join(home, "data", "agentkit");
  const state = join(home, "state", "agentkit");
  const runtime = join(repo, "hooks", "runtime");
  const entry = join(runtime, "install.mjs");
  const manifest = join(runtime, "plugins", "manifest.json");
  mkdirSync(home);
  mkdirSync(runtime, { recursive: true });
  copyFileSync(new URL("../../dist/hooks/runtime/install.mjs", import.meta.url), entry);
  copyFileSync(new URL("../../dist/hooks/runtime/process.mjs", import.meta.url), join(runtime, "process.mjs"));
  copyFileSync(new URL("../../dist/hooks/runtime/install-dependencies.json", import.meta.url), join(runtime, "install-dependencies.json"));
  copyFileSync(new URL("../../hooks/claude-mode.json", import.meta.url), join(repo, "hooks", "claude-mode.json"));
  copyFileSync(new URL("../../hooks/codex-mode.json", import.meta.url), join(repo, "hooks", "codex-mode.json"));
  copyFileSync(new URL("../../.node-version", import.meta.url), join(repo, ".node-version"));
  putJson(manifest, {});
  put(join(repo, "instructions", "global.md"), "Shared instructions\n");
  skill(join(repo, "skills", "example"), "example");
  const env: NodeJS.ProcessEnv = isolatedGitEnvironment(join(home, "git", "config"), {
    ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: codex, CLAUDE_CONFIG_DIR: claude,
    XDG_CONFIG_HOME: config, XDG_STATE_HOME: dirname(state), XDG_DATA_HOME: dirname(data),
    FREEHAND_HOME: join(home, ".freehand"), PI_CODING_AGENT_DIR: join(home, ".pi", "agent"), VIBE_HOME: join(home, ".vibe"), KIRO_AGENT_CONFIG_DIR: join(home, ".kiro", "agents"),
    GIT_ALLOW_PROTOCOL: "file", GIT_TERMINAL_PROMPT: "0",
  });
  delete env.KIRO_HOME;
  const git = (folder: string, ...args: string[]) => {
    const result = spawnSync("git", ["-C", folder, ...args], { env, encoding: "utf8" });
    assertSuccess(result);
    return result.stdout.trim();
  };
  const init = (folder: string) => {
    mkdirSync(folder, { recursive: true });
    git(folder, "init", "--quiet", "--initial-branch=main");
    git(folder, "config", "user.name", "Agentkit test");
    git(folder, "config", "user.email", "agentkit@example.test");
    git(folder, "config", "commit.gpgsign", "false");
  };
  const commit = (folder: string, message: string) => {
    git(folder, "add", ".");
    git(folder, "commit", "--quiet", "-m", message);
    return git(folder, "rev-parse", "HEAD");
  };
  const mirror = (folder: string, remote: string) => git(folder, "config", "--global", "--add", `url.${pathToFileURL(folder).href}.insteadOf`, remote);
  const invoke = (...args: string[]) => spawnSync(process.execPath, [entry, ...args], { env, encoding: "utf8" });
  return { root, home, repo, codex, claude, config, data, state, manifest, env, git, init, commit, mirror, invoke };
}
