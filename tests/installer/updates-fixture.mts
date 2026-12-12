import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { TestContext } from "node:test";

const variables = ["HOME", "USERPROFILE", "PATH", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR",
  "VIBE_HOME", "FREEHAND_HOME", "PI_CODING_AGENT_DIR", "KIRO_HOME", "KIRO_AGENT_CONFIG_DIR", "LOCALAPPDATA"];

/**
 * Points the process at a throwaway home and puts logging fake service managers first on PATH, so code that asks the
 * operating system for the home folder or runs launchctl, systemctl or schtasks cannot reach the real ones.
 * The service managers are shell scripts, so callers that need them skip Windows.
 */
export function sandboxHome(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit updates sandbox ")));
  const home = join(root, "home");
  const bin = join(root, "bin");
  const log = join(root, "service-calls.log");
  mkdirSync(home);
  mkdirSync(bin);
  const saved = Object.fromEntries(variables.map((name) => [name, process.env[name]]));
  for (const name of variables) delete process.env[name];
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.PATH = [bin, saved.PATH ?? ""].join(delimiter);
  if (process.platform !== "win32") {
    for (const name of ["launchctl", "systemctl", "schtasks"]) {
      writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\nexit 0\n`);
      chmodSync(join(bin, name), 0o755);
    }
  }
  t.after(() => {
    for (const name of variables) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
    rmSync(root, { recursive: true, force: true });
  });
  return {
    root, home, bin,
    serviceCalls: () => { try { return readFileSync(log, "utf8").trim().split("\n").filter(Boolean); } catch { return []; } },
  };
}

/** A folder holding an installed Agentkit manifest plus a separate state folder. */
export function controlContext(t: TestContext, version = "0.26.0") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit updates control ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const context = { repo: join(root, "agentkit"), state: join(root, "state") };
  mkdirSync(join(context.repo, ".codex-plugin"), { recursive: true });
  mkdirSync(context.state, { recursive: true });
  const install = (value: string) => writeFileSync(join(context.repo, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: value }));
  install(version);
  return { root, context, install };
}
