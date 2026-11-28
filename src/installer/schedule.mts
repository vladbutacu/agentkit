import { isWindowsExecutable, splitCommand } from "../../hooks/runtime/process.mjs";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { archiveBackup, archiveJournal, isArchiveInstall } from "./archive-update.mjs";
import { type InstallerFiles, type JsonObject, present, readJson, resolved, within } from "./files.mjs";
import { run } from "./git.mjs";
import { executable, type InstallPaths } from "./paths.mjs";

const vaultJob = {
  label: "io.github.vladbutacu.agentkit.vault-dream", unit: "agentkit-vault-dream", task: "agentkit vault dream",
  description: "agentkit vault dream", log: "dream-scheduler.log", replaceWindowsTask: true,
};
const featureScripts = (paths: InstallPaths) => join(paths.repo, "features", "obsidian", "scripts");

export type DreamSelection = { runner: string; time?: string; model?: string | null; command?: string };

type Command = typeof run;
type Schedule = JsonObject & {
  platform: NodeJS.Platform; time: string; config: JsonObject; program: string[]; environment?: Record<string, string>;
};
type Job = typeof vaultJob;

export function availableRunners(paths: InstallPaths): Record<string, string> {
  const binaries = readJson(join(featureScripts(paths), "runner-binaries.json"));
  return Object.fromEntries(Object.entries(binaries).flatMap(([name, binary]) => {
    const path = typeof binary === "string" ? executable(binary) : undefined;
    return path ? [[name, path]] : [];
  }));
}

function requireWindowsPromptArgument(program: string | undefined): void {
  if (!program || !isWindowsExecutable(executable(program) ?? program)) {
    throw new Error("Windows dream launchers that receive a multiline prompt as an argument need an .exe or .com executable.");
  }
}

function runnerConfig(dream: DreamSelection, paths: InstallPaths, platform: NodeJS.Platform): JsonObject {
  if (dream.runner === "command") {
    if (!dream.command) throw new Error("The dream command needs an executable.");
    if (platform === "win32") requireWindowsPromptArgument(splitCommand(dream.command, true)[0]);
    return { runner: dream.runner, command: dream.command };
  }
  const program = availableRunners(paths)[dream.runner];
  if (!program) throw new Error(`Dream runner is unavailable: ${dream.runner}`);
  if (platform === "win32" && dream.runner !== "claude" && dream.runner !== "codex") requireWindowsPromptArgument(program);
  return { runner: dream.runner, model: dream.model ?? null, executable: program };
}

function searchPath(config: JsonObject): string {
  const first = typeof config.executable === "string" ? [dirname(config.executable)] : [];
  return [...new Set([...first, ...(process.env.PATH ?? "").split(delimiter)])].join(delimiter);
}

function labelPath(paths: InstallPaths, job: Job): string {
  return join(paths.home, "Library", "LaunchAgents", `${job.label}.plist`);
}

function guiSession(): string {
  return `gui/${process.getuid?.() ?? 0}`;
}

function scheduleFiles(paths: InstallPaths, platform: string, job: Job): string[] {
  if (platform === "darwin") return [labelPath(paths, job)];
  if (platform === "win32") return [];
  const units = join(paths.config, "systemd", "user");
  return ["service", "timer"].map((suffix) => join(units, `${job.unit}.${suffix}`));
}

function register(files: InstallerFiles, paths: InstallPaths, schedule: Schedule, command: Command, job = vaultJob): void {
  const { platform, time, config, program } = schedule;
  const environment = schedule.environment ?? { PATH: searchPath(config) };
  if (platform === "darwin") {
    const [hour, minute] = time.split(":").map(Number);
    const path = labelPath(paths, job);
    const logs = join(paths.state, job.log);
    const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const string = (value: string) => `<string>${escape(value)}</string>`;
    const variables = Object.entries(environment).map(([name, value]) => `<key>${name}</key>${string(value)}`);
    files.writeText(path, [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      `  <key>Label</key>${string(job.label)}`,
      `  <key>ProgramArguments</key><array>${program.map(string).join("")}</array>`,
      `  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`,
      `  <key>EnvironmentVariables</key><dict>${variables.join("")}</dict>`,
      `  <key>StandardOutPath</key>${string(logs)}`,
      `  <key>StandardErrorPath</key>${string(logs)}`,
      "</dict>",
      "</plist>",
      "",
    ].join("\n"));
    command("launchctl", ["bootstrap", guiSession(), path]);
  } else if (platform === "win32") {
    const quote = (arg: string) => arg && !/[\s"]/.test(arg) ? arg : '"' +
      arg.replace(/(\\*)"/g, (_quote, slashes: string) => slashes + slashes + '\\"')
        .replace(/\\+$/, (slashes) => slashes + slashes) + '"';
    command("schtasks", ["/Create", ...(job.replaceWindowsTask ? ["/F"] : []), "/SC", "DAILY", "/ST", time, "/TN", job.task,
      "/TR", program.map(quote).join(" ")]);
  } else {
    const units = join(paths.config, "systemd", "user");
    const quote = (value: string) => JSON.stringify(value.replaceAll("%", "%%"));
    const launch = program.map((part) => quote(part.replaceAll("$", () => "$$"))).join(" ");
    const variables = Object.entries(environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}\n`).join("");
    files.writeText(join(units, `${job.unit}.service`), `[Unit]\nDescription=${job.description}\n\n[Service]\nType=oneshot\n`
      + variables + `ExecStart=${launch}\n`);
    const frequency = job === vaultJob ? "Nightly" : "Daily";
    files.writeText(join(units, `${job.unit}.timer`), `[Unit]\nDescription=${frequency} ${job.description}\n\n[Timer]\n`
      + `OnCalendar=*-*-* ${time}:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`);
    command("systemctl", ["--user", "daemon-reload"]);
    command("systemctl", ["--user", "enable", "--now", `${job.unit}.timer`]);
  }
}

function removeScheduleFiles(files: InstallerFiles, paths: InstallPaths, platform: string, job: Job): void {
  for (const path of scheduleFiles(paths, platform, job)) {
    if (present(path)) files.removeFile(path);
  }
}

function unregisterCommand(platform: string, job: Job): [string, string[]] {
  if (platform === "darwin") return ["launchctl", ["bootout", `${guiSession()}/${job.label}`]];
  if (platform === "win32") return ["schtasks", ["/Delete", "/F", "/TN", job.task]];
  return ["systemctl", ["--user", "disable", "--now", `${job.unit}.timer`]];
}

function unregister(files: InstallerFiles, paths: InstallPaths, platform: string, command: Command, job = vaultJob): void {
  const ignoreMissing = (program: string, args: string[]) => {
    try { command(program, args); } catch { /* A previous job may already be gone. */ }
  };
  ignoreMissing(...unregisterCommand(platform, job));
  removeScheduleFiles(files, paths, platform, job);
  if (platform !== "darwin" && platform !== "win32") ignoreMissing("systemctl", ["--user", "daemon-reload"]);
}

export function syncVaultSchedule(files: InstallerFiles, paths: InstallPaths, dream: DreamSelection,
  platform: NodeJS.Platform = process.platform, command: Command = run): void {
  const recordPath = join(paths.state, "dream-schedule.json");
  const previous = readJson(recordPath);
  const runner = join(paths.state, "dream-runner.json");
  let wanted: Schedule | undefined;
  if (dream.runner !== "none") {
    const time = dream.time;
    if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Dream time must be HH:MM.");
    wanted = { platform, time, config: runnerConfig(dream, paths, platform),
      program: [process.execPath, join(featureScripts(paths), "vault-dream.mjs"), "run", "--config", runner] };
  }
  const previousPlatform = previous.platform;
  if (isDeepStrictEqual(previous, wanted ?? {}) && (wanted || !existsSync(runner))) return;
  if (files.dryRun) {
    console.log(`Schedule the vault dream: ${wanted ? JSON.stringify(wanted) : "none"}`);
    return;
  }
  if (typeof previousPlatform === "string") unregister(files, paths, previousPlatform, command);
  if (existsSync(recordPath)) files.removeFile(recordPath);
  if (!wanted) {
    if (existsSync(runner)) files.removeFile(runner);
    return;
  }
  files.writeStateJson("dream-runner.json", wanted.config);
  try {
    register(files, paths, wanted, command);
  } catch (error) {
    unregister(files, paths, wanted.platform, command);
    files.removeFile(runner);
    throw error;
  }
  files.writeStateJson("dream-schedule.json", wanted);
  console.log(`Scheduled the vault dream daily at ${wanted.time} with ${dream.runner}`);
}

const updateRecord = "update-schedule.json";

export function updateScheduleEnabled(paths: InstallPaths): boolean {
  const current = readJson(join(paths.state, updateRecord));
  return current.enabled === true && current.repo === resolved(paths.repo);
}

function updateJob(paths: InstallPaths): Job {
  const id = createHash("sha256").update(paths.state).digest("hex").slice(0, 16);
  return {
    label: `io.github.vladbutacu.agentkit.update.${id}`, unit: `agentkit-update-${id}`, task: `agentkit update ${id}`,
    description: "Agentkit release update", log: "update-scheduler.log", replaceWindowsTask: false,
  };
}

function absentUpdateJob(platform: string, command: Command, job: Job): boolean {
  try {
    if (platform === "darwin") {
      const domain = command("launchctl", ["print", guiSession()]);
      const services = /^\s*services = \{\r?\n([\s\S]*?)^\s*\}/m.exec(domain)?.[1];
      return services !== undefined && !services.split(/\r?\n/).some((line) => line.trim().split(/\s+/).at(-1) === job.label);
    }
    if (platform === "win32") {
      const list = command("schtasks", ["/Query", "/FO", "CSV", "/NH"]);
      const name = `\\${job.task}`.toLowerCase();
      return list.split(/\r?\n/).filter(Boolean).every((row) => {
        const task = /^"([^"]+)",/.exec(row)?.[1];
        return task !== undefined && task.toLowerCase() !== name;
      });
    }
    const options = ["--user", "--no-legend", "--no-pager"];
    const timer = `${job.unit}.timer`;
    return !command("systemctl", [...options, "list-units", "--all", timer]) &&
      !command("systemctl", [...options, "list-unit-files", timer]);
  } catch {
    return false;
  }
}

function unregisterUpdate(files: InstallerFiles, paths: InstallPaths, platform: string, command: Command, job: Job): void {
  try {
    command(...unregisterCommand(platform, job));
  } catch (error) {
    if (!absentUpdateJob(platform, command, job)) throw error;
  }
  removeScheduleFiles(files, paths, platform, job);
  if (platform !== "darwin" && platform !== "win32") command("systemctl", ["--user", "daemon-reload"]);
}

function archiveLauncher(repo: string, state: string): string {
  const entry = (root: string) => join(root, "hooks", "runtime", "install.mjs");
  return [
    'const { existsSync, lstatSync, readFileSync, realpathSync } = require("node:fs");',
    'const { spawnSync } = require("node:child_process");',
    'const { createHash } = require("node:crypto");',
    `const installed = ${JSON.stringify(entry(repo))};`,
    'const args = [installed, "--run-auto-update"];',
    'if (!existsSync(installed)) {',
    `  const journal = ${JSON.stringify(archiveJournal(state, repo))};`,
    `  const previous = ${JSON.stringify(entry(archiveBackup(repo)))};`,
    '  const record = lstatSync(journal, { throwIfNoEntry: false });',
    '  const installer = lstatSync(previous, { throwIfNoEntry: false });',
    '  if (!record?.isFile() || record.size > 1024 || !installer?.isFile() || installer.size > 4 * 1024 * 1024 ||',
    '      realpathSync(previous) !== previous ||',
    '      createHash("sha256").update(readFileSync(previous)).digest("hex") !== JSON.parse(readFileSync(journal, "utf8")).installer) {',
    '    throw new Error("Cannot verify the Agentkit archive recovery installer.");',
    '  }',
    `  args.splice(0, 1, previous);`,
    `  args.push("--recover-archive", ${JSON.stringify(repo)});`,
    '}',
    `const result = spawnSync(process.execPath, args, { cwd: ${JSON.stringify(dirname(repo))}, stdio: "inherit", windowsHide: true });`,
    'if (result.error) throw result.error;',
    'process.exitCode = result.status ?? 1;',
    "",
  ].join("\n");
}

export function syncUpdateSchedule(files: InstallerFiles, paths: InstallPaths, enabled: boolean,
  platform: NodeJS.Platform = process.platform, command: Command = run): void {
  const recordPath = join(paths.state, updateRecord);
  const previous = readJson(recordPath);
  const repo = resolved(paths.repo);
  if (!enabled && previous.repo !== repo) return;
  if (present(recordPath) && previous.repo !== repo) {
    throw new Error("Automatic updates are already configured for another Agentkit installation.");
  }
  const job = updateJob(paths);
  const preload = join(paths.state, "update-environment.cjs");
  const launcher = join(paths.state, "update-launcher.cjs");
  const entry = join(repo, "hooks", "runtime", "install.mjs");
  const archive = enabled && isArchiveInstall(repo);
  if (archive && (within(resolved(paths.state), repo) || within(resolved(paths.state), archiveBackup(repo)))) {
    throw new Error("Agentkit archive update state must be outside the installation");
  }
  const candidate = executable("node");
  const node = candidate && resolved(candidate) === resolved(process.execPath) ? candidate : process.execPath;
  const kiroAgents = process.env.KIRO_AGENT_CONFIG_DIR;
  const environment = {
    PATH: searchPath({ executable: node }),
    CODEX_HOME: paths.codex, CLAUDE_CONFIG_DIR: paths.claude,
    XDG_CONFIG_HOME: paths.config, XDG_STATE_HOME: dirname(paths.state), XDG_DATA_HOME: dirname(paths.data),
    ...(paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {}),
    ...(kiroAgents !== undefined ? { KIRO_AGENT_CONFIG_DIR: resolve(kiroAgents) } : {}),
  };
  const target = archive ? [launcher] : [entry, "--run-auto-update"];
  const program = platform === "win32" ? [node, "--require", preload, ...target] : [node, ...target];
  const wanted = { repo, enabled: true, platform, time: "04:00", config: {}, environment, program };
  if (enabled && isDeepStrictEqual(previous, wanted)) return;
  if (files.dryRun) {
    console.log(enabled ? "Schedule daily Agentkit updates at 04:00." : "Disable scheduled Agentkit updates.");
    return;
  }

  const previousConfig = previous.environment;
  if (previous.repo === repo && typeof previous.platform === "string") {
    const oldPaths = previousConfig && typeof previousConfig === "object"
      && "XDG_CONFIG_HOME" in previousConfig && typeof previousConfig.XDG_CONFIG_HOME === "string"
      ? { ...paths, config: previousConfig.XDG_CONFIG_HOME } : paths;
    files.writeStateJson(updateRecord, { ...previous, enabled: false });
    unregisterUpdate(files, oldPaths, previous.platform, command, job);
    if (previous.platform === "win32" && present(preload)) files.removeFile(preload);
    if (Array.isArray(previous.program) && previous.program.includes(launcher) && present(launcher)) files.removeFile(launcher);
    files.removeFile(recordPath);
  }
  if (!enabled) return;

  const pendingFiles = [...(platform === "win32" ? [preload] : scheduleFiles(paths, platform, job)), ...(archive ? [launcher] : [])];
  const occupied = pendingFiles.find(present);
  if (occupied) throw new Error(`Refusing to replace an existing scheduler file: ${occupied}`);
  if (platform === "win32") files.writeText(preload, `Object.assign(process.env, ${JSON.stringify(environment)});\n`);
  if (archive) files.writeText(launcher, archiveLauncher(repo, paths.state));
  try {
    register(files, paths, wanted, command, job);
  } catch (error) {
    if (platform === "win32") files.removeFile(preload);
    else if (platform === "darwin") removeScheduleFiles(files, paths, platform, job);
    else unregister(files, paths, platform, command, job);
    if (archive) files.removeFile(launcher);
    throw error;
  }
  files.writeStateJson(updateRecord, wanted);
  console.log("Scheduled daily Agentkit updates at 04:00.");
}
