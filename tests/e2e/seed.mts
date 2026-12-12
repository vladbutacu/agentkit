// Builds a fake home and state folder for one end-to-end run and starts the
// real Control dashboard on 127.0.0.1 against it. Nothing here imports
// Playwright, so the refusal rule can be unit tested under `make test`.
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { startDashboard } from "../../hooks/telemetry/dashboard.mts";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import { hosts, skillNames, type Host, type TelemetryEvent } from "../../hooks/telemetry/contracts.mts";
import { installPaths, tools } from "../../hooks/runtime/tool-paths.mts";

const resolved = (path: string): string => {
  try { return realpathSync(path); } catch { return path; }
};

function within(path: string, root: string): boolean {
  const suffix = relative(resolved(root), resolved(path));
  return suffix === "" || (!isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(`..${sep}`));
}

/** Throws unless every path sits inside `root`, and `root` sits inside the system temp folder. */
export function refuseOutside(root: string, paths: Readonly<Record<string, string>>): void {
  if (!within(root, tmpdir()) || resolved(root) === resolved(tmpdir())) {
    throw new Error(`Refusing to start: the test folder ${root} is not inside the temporary folder.`);
  }
  for (const [name, path] of Object.entries(paths)) {
    if (!path || !within(path, root)) {
      throw new Error(`Refusing to start: ${name} (${path || "unset"}) is not inside the test's temporary folder.`);
    }
  }
}

const environmentNames = ["HOME", "USERPROFILE", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "CODEX_HOME",
  "CLAUDE_CONFIG_DIR", "VIBE_HOME", "FREEHAND_HOME", "PI_CODING_AGENT_DIR", "KIRO_HOME", "PATH"] as const;

const version = "9.9.9";
const day = 86_400_000;
const write = (path: string, text: string) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};
const json = (path: string, value: unknown) => write(path, `${JSON.stringify(value, null, 2)}\n`);

/** One fake command per supported tool, plus inert stand-ins for the service managers. */
function seedFakeCommands(bin: string): void {
  mkdirSync(bin, { recursive: true });
  symlinkSync(process.execPath, join(bin, "node"));
  const commands = ["codex", "claude", "kiro", "kiro-cli", "kirocrew", "cursor", "kilo", "opencode", "vibe", "freehand", "pi", "launchctl", "systemctl"];
  for (const name of commands) {
    const file = join(bin, name);
    write(file, `#!/bin/sh\necho "fake ${name} ${version}"\nexit 1\n`);
    chmodSync(file, 0o755);
  }
}

function seedTelemetry(directory: string, now: number): void {
  const events: TelemetryEvent[] = [];
  hosts.forEach((host: Host, index) => {
    for (let n = 0; n < 2; n++) {
      const session = `${(index + 1).toString(16)}${n}`.padEnd(16, "a");
      const start = now - (index * 3 + n * 2 + 1) * day / 2;
      const skill = skillNames[(index + n) % skillNames.length]!;
      events.push(
        { at: start, host, session, kind: "session", phase: "start" },
        { at: start + 1_000, host, session, kind: "turn", phase: "start", key: `t${n}` },
        { at: start + 2_000, host, session, kind: "skill", name: skill, origin: n ? "agent" : "manual" },
        { at: start + 3_000, host, session, kind: "tool", name: "shell", outcome: n ? "failure" : "success", durationMs: 800 },
        { at: start + 4_000, host, session, kind: "reference-read", name: `${skill}/references/guide.md` },
        { at: start + 5_000, host, session, kind: "turn", phase: "end", key: `t${n}`, durationMs: 4_000, tokens: 1200 + index },
      );
    }
    events.push({ at: now - 60_000, host, session: "ffffffffffffffff", kind: "plugin-version", name: version });
  });
  writeEvents(events, directory);
}

function seedRelease(release: string): void {
  json(join(release, ".codex-plugin", "plugin.json"), { name: "agentkit", version });
  write(join(release, "hooks", "runtime", "install.mjs"), "// Fake installer: the end-to-end harness never runs it.\nprocess.exit(1);\n");
  for (const name of skillNames.filter((skill) => skill !== "vault")) write(join(release, "skills", name, "SKILL.md"), `---\nname: ${name}\n---\n`);
  write(join(release, "features", "obsidian", "vault", "SKILL.md"), "---\nname: vault\n---\n");
}

function seedProfiles(home: string, release: string): void {
  const links = (profile: string) => {
    for (const name of skillNames.filter((skill) => skill !== "vault")) {
      mkdirSync(join(profile, "skills"), { recursive: true });
      symlinkSync(join(release, "skills", name), join(profile, "skills", name));
    }
    symlinkSync(join(release, "features", "obsidian", "vault"), join(profile, "skills", "vault"));
  };
  const codex = join(home, ".codex");
  write(join(codex, "config.toml"), `[plugins."agentkit@agentkit"]\nenabled = true\n\n[marketplaces.agentkit]\nsource_type = "local"\nsource = ${JSON.stringify(release)}\n`);
  json(join(codex, "plugins", "cache", "agentkit", "agentkit", version, ".codex-plugin", "plugin.json"), { name: "agentkit", version });
  const claude = join(home, ".claude");
  const installPath = join(claude, "plugins", "cache", "agentkit");
  mkdirSync(installPath, { recursive: true });
  json(join(claude, "settings.json"), { enabledPlugins: { "agentkit@agentkit": true } });
  json(join(claude, "plugins", "installed_plugins.json"), { plugins: { "agentkit@agentkit": [{ installPath, version }] } });
  json(join(home, ".cursor", "plugins", "local", "agentkit", ".cursor-plugin", "plugin.json"), { name: "agentkit", version });
  json(join(home, ".pi", "agent", "settings.json"), { packages: [release] });
  json(join(home, ".kiro", "crew", "config.json"), { skills: { extra_paths: [join(release, "skills"), join(release, "features", "obsidian")] } });
  for (const profile of [join(home, ".kiro"), join(home, ".kilo"), join(home, ".config", "opencode"), join(home, ".vibe")]) links(profile);
  mkdirSync(join(home, ".freehand"), { recursive: true });
}

export type ControlApp = {
  /** The one-use launch URL for the real dashboard on 127.0.0.1. */
  url: string;
  origin: string;
  root: string;
  home: string;
  state: string;
  /** A fresh single-use launch URL, for a second page or a reload. */
  launchUrl: () => string;
  close: () => Promise<void>;
};

/** Seeds a fake home under a new temporary folder and starts Control on it. */
export async function startControl(): Promise<ControlApp> {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit-e2e-")));
  const home = join(root, "home");
  const state = join(home, ".local", "state", "agentkit");
  const release = join(root, "release");
  const bin = join(root, "bin");
  const saved = Object.fromEntries(environmentNames.map((name) => [name, process.env[name]]));
  const restore = () => {
    for (const name of environmentNames) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  };
  try {
    mkdirSync(home, { recursive: true });
    Object.assign(process.env, {
      HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_STATE_HOME: join(home, ".local", "state"),
      XDG_DATA_HOME: join(home, ".local", "share"), CODEX_HOME: join(home, ".codex"), CLAUDE_CONFIG_DIR: join(home, ".claude"),
      VIBE_HOME: join(home, ".vibe"), FREEHAND_HOME: join(home, ".freehand"), PI_CODING_AGENT_DIR: join(home, ".pi", "agent"),
      PATH: bin,
    });
    delete process.env.KIRO_HOME;
    // Check what the product itself will resolve, after the environment is set.
    const paths = installPaths(release);
    refuseOutside(root, { HOME: homedir(), "state folder": paths.state, ...Object.fromEntries(tools.map((tool) => [`${tool} profile`, paths.tools[tool]])) });

    seedFakeCommands(bin);
    seedRelease(release);
    seedProfiles(home, release);
    const delivery = Object.fromEntries(tools.filter((tool) => tool !== "freehand").map((tool) =>
      [tool, ["codex", "claude", "cursor", "pi"].includes(tool) ? "plugin" : "links"]));
    json(join(state, "installation.json"), { repo: release });
    json(join(state, "delivery.json"), { complete: true, resolved: delivery });
    json(join(state, "plugins.json"), { selected: ["desloppify"], offered: [] });
    json(join(state, "vault-profiles.json"), { tools: { codex: true, claude: false, cursor: true } });
    // Manual policy keeps the release page from asking GitHub.
    json(join(state, "control-release-policy.json"), { policy: "manual" });
    // Remembered browser access needs a private state folder, as in a real install.
    chmodSync(state, 0o700);
    const telemetry = join(state, "telemetry");
    seedTelemetry(telemetry, Date.now());

    const dashboard = await startDashboard({
      stateDirectory: telemetry, installationStateDirectory: state, persistent: true, preferredPort: 0,
    });
    return {
      url: dashboard.url, origin: new URL(dashboard.url).origin, root, home, state,
      launchUrl: () => `${new URL(dashboard.url).origin}/#launch-${dashboard.createLaunchCredential()}`,
      close: async () => {
        try { await dashboard.close(); } finally {
          restore();
          rmSync(root, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    restore();
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}
