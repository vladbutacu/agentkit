import { executable, isWindowsExecutable, splitCommand } from "../../hooks/runtime/process.mts";
import { errorText } from "../../hooks/runtime/value.mts";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type InstallerFiles, type JsonObject, isLink, present, readJson, readText, resolved, within } from "./files.mts";
import { run } from "./installer-commands.mts";
import type { InstallPaths } from "./paths.mts";
import type { DreamSelection } from "./choices.mts";

const vaultJob = {
  label: "io.github.vladbutacu.agentkit.vault-dream", unit: "agentkit-vault-dream", task: "agentkit vault dream",
  description: "agentkit vault dream", timerDescription: "Nightly agentkit vault dream",
  log: "dream-scheduler.log", replaceWindowsTask: true,
};
const featureScripts = (paths: InstallPaths) => join(paths.repo, "features", "obsidian", "scripts");

export type Command = typeof run;
type Schedule = JsonObject & {
  platform: NodeJS.Platform; time: string; config: JsonObject; program: string[]; environment?: Record<string, string>;
};
export type Job = typeof vaultJob;

export function throwRegistrationFailure(error: unknown, subject: string, cleanup: (() => void)[]): never {
  const failures: unknown[] = [];
  for (const action of cleanup) {
    try {
      action();
    } catch (cleanupError) {
      failures.push(cleanupError);
    }
  }
  if (failures.length) {
    throw new AggregateError([error, ...failures], `${subject} registration failed: ${errorText(error)}. `
      + `Cleanup also failed: ${failures.map(errorText).join("; ")}`);
  }
  throw error;
}

export function availableRunners(paths: InstallPaths): Record<string, string> {
  const binaries = readJson(join(featureScripts(paths), "runner-binaries.json"));
  return Object.fromEntries(Object.entries(binaries).flatMap(([name, binary]) => {
    const path = typeof binary === "string" ? executable(binary) : undefined;
    return path ? [[name, path]] : [];
  }));
}

export function assertVaultScheduleOwnership(paths: InstallPaths): void {
  const previous = readJson(join(paths.state, "dream-schedule.json"));
  const owner = typeof previous.repo === "string" ? previous.repo :
    Array.isArray(previous.program) && typeof previous.program[1] === "string"
      ? resolve(dirname(previous.program[1]), "../../..") : undefined;
  if (previous.platform !== undefined && owner !== resolved(paths.repo)) {
    throw new Error("The vault dream is scheduled by another Agentkit installation.");
  }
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

export function searchPath(config: JsonObject): string {
  const first = typeof config.executable === "string" ? [dirname(config.executable)] : [];
  return [...new Set([...first, ...(process.env.PATH ?? "").split(delimiter)])].join(delimiter);
}

function labelPath(paths: InstallPaths, job: Job): string {
  return join(paths.home, "Library", "LaunchAgents", `${job.label}.plist`);
}

export function guiSession(): string {
  return `gui/${process.getuid?.() ?? 0}`;
}

export function scheduleFiles(paths: InstallPaths, platform: string, job: Job): string[] {
  if (platform === "darwin") return [labelPath(paths, job)];
  if (platform === "win32") return [];
  const units = join(paths.config, "systemd", "user");
  return ["service", "timer"].map((suffix) => join(units, `${job.unit}.${suffix}`));
}

export function register(files: InstallerFiles, paths: InstallPaths, platform: string, time: string, program: string[],
  environment: Record<string, string>, command: Command, job: Job): void {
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
    files.writeText(join(units, `${job.unit}.timer`), `[Unit]\nDescription=${job.timerDescription}\n\n[Timer]\n`
      + `OnCalendar=*-*-* ${time}:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`);
    command("systemctl", ["--user", "daemon-reload"]);
    command("systemctl", ["--user", "enable", "--now", `${job.unit}.timer`]);
  }
}

export function removeScheduleFiles(files: InstallerFiles, paths: InstallPaths, platform: string, job: Job): void {
  for (const path of scheduleFiles(paths, platform, job)) {
    if (present(path)) files.removeFile(path);
  }
}

export function absentScheduledJob(platform: string, command: Command, job: Job): boolean {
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

function unregisterCommand(platform: string, job: Job): [string, string[]] {
  if (platform === "darwin") return ["launchctl", ["bootout", `${guiSession()}/${job.label}`]];
  if (platform === "win32") return ["schtasks", ["/Delete", "/F", "/TN", job.task]];
  return ["systemctl", ["--user", "disable", "--now", `${job.unit}.timer`]];
}

export function unregister(files: InstallerFiles, paths: InstallPaths, platform: string, command: Command, job: Job): void {
  try {
    command(...unregisterCommand(platform, job));
  } catch (error) {
    if (!absentScheduledJob(platform, command, job)) throw error;
  };
  removeScheduleFiles(files, paths, platform, job);
  if (platform !== "darwin" && platform !== "win32") command("systemctl", ["--user", "daemon-reload"]);
}

export function syncVaultSchedule(files: InstallerFiles, paths: InstallPaths, dream: DreamSelection,
  platform: NodeJS.Platform = process.platform, command: Command = run): { record: Schedule | null; runner: JsonObject | null } | undefined {
  const recordPath = join(paths.state, "dream-schedule.json");
  const previous = readJson(recordPath);
  assertVaultScheduleOwnership(paths);
  const runner = join(paths.state, "dream-runner.json");
  let wanted: Schedule | undefined;
  if (dream.runner !== "none") {
    const time = dream.time;
    if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("Dream time must be HH:MM.");
    // process.execPath is the versioned Homebrew Cellar path, which an upgrade deletes; the PATH link survives it.
    const candidate = executable("node");
    const node = candidate && resolved(candidate) === resolved(process.execPath) ? candidate : process.execPath;
    wanted = { repo: resolved(paths.repo), platform, time, config: runnerConfig(dream, paths, platform),
      program: [node, join(featureScripts(paths), "vault-dream.mjs"), "run", "--config", runner] };
  }
  const previousPlatform = previous.platform;
  if (isDeepStrictEqual(previous, wanted ?? {}) && (wanted || !existsSync(runner))) return;
  if (files.dryRun) {
    console.log(`Schedule the vault dream: ${wanted ? JSON.stringify(wanted) : "none"}`);
    return;
  }
  if (typeof previousPlatform === "string") unregister(files, paths, previousPlatform, command, vaultJob);
  if (existsSync(recordPath)) files.removeFile(recordPath);
  if (!wanted) {
    if (existsSync(runner)) files.removeFile(runner);
    return { record: null, runner: null };
  }
  files.writeStateJson("dream-runner.json", wanted.config);
  try {
    register(files, paths, wanted.platform, wanted.time, wanted.program, { PATH: searchPath(wanted.config) }, command, vaultJob);
    files.writeStateJson("dream-schedule.json", wanted);
  } catch (error) {
    throwRegistrationFailure(error, "Vault dream schedule", [
      () => unregister(files, paths, wanted.platform, command, vaultJob),
      () => { if (existsSync(recordPath)) files.removeFile(recordPath); },
      () => files.removeFile(runner),
    ]);
  }
  console.log(`Scheduled the vault dream daily at ${wanted.time} with ${dream.runner}`);
  return { record: wanted, runner: wanted.config };
}
