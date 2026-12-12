import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { delimiter, dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { isolatedGitEnvironment } from "../git-fixture.mts";
import { executable } from "../../hooks/runtime/process.mts";
import { InstallerFiles } from "../../src/installer/files.mts";
import type { InstallPaths } from "../../src/installer/paths.mts";

/** A fake home with every tool profile under one temporary folder, so no test reaches a real profile. */
export function world(t: TestContext, dryRun = false) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit unit "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "home");
  const repo = join(home, "repository");
  const config = join(home, "config");
  const state = join(home, "state", "agentkit");
  const data = join(home, "data", "agentkit");
  mkdirSync(repo, { recursive: true });
  const tools = {
    codex: join(home, ".codex"), claude: join(home, ".claude"), "kiro-ide": join(home, ".kiro"), "kiro-cli": join(home, ".kiro"),
    crew: join(home, ".kiro", "crew"), cursor: join(home, ".cursor"), kilo: join(home, ".kilo"), opencode: join(config, "opencode"),
    vibe: join(home, ".vibe"), freehand: join(home, ".freehand"), pi: join(home, ".pi", "agent"),
  };
  const paths: InstallPaths = { repo, home, config, state, data, tools };
  const writer = new InstallerFiles(home, repo, state, data, dryRun);
  return { root, home, repo, config, state, data, tools, paths, writer };
}

export function put(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** Replaces PATH for the test with a folder of fake CLIs (and git); restores it afterwards. */
export function fakePath(t: TestContext, root: string, scripts: Record<string, string>, withGit = false): string {
  const bin = mkdtempSync(join(root, "bin-"));
  mkdirSync(bin, { recursive: true });
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  if (withGit) {
    const git = executable("git");
    if (!git) throw new Error("Git is required");
    symlinkSync(git, join(bin, "git"));
  }
  process.env.PATH = bin;
  t.after(() => { process.env.PATH = startingPath; });
  return bin;
}

export function withEnv(t: TestContext, name: string, value: string | undefined): void {
  const before = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  t.after(() => {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  });
}

/** Captures console.log lines for the test. */
export function captureLog(t: TestContext): string[] {
  const lines: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => { lines.push(args.join(" ")); };
  t.after(() => { console.log = original; });
  return lines;
}

export const pathWith = (...folders: string[]): string => folders.join(delimiter);

const realGit = executable("git");
const startingPath = process.env.PATH;

/** Points Git at an empty global config and refuses every protocol except local files. */
export function isolateGit(t: TestContext, root: string): void {
  const env = isolatedGitEnvironment(join(root, "gitconfig", "config"), {});
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE"]) withEnv(t, name, undefined);
  for (const [name, value] of Object.entries(env)) withEnv(t, name, value);
  withEnv(t, "GIT_ALLOW_PROTOCOL", "file");
}

export function git(folder: string, ...args: string[]): string {
  const result = spawnSync(realGit ?? "git", ["-C", folder, ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

/** A committed Git checkout whose origin is a made-up https URL that resolves to the checkout itself. */
export function gitCheckout(folder: string, origin: string, tag?: string): void {
  mkdirSync(folder, { recursive: true });
  git(folder, "init", "--quiet", "--initial-branch=main");
  git(folder, "config", "user.name", "Agentkit test");
  git(folder, "config", "user.email", "agentkit@example.test");
  writeFileSync(join(folder, "README.md"), "fixture\n");
  git(folder, "add", ".");
  git(folder, "commit", "--quiet", "-m", "fixture");
  git(folder, "remote", "add", "origin", origin);
  git(folder, "config", "--global", "--add", `url.${pathToFileURL(folder).href}.insteadOf`, origin);
  git(folder, "fetch", "--quiet", "origin");
  if (tag) git(folder, "tag", tag);
}
