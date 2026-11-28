import { isWindowsExecutable, splitCommand } from "../../hooks/runtime/process.mjs";
import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type InstallerFiles, type JsonObject, readJson } from "./files.mjs";
import { run } from "./git.mjs";
import { executable, type InstallPaths } from "./paths.mjs";

const LABEL = "io.github.vladbutacu.agentkit.vault-dream";
const UNIT = "agentkit-vault-dream";
const TASK = "agentkit vault dream";
const featureScripts = (paths: InstallPaths) => join(paths.repo, "features", "obsidian", "scripts");

export type DreamSelection = { runner: string; time?: string; model?: string | null; command?: string };

type Command = typeof run;
type Schedule = JsonObject & { platform: NodeJS.Platform; time: string; config: JsonObject; program: string[] };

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

function labelPath(paths: InstallPaths): string {
  return join(paths.home, "Library", "LaunchAgents", `${LABEL}.plist`);
}

function guiSession(): string {
  return `gui/${process.getuid?.() ?? 0}`;
}

function register(files: InstallerFiles, paths: InstallPaths, schedule: Schedule, command: Command): void {
  const { platform, time, config, program } = schedule;
  if (platform === "darwin") {
    const [hour, minute] = time.split(":").map(Number);
    const path = labelPath(paths);
    const logs = join(paths.state, "dream-scheduler.log");
    const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const string = (value: string) => `<string>${escape(value)}</string>`;
    files.writeText(path, [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      `  <key>Label</key>${string(LABEL)}`,
      `  <key>ProgramArguments</key><array>${program.map(string).join("")}</array>`,
      `  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>`,
      `  <key>EnvironmentVariables</key><dict><key>PATH</key>${string(searchPath(config))}</dict>`,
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
    command("schtasks", ["/Create", "/F", "/SC", "DAILY", "/ST", time, "/TN", TASK,
      "/TR", program.map(quote).join(" ")]);
  } else {
    const units = join(paths.config, "systemd", "user");
    const quote = (value: string) => JSON.stringify(value.replaceAll("%", "%%"));
    const launch = program.map((part) => quote(part.replaceAll("$", () => "$$"))).join(" ");
    files.writeText(join(units, `${UNIT}.service`), "[Unit]\nDescription=agentkit vault dream\n\n[Service]\nType=oneshot\n"
      + `Environment=${quote(`PATH=${searchPath(config)}`)}\nExecStart=${launch}\n`);
    files.writeText(join(units, `${UNIT}.timer`), "[Unit]\nDescription=Nightly agentkit vault dream\n\n[Timer]\n"
      + `OnCalendar=*-*-* ${time}:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n`);
    command("systemctl", ["--user", "daemon-reload"]);
    command("systemctl", ["--user", "enable", "--now", `${UNIT}.timer`]);
  }
}

function unregister(files: InstallerFiles, paths: InstallPaths, platform: string, command: Command): void {
  const ignoreMissing = (program: string, args: string[]) => {
    try { command(program, args); } catch { /* A previous job may already be gone. */ }
  };
  if (platform === "darwin") {
    ignoreMissing("launchctl", ["bootout", `${guiSession()}/${LABEL}`]);
    const path = labelPath(paths);
    if (existsSync(path)) files.removeFile(path);
  } else if (platform.startsWith("win")) {
    ignoreMissing("schtasks", ["/Delete", "/F", "/TN", TASK]);
  } else {
    ignoreMissing("systemctl", ["--user", "disable", "--now", `${UNIT}.timer`]);
    for (const suffix of ["timer", "service"]) {
      const path = join(paths.config, "systemd", "user", `${UNIT}.${suffix}`);
      if (existsSync(path)) files.removeFile(path);
    }
    ignoreMissing("systemctl", ["--user", "daemon-reload"]);
  }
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
