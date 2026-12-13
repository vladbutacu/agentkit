import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";

const homeVariables = ["HOME", "USERPROFILE", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR",
  "VIBE_HOME", "FREEHAND_HOME", "PI_CODING_AGENT_DIR", "KIRO_HOME"] as const;

/** Points every home-relative setting at a temporary folder for the rest of the test. */
export function fakeHome(t: TestContext, home = mkdtempSync(join(realpathSync(tmpdir()), "agentkit fake home "))): string {
  const saved = homeVariables.map((name) => [name, process.env[name]] as const);
  for (const name of homeVariables) delete process.env[name];
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(home, { recursive: true, force: true });
  });
  return home;
}

export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

/** A permanent installation with a receipt: returns the release folder and the state folder. */
export function managedInstall(t: TestContext, version = "0.26.0") {
  const home = fakeHome(t);
  const repo = join(home, "release");
  const state = join(home, "state");
  writeJson(join(repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version });
  mkdirSync(join(repo, "hooks", "runtime"), { recursive: true });
  writeFileSync(join(repo, "hooks", "runtime", "install.mjs"), "process.exit(0);\n");
  writeJson(join(state, "installation.json"), { repo });
  return { home, repo, state };
}
