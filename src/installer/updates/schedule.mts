import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { executable } from "../../../hooks/runtime/process.mts";
import { archiveBackup, archiveJournal, isArchiveInstall } from "./archive-update.mts";
import { type InstallerFiles, isLink, present, readJson, readText, resolved, within } from "../files.mts";
import { run } from "../installer-commands.mts";
import { profileEnvironment, type InstallPaths } from "../paths.mts";
import { absentScheduledJob, guiSession, register, removeScheduleFiles, scheduleFiles, searchPath,
  throwRegistrationFailure, unregister, type Command, type Job } from "../schedule.mts";

const updateRecord = "update-schedule.json";

export function updateScheduleChoice(paths: InstallPaths): boolean | undefined {
  const current = readJson(join(paths.state, updateRecord));
  if (current.repo !== resolved(paths.repo) || typeof current.enabled !== "boolean") return undefined;
  return current.enabled;
}

export function updateScheduleEnabled(paths: InstallPaths): boolean {
  return updateScheduleChoice(paths) === true;
}

function updateJob(paths: InstallPaths): Job {
  const id = createHash("sha256").update(paths.state).digest("hex").slice(0, 16);
  return {
    label: `io.github.vladbutacu.agentkit.update.${id}`, unit: `agentkit-update-${id}`, task: `agentkit update ${id}`,
    description: "Agentkit release update", timerDescription: "Daily Agentkit release update",
    log: "update-scheduler.log", replaceWindowsTask: false,
  };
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
    '      realpathSync(previous) !== previous) {',
    '    throw new Error("Cannot verify the Agentkit archive recovery installer.");',
    '  }',
    '  const recovery = JSON.parse(readFileSync(journal, "utf8"));',
    '  if (!recovery || typeof recovery !== "object" || typeof recovery.installer !== "string" ||',
    '      !/^[a-f0-9]{64}$/.test(recovery.installer) ||',
    '      createHash("sha256").update(readFileSync(previous)).digest("hex") !== recovery.installer) {',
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
    CODEX_HOME: paths.tools.codex, CLAUDE_CONFIG_DIR: paths.tools.claude, ...profileEnvironment(paths),
    XDG_CONFIG_HOME: paths.config, XDG_STATE_HOME: dirname(paths.state), XDG_DATA_HOME: dirname(paths.data),
    ...(paths.kiroCliProfile ? { KIRO_HOME: paths.kiroCliProfile } : {}),
    ...(kiroAgents !== undefined ? { KIRO_AGENT_CONFIG_DIR: resolve(kiroAgents) } : {}),
  };
  const target = archive ? [launcher] : [entry, "--run-auto-update"];
  const program = platform === "win32" ? [node, "--require", preload, ...target] : [node, ...target];
  const wanted = { repo, enabled: true, platform, time: "04:00", config: {}, environment, program };
  if (enabled && isDeepStrictEqual(previous, wanted)) {
    const launcherOwned = Array.isArray(previous.program) && previous.program.includes(launcher);
    if (archive && launcherOwned) {
      const expected = archiveLauncher(repo, paths.state);
      if (present(launcher) && isLink(launcher)) throw new Error(`Refusing to rewrite symlinked archive recovery launcher: ${launcher}`);
      if (!present(launcher) || readText(launcher) !== expected) files.writeText(launcher, expected);
    }
    return;
  }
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
    unregister(files, oldPaths, previous.platform, command, job);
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
  let registered = false;
  try {
    register(files, paths, wanted.platform, wanted.time, wanted.program, environment, command, job);
    registered = true;
    files.writeStateJson(updateRecord, wanted);
  } catch (error) {
    const cleanup = platform === "win32" && !registered ? [] : [() => unregister(files, paths, platform, command, job)];
    if (platform === "win32") cleanup.push(() => files.removeFile(preload));
    else cleanup.push(() => removeScheduleFiles(files, paths, platform, job));
    if (platform !== "darwin" && platform !== "win32") {
      cleanup.push(() => command("systemctl", ["--user", "daemon-reload"]));
    }
    if (archive) cleanup.push(() => files.removeFile(launcher));
    throwRegistrationFailure(error, "Update schedule", cleanup);
  }
  console.log("Scheduled daily Agentkit updates at 04:00.");
}
