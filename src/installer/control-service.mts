import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { run } from "./installer-commands.mts";
import { stableNode } from "./node-runtime.mts";
import { controlTaskXml } from "./control-task-xml.mts";
import { resolved } from "./files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { assertDashboardServiceStopped, dashboardServiceDirectory, removeDashboardServiceState } from "../../hooks/telemetry/service-transport.mts";
import { profileEnvironment, type InstallPaths } from "./paths.mts";
import type { Command } from "./schedule.mts";

export type ControlServiceAction = "install" | "status" | "stop" | "remove" | "repair";
export type ControlServiceStatus = { installed: boolean; running: boolean };
export type ControlServiceSettings = ControlServiceStatus & { startAtLogin: boolean | null };
export type ControlServiceRuntime = { assertStopped: () => Promise<void>; removeState: () => Promise<void> };

function serviceRuntime(paths: InstallPaths): ControlServiceRuntime {
  const normalizedEnvironment = { ...process.env, XDG_STATE_HOME: dirname(paths.state),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join(paths.home, "AppData", "Local") };
  const directory = process.platform === "win32" ? dashboardServiceDirectory(normalizedEnvironment) : join(paths.state, "dashboard-service");
  return {
    assertStopped: () => assertDashboardServiceStopped(directory),
    removeState: () => removeDashboardServiceState(directory),
  };
}

export type ControlServiceDefinition = {
  platform: NodeJS.Platform; id: string; label: string; task: string; unit: string;
  directory: string; launcher: string; record: string; program: string; args: string[];
  registration: string; shortcut: string;
};

const marker = "Agentkit Control managed service";
const quotePlist = (value: string) => `<string>${value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
const quoteSystemd = (value: string) => JSON.stringify(value.replaceAll("%", "%%").replaceAll("$", "$$"));

function canonicalPath(path: string): string {
  try { return realpathSync(path); }
  catch {
    const parent = dirname(path);
    if (parent === path) return resolve(path);
    return join(canonicalPath(parent), basename(path));
  }
}

export function controlServiceDefinition(paths: InstallPaths, platform: NodeJS.Platform = process.platform): ControlServiceDefinition {
  const directory = join(paths.state, "control-service");
  const id = createHash("sha256").update(resolve(paths.state)).digest("hex").slice(0, 12);
  const label = `io.github.vladbutacu.agentkit.control.${id}`;
  const task = `Agentkit Control ${id}`;
  const unit = `agentkit-control-${id}`;
  let registration: string;
  let shortcut: string;
  if (platform === "darwin") {
    registration = join(paths.home, "Library", "LaunchAgents", `${label}.plist`);
    shortcut = join(paths.home, "Applications", "Agentkit Control.app");
  } else if (platform === "win32") {
    registration = join(directory, "task.xml");
    shortcut = join(paths.home, "AppData", "Roaming", "Microsoft", "Windows", "Start Menu", "Programs", `Agentkit Control ${id}.cmd`);
  } else {
    registration = join(paths.config, "systemd", "user", `${unit}.service`);
    shortcut = join(dirname(paths.data), "applications", `agentkit-control-${id}.desktop`);
  }
  return { platform, id, label, task, unit, directory, launcher: join(directory, "launcher.mjs"),
    record: join(directory, "service-registration.json"), program: stableNode(),
    args: [join(directory, "launcher.mjs"), "--service"], registration, shortcut };
}

function writePrivate(path: string, value: string, mode: number): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, value, { mode });
  chmodSync(path, mode);
}

function readRecord(definition: ControlServiceDefinition): Record<string, unknown> | undefined {
  const file = lstatSync(definition.record, { throwIfNoEntry: false });
  if (!file) return undefined;
  try {
    if (!file.isFile() || file.size > 64 * 1024) throw new Error("Invalid ownership file");
    const record = JSON.parse(readFileSync(definition.record, "utf8")) as unknown;
    if (typeof record !== "object" || record === null || Array.isArray(record)) throw new Error("Invalid ownership record");
    return record as Record<string, unknown>;
  }
  catch { throw new Error("Agentkit Control service ownership record is invalid. Refusing to modify registrations."); }
}

function launcherSource(definition: ControlServiceDefinition): string {
  return [
    'import { readFileSync } from "node:fs";',
    'import { spawn } from "node:child_process";',
    'import { join, resolve } from "node:path";',
    `const record = JSON.parse(readFileSync(${JSON.stringify(definition.record)}, "utf8"));`,
    'if (record.owner !== "Agentkit Control managed service" || !record.repo || resolve(record.repo) !== record.repo) process.exit(1);',
    'const entry = join(record.repo, "hooks", "telemetry", "dashboard.mjs");',
    'const mode = process.argv[2] === "--open" ? "--open-control" : "--service";',
    'const child = spawn(record.runtime, [entry, mode], { stdio: "inherit", windowsHide: true, env: { ...process.env, ...record.environment } });',
    'for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));',
    'child.on("error", (error) => { process.stderr.write(`${error.message}\\n`); process.exitCode = 1; });',
    'child.on("exit", (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });', "",
  ].join("\n");
}

export function ownsControlServiceLauncher(paths: InstallPaths): boolean {
  const definition = controlServiceDefinition(paths);
  try {
    const record = readRecord(definition);
    if (record?.owner !== marker || record.id !== definition.id || record.platform !== definition.platform ||
        record.repo !== resolved(paths.repo) || typeof record.runtime !== "string" || !isAbsolute(record.runtime) ||
        typeof record.registration !== "string" || !isAbsolute(record.registration) ||
        basename(record.registration) !== basename(definition.registration)) return false;
    for (const path of [definition.record, definition.launcher, record.registration]) {
      const file = lstatSync(path);
      if (!file.isFile() || file.size > 64 * 1024 ||
          (process.platform !== "win32" && (file.uid !== process.getuid?.() || (file.mode & 0o022) !== 0))) return false;
    }
    if (readFileSync(definition.launcher, "utf8") !== launcherSource(definition)) return false;
    const recorded = { ...definition, program: record.runtime };
    const expected = recorded.platform === "darwin" ? plist(recorded)
      : recorded.platform === "win32" ? taskXml(recorded) : unitFile(recorded);
    return readFileSync(record.registration, "utf8") === expected;
  } catch {
    return false;
  }
}

function taskXml(definition: ControlServiceDefinition): string {
  return controlTaskXml(definition, `${marker}:${definition.id}`);
}

function plist(definition: ControlServiceDefinition, runtime = definition.program): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>`
    + `<key>Label</key>${quotePlist(definition.label)}<key>ProgramArguments</key><array>${[runtime, ...definition.args].map(quotePlist).join("")}</array>`
    + `<key>EnvironmentVariables</key><dict><key>AGENTKIT_CONTROL_OWNER</key>${quotePlist(definition.id)}</dict>`
    + `<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key>${quotePlist(join(dirname(definition.directory), "control-service.log"))}`
    + `<key>StandardErrorPath</key>${quotePlist(join(dirname(definition.directory), "control-service.log"))}</dict></plist>\n`;
}

function unitFile(definition: ControlServiceDefinition): string {
  return `# ${marker}:${definition.id}\n[Unit]\nDescription=Agentkit Control\nAfter=default.target\n\n[Service]\nType=simple\nExecStart=${[definition.program, ...definition.args].map(quoteSystemd).join(" ")}\nRestart=on-failure\nRestartSec=5\n\n[Install]\nWantedBy=default.target\n`;
}

function shortcutFiles(definition: ControlServiceDefinition): { path: string; content: string; mode: number }[] {
  const line = `# ${marker}:${definition.id}`;
  if (definition.platform === "darwin") {
    const app = definition.shortcut;
    const command = [definition.program, definition.launcher, "--open"].map((value) => `'${value.replaceAll("'", "'\\''")}'`).join(" ");
    return [
      { path: join(app, "Contents", "Info.plist"), content: `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleName</key><string>Agentkit Control</string><key>CFBundleIdentifier</key><string>${definition.label}.shortcut</string><key>CFBundleExecutable</key><string>Agentkit Control</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n`, mode: 0o600 },
      { path: join(app, "Contents", "MacOS", "Agentkit Control"), content: `#!/bin/sh\n${line}\nexec ${command}\n`, mode: 0o700 },
    ];
  }
  if (definition.platform === "win32") {
    const args = [definition.program, definition.launcher, "--open"].map((value) => `"${value}"`).join(" ");
    return [{ path: definition.shortcut, content: `@echo off\r\nrem ${marker}:${definition.id}\r\nstart "" ${args}\r\n`, mode: 0o600 }];
  }
  const args = [definition.program, definition.launcher, "--open"].map((value) => value.replaceAll("\\", "\\\\").replaceAll(" ", "\\s")).join(" ");
  return [{ path: definition.shortcut, content: `[Desktop Entry]\nType=Application\nName=Agentkit Control\nComment=${line}\nExec=${args}\nTerminal=false\nCategories=Utility;\n`, mode: 0o600 }];
}

function prepare(paths: InstallPaths, definition: ControlServiceDefinition, preserveEnvironment: boolean): void {
  mkdirSync(definition.directory, { recursive: true, mode: 0o700 });
  chmodSync(definition.directory, 0o700);
  const environment: Record<string, string> = { XDG_STATE_HOME: dirname(paths.state), XDG_CONFIG_HOME: paths.config, XDG_DATA_HOME: dirname(paths.data),
    CODEX_HOME: paths.tools.codex, CLAUDE_CONFIG_DIR: paths.tools.claude, ...profileEnvironment(paths),
    LOCALAPPDATA: process.env.LOCALAPPDATA ?? join(paths.home, "AppData", "Local") };
  const old = readRecord(definition);
  if (old && (old.owner !== marker || old.id !== definition.id || old.platform !== definition.platform)) {
    throw new Error("Agentkit Control service state belongs to another installation.");
  }
  if (preserveEnvironment && isRecord(old?.environment)) {
    for (const [name, value] of Object.entries(old.environment)) {
      if (Object.hasOwn(environment, name) && typeof value === "string" && isAbsolute(value)) environment[name] = value;
    }
  }
  if (definition.platform === "darwin") {
    environment.PATH = "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin";
  }
  const record = { owner: marker, id: definition.id, repo: resolved(paths.repo), runtime: definition.program, environment,
    registration: definition.registration, shortcut: definition.shortcut, platform: definition.platform };
  const source = launcherSource(definition);
  if (existsSync(definition.launcher) && readFileSync(definition.launcher, "utf8") !== source) {
    throw new Error("Refusing to replace an unowned Agentkit Control launcher.");
  }
  writePrivate(definition.record, `${JSON.stringify(record, null, 2)}\n`, 0o600);
  writePrivate(definition.launcher, source, 0o600);
  if (definition.platform === "win32") writePrivate(definition.registration, taskXml(definition), 0o600);
}

function preflightInstall(paths: InstallPaths, definition: ControlServiceDefinition, command: Command): string | undefined {
  const record = readRecord(definition);
  if (record && (record.owner !== marker || record.id !== definition.id || record.platform !== definition.platform ||
      record.registration !== definition.registration || record.shortcut !== definition.shortcut)) {
    throw new Error("Agentkit Control service state belongs to another installation.");
  }
  const previousRuntime = typeof record?.runtime === "string" && isAbsolute(record.runtime) ? record.runtime : undefined;
  if (record && !previousRuntime) throw new Error("Agentkit Control runtime ownership record is invalid.");
  const source = launcherSource(definition);
  if (existsSync(definition.launcher) && readFileSync(definition.launcher, "utf8") !== source) {
    throw new Error("Refusing to replace an unowned Agentkit Control launcher.");
  }
  if (definition.platform !== "win32" && existsSync(definition.registration)) {
    const current = readFileSync(definition.registration, "utf8");
    const owned = definition.platform === "darwin" ? current === plist(definition, previousRuntime ?? definition.program) : current.includes(`${marker}:${definition.id}`);
    if (!owned) throw new Error("The existing Agentkit Control service definition is not owned by this installation.");
  }
  if (definition.platform === "darwin") {
    try { verifyLoadedLaunchAgent(definition, command, previousRuntime ?? definition.program); }
    catch (error) { if (!serviceAbsentError(error)) throw error; }
  }
  if (definition.platform === "win32") {
    if (existsSync(definition.registration) && !readFileSync(definition.registration, "utf8").includes(`${marker}:${definition.id}`)) {
      throw new Error("The local Task Scheduler definition is not owned by this installation.");
    }
    const tasks = command("schtasks", ["/Query", "/FO", "CSV", "/NH"]);
    const exists = tasks.split(/\r?\n/).some((line) => {
      const name = /^"?([^",]+)"?,/.exec(line)?.[1]?.replace(/^\\+/, "").toLowerCase();
      return name === definition.task.toLowerCase();
    });
    if (exists) {
      const current = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
      if (!current.includes(`${marker}:${definition.id}`)) throw new Error("A Windows task with this name is not owned by this Agentkit installation.");
    }
  }
  const shortcuts = shortcutFiles(definition);
  if (definition.platform === "darwin" && existsSync(definition.shortcut) &&
      !existsSync(join(definition.shortcut, "Contents", "Info.plist"))) {
    throw new Error(`Refusing to modify an unowned Agentkit Control shortcut: ${definition.shortcut}`);
  }
  for (const file of shortcuts) {
    if (existsSync(file.path)) {
      const current = readFileSync(file.path, "utf8");
      if (!current.includes(`${marker}:${definition.id}`) && !current.includes(definition.label)) {
        throw new Error(`Refusing to replace an unowned Agentkit Control shortcut: ${file.path}`);
      }
    }
  }
  return previousRuntime;
}

function assertOwned(definition: ControlServiceDefinition, command: Command, strictFiles: boolean): boolean {
  const record = readRecord(definition);
  if (!record) return false;
  if (record.owner !== marker || record.id !== definition.id || record.platform !== definition.platform ||
      record.registration !== definition.registration || record.shortcut !== definition.shortcut) {
    throw new Error("Agentkit Control service ownership check failed. Refusing to modify registrations.");
  }
  if (definition.platform !== "win32" && existsSync(definition.registration)) {
    const content = readFileSync(definition.registration, "utf8");
    const owned = definition.platform === "darwin" ? content === plist(definition, String(record.runtime)) : content.includes(`${marker}:${definition.id}`);
    if (!owned) {
      throw new Error("The existing Agentkit Control service definition is not owned by this installation.");
    }
  }
  if (definition.platform === "win32") {
    const output = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
    if (!output.includes(`${marker}:${definition.id}`)) throw new Error("The Windows task is not owned by this installation.");
  }
  if (strictFiles && definition.platform === "darwin") {
    try { verifyLoadedLaunchAgent(definition, command, String(record.runtime)); }
    catch (error) { if (!serviceAbsentError(error)) throw error; }
  }
  if (strictFiles) {
    if (existsSync(definition.launcher) && !readFileSync(definition.launcher, "utf8").includes(marker)) {
      throw new Error("The Agentkit Control launcher is not owned by this installation.");
    }
    if (definition.platform === "win32" && existsSync(definition.registration) &&
        !readFileSync(definition.registration, "utf8").includes(`${marker}:${definition.id}`)) {
      throw new Error("The local Task Scheduler definition is not owned by this installation.");
    }
    for (const file of shortcutFiles(definition)) {
      if (existsSync(file.path)) {
        const content = readFileSync(file.path, "utf8");
        if (!content.includes(`${marker}:${definition.id}`) && !content.includes(definition.label)) {
          throw new Error(`The Agentkit Control shortcut is not owned by this installation: ${file.path}`);
        }
      }
    }
  }
  return true;
}

async function waitForLaunchAgentStop(definition: ControlServiceDefinition, command: Command, runtime: string,
  assertStopped: () => Promise<void>): Promise<void> {
  const deadline = Date.now() + 10_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try { verifyLoadedLaunchAgent(definition, command, runtime); }
    catch (error) {
      if (!serviceAbsentError(error)) throw error;
      try { await assertStopped(); return; }
      catch (stoppedError) {
        const message = stoppedError instanceof Error ? stoppedError.message : String(stoppedError);
        if (!/still running|could not be verified as stopped/i.test(message)) throw stoppedError;
        lastError = stoppedError;
      }
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error(`LaunchAgent did not stop within 10 seconds: ${definition.label}`, { cause: lastError });
}

async function waitForDashboardStop(assertStopped: () => Promise<void>): Promise<void> {
  const deadline = Date.now() + 10_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try { await assertStopped(); return; }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/still running|could not be verified as stopped/i.test(message)) throw error;
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error("Dashboard service did not stop within 10 seconds.", { cause: lastError });
}

async function register(definition: ControlServiceDefinition, command: Command, previousRuntime: string | undefined,
  assertStopped: () => Promise<void>): Promise<void> {
  if (definition.platform === "darwin") {
    const installedRuntime = previousRuntime ?? definition.program;
    let loaded = true;
    try { verifyLoadedLaunchAgent(definition, command, installedRuntime); }
    catch (error) {
      if (!serviceAbsentError(error)) throw error;
      loaded = false;
    }
    if (loaded) {
      command("launchctl", ["bootout", `gui/${process.getuid?.() ?? 0}/${definition.label}`]);
      await waitForLaunchAgentStop(definition, command, installedRuntime, assertStopped);
    }
    writePrivate(definition.registration, plist(definition), 0o600);
    command("launchctl", ["bootstrap", `gui/${process.getuid?.() ?? 0}`, definition.registration]);
  } else if (definition.platform === "win32") {
    command("schtasks", ["/Create", "/F", "/TN", definition.task, "/XML", definition.registration]);
  } else {
    writePrivate(definition.registration, unitFile(definition), 0o600);
    command("systemctl", ["--user", "daemon-reload"]);
    command("systemctl", ["--user", "enable", "--now", `${definition.unit}.service`]);
  }
}

function serviceAbsentError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : String(error);
  return /could not find|not found|no such|not loaded|does not exist|not (?:currently )?running/i.test(message);
}

function verifyLoadedLaunchAgent(definition: ControlServiceDefinition, command: Command, runtime: string): void {
  const domain = `gui/${process.getuid?.() ?? 0}/${definition.label}`;
  const output = command("launchctl", ["print", domain]);
  const source = /^\s*path\s*=\s*(.+?)\s*$/m.exec(output)?.[1]?.replace(/^"|"$/g, "");
  const program = /^\s*program\s*=\s*(.+?)\s*$/m.exec(output)?.[1]?.replace(/^"|"$/g, "");
  const block = /^\s*arguments\s*=\s*\{\s*\r?\n([\s\S]*?)^\s*\}/m.exec(output)?.[1];
  const args = block?.split(/\r?\n/).map((line) => line.trim().replace(/^"|"$/g, "")).filter(Boolean);
  const expectedArgs = [runtime, ...definition.args];
  const samePath = (left: string | undefined, right: string) => Boolean(left) &&
    (process.platform === "win32" ? canonicalPath(left!).toLowerCase() === canonicalPath(right).toLowerCase() : canonicalPath(left!) === canonicalPath(right));
  const argsMatch = args?.length === expectedArgs.length &&
    args.every((value, index) => index < 2 ? samePath(value, expectedArgs[index]!) : value === expectedArgs[index]);
  if (!samePath(source, definition.registration) || !samePath(program, runtime) || !argsMatch) {
    throw new Error(`The loaded LaunchAgent is not owned by this installation: ${definition.label}`);
  }
}

function installShortcut(definition: ControlServiceDefinition): void {
  for (const file of shortcutFiles(definition)) {
    if (existsSync(file.path)) {
      const current = readFileSync(file.path, "utf8");
      if (!current.includes(`${marker}:${definition.id}`) && !current.includes(definition.label)) {
        throw new Error(`Refusing to replace an unowned Agentkit Control shortcut: ${file.path}`);
      }
    }
    writePrivate(file.path, file.content, file.mode);
  }
}

function platformCommand(definition: ControlServiceDefinition, action: ControlServiceAction, command: Command): string {
  const domain = `gui/${process.getuid?.() ?? 0}/${definition.label}`;
  if (definition.platform === "darwin") {
    if (action === "stop" || action === "remove") {
      try { return command("launchctl", ["bootout", domain]); }
      catch (error) { if (serviceAbsentError(error)) return ""; throw error; }
    }
    return command("launchctl", ["print", domain]);
  }
  if (definition.platform === "win32") {
    if (action === "stop" || action === "remove") {
      try { command("schtasks", ["/End", "/TN", definition.task]); }
      catch (error) { if (!serviceAbsentError(error)) throw error; }
      return "";
    }
    return command("schtasks", ["/Query", "/TN", definition.task, "/FO", "LIST", "/V"]);
  }
  const unit = `${definition.unit}.service`;
  if (action === "stop") return command("systemctl", ["--user", "stop", unit]);
  if (action === "remove") {
    command("systemctl", ["--user", "disable", "--now", unit]);
    return "";
  }
  return command("systemctl", ["--user", "show", unit, "--property=ActiveState", "--value"]);
}

function removeFiles(definition: ControlServiceDefinition, command: Command): void {
  rmSync(definition.registration, { force: true });
  if (definition.platform === "linux") command("systemctl", ["--user", "daemon-reload"]);
  for (const file of shortcutFiles(definition)) {
    if (existsSync(file.path)) {
      const content = readFileSync(file.path, "utf8");
      if (!content.includes(`${marker}:${definition.id}`) && !content.includes(definition.label)) {
        throw new Error(`Refusing to remove an unowned Agentkit Control shortcut: ${file.path}`);
      }
      rmSync(file.path, { force: true });
    }
  }
  rmSync(definition.launcher, { force: true });
  rmSync(definition.record, { force: true });
  if (definition.platform === "darwin") {
    for (const directory of [join(definition.shortcut, "Contents", "MacOS"), join(definition.shortcut, "Contents"), definition.shortcut]) {
      try { rmdirSync(directory); } catch { /* retain non-empty user directories */ }
    }
  }
  try { rmdirSync(definition.directory); } catch { /* retain non-empty private state */ }
}

function startupState(definition: ControlServiceDefinition, command: Command): boolean | null {
  if (definition.platform === "darwin") {
    const output = command("launchctl", ["print-disabled", `gui/${process.getuid?.() ?? 0}`]);
    const entry = output.split(/\r?\n/).find(line => line.trim().startsWith(`"${definition.label}"`));
    if (!entry) return true;
    if (/=>\s*(disabled|true|1)\s*$/i.test(entry)) return false;
    if (/=>\s*(enabled|false|0)\s*$/i.test(entry)) return true;
    return null;
  }
  if (definition.platform === "win32") {
    const xml = command("schtasks", ["/Query", "/TN", definition.task, "/XML"]);
    const settings = /<Settings>([\s\S]*?)<\/Settings>/i.exec(xml)?.[1];
    const enabled = /<Enabled>\s*(true|false)\s*<\/Enabled>/i.exec(settings ?? "")?.[1]?.toLowerCase();
    return enabled === undefined ? null : enabled === "true";
  }
  const unit = `${definition.unit}.service`;
  const state = command("systemctl", ["--user", "show", unit, "--property=UnitFileState", "--value"]).trim();
  if (state === "enabled") return true;
  return ["enabled-runtime", "disabled"].includes(state) ? false : null;
}

export async function readControlServiceSettings(paths: InstallPaths, platform: NodeJS.Platform = process.platform,
  command: Command = run): Promise<ControlServiceSettings> {
  const status = await controlServiceAction("status", paths, platform, command) as ControlServiceStatus;
  const definition = controlServiceDefinition(paths, platform);
  let startAtLogin: boolean | null = null;
  if (status.installed && lstatSync(definition.registration, { throwIfNoEntry: false })?.isFile()) {
    try { startAtLogin = startupState(definition, command); }
    catch { /* Leave unverified startup state unknown. */ }
  }
  return { ...status, startAtLogin };
}

export async function setControlServiceStartup(enabled: boolean, paths: InstallPaths,
  platform: NodeJS.Platform = process.platform, command: Command = run): Promise<ControlServiceSettings> {
  const definition = controlServiceDefinition(paths, platform);
  if (!assertOwned(definition, command, true) || !lstatSync(definition.registration, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Set up the owned Agentkit Control service before changing startup.");
  }
  const previous = startupState(definition, command);
  if (previous === null) throw new Error("Could not verify the current startup setting.");
  if (previous !== enabled) {
    if (platform === "darwin") command("launchctl", [enabled ? "enable" : "disable", `gui/${process.getuid?.() ?? 0}/${definition.label}`]);
    else if (platform === "win32") command("schtasks", ["/Change", "/TN", definition.task, enabled ? "/ENABLE" : "/DISABLE"]);
    else command("systemctl", ["--user", enabled ? "enable" : "disable", `${definition.unit}.service`]);
  }
  const status = await readControlServiceSettings(paths, platform, command);
  if (status.startAtLogin !== enabled) throw new Error("Could not verify the new startup setting.");
  return status;
}

export async function controlServiceAction(action: ControlServiceAction, paths: InstallPaths,
  platform: NodeJS.Platform = process.platform, command: Command = run,
  runtime?: ControlServiceRuntime): Promise<ControlServiceStatus | void> {
  const lifecycle = runtime ?? serviceRuntime(paths);
  const definition = controlServiceDefinition(paths, platform);
  if (action === "install" || action === "repair") {
    const previousRuntime = preflightInstall(paths, definition, command);
    prepare(paths, definition, action === "repair");
    await register(definition, command, previousRuntime, lifecycle.assertStopped);
    installShortcut(definition);
    return;
  }
  let owned: boolean;
  try { owned = assertOwned(definition, command, action !== "status"); }
  catch (error) {
    if (action === "status") return { installed: false, running: false };
    throw error;
  }
  if (action === "status") {
    if (!owned) return { installed: false, running: false };
    try {
      const output = platformCommand(definition, action, command);
      const running = platform === "linux" ? output.trim() === "active" :
        platform === "darwin" ? /state\s*=\s*running/i.test(output) : /status:\s*running/i.test(output);
      return { installed: true, running };
    } catch { return { installed: true, running: false }; }
  }
  if (!owned) return;
  platformCommand(definition, action, command);
  if (action === "stop" || action === "remove") {
    if (platform === "darwin") {
      const record = readRecord(definition);
      await waitForLaunchAgentStop(definition, command, String(record?.runtime ?? definition.program), lifecycle.assertStopped);
    } else await waitForDashboardStop(lifecycle.assertStopped);
  }
  if (action === "remove") {
    if (platform === "win32") command("schtasks", ["/Delete", "/F", "/TN", definition.task]);
    await lifecycle.removeState();
    removeFiles(definition, command);
  }
}
