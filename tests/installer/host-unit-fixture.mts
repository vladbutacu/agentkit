import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { TestContext } from "node:test";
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

/** Replaces PATH for the test with a folder of fake CLIs; restores it afterwards. */
export function fakePath(t: TestContext, root: string, scripts: Record<string, string>): string {
  const bin = mkdtempSync(join(root, "bin-"));
  mkdirSync(bin, { recursive: true });
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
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

const startingPath = process.env.PATH;
