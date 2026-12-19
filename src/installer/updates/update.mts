import { spawnSync } from "node:child_process";
import {
  mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { acquireWriterLock } from "./writer-lock.mts";
import { updateArchive, type ArchiveSource } from "./archive-update.mts";
import { compareVersions, version } from "./releases.mts";
import type { profileEnvironment, Tool } from "../paths.mts";
import { withCleanup } from "../../../hooks/runtime/value.mts";
import { installerDependencyManifest, parseInstallerDependencies } from "./runtime-manifest.mts";
export type ReviewedUpdate = {
  version: string;
  beforeApply: () => Promise<void>;
  afterRefresh: () => Promise<void>;
};

type UpdateOptions = {
  reviewed?: ReviewedUpdate;
  state?: string; tools?: readonly Tool[]; archiveSource?: ArchiveSource; profiles?: ReturnType<typeof profileEnvironment>;
} & ({ automatic: true; state: string; loadTools: () => readonly Tool[] }
  | { automatic?: false; loadTools?: never });
const entry = "hooks/runtime/install.mjs";

export function supportsNode(required: string): boolean {
  const target = version(required);
  const current = version(process.versions.node);
  return !!target && !!current && current[0] === target[0] && compareVersions(current, target) >= 0;
}

function checkAutomaticInstaller(tag: string, installer: string, required: string,
  dependencies: readonly { file: string; contents: string }[]): void {
  const stage = mkdtempSync(join(realpathSync(tmpdir()), "agentkit-upgrade-check-"));
  withCleanup(`automatic installer check at ${stage}`, () => {
    const stagedEntry = join(stage, entry);
    mkdirSync(dirname(stagedEntry), { recursive: true });
    writeFileSync(stagedEntry, installer);
    for (const { file, contents } of dependencies) {
      const target = join(stage, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, contents);
    }
    writeFileSync(join(stage, ".node-version"), required + "\n");
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const check = spawnSync(process.execPath, [
      "--permission", `--allow-fs-read=${stage}`, stagedEntry, "--help",
    ], { cwd: stage, env, encoding: "utf8", timeout: 30_000, windowsHide: true });
    if (check.error || check.status !== 0) {
      throw new Error(`${tag} installer could not start: ${check.error?.message ?? check.stderr.trim()}`);
    }
    const options = /^Options: (.*)$/m.exec(check.stdout)?.[1]?.trim().split(/\s+/) ?? [];
    for (const flag of ["--refresh-native", "--run-auto-update"]) {
      if (!options.includes(flag)) throw new Error(`${tag} installer does not support ${flag}`);
    }
  }, () => rmSync(stage, { recursive: true, force: true }));
}

export async function update(repo: string, options: UpdateOptions = {}): Promise<number> {
  const { automatic, state, tools } = options;
  const environment = options.profiles ? { ...process.env, ...options.profiles } : undefined;
  if (automatic && !state) throw new Error("Automatic updates require installer state");
  if (options.reviewed && (!automatic || !version(options.reviewed.version))) throw new Error("Invalid reviewed Agentkit update.");
  const lock = state ? acquireWriterLock(state) : undefined;
  if (state && !lock) {
    if (options.reviewed) throw new Error("An Agentkit change is already running.");
    console.log("An Agentkit update is already running");
    return 0;
  }
  let updateFailure: unknown;
  const rememberStatus = (status: number) => {
    if (status !== 0) updateFailure = new Error(`Agentkit update command exited with status ${status}`);
    return status;
  };
  try {
    const selectedTools: readonly Tool[] = automatic ? options.loadTools() : tools ?? [];
    if (!state || !lock) throw new Error("Agentkit archive updates require installer state");
    return rememberStatus(await updateArchive(repo, state, {
      ...(options.archiveSource ? { source: options.archiveSource } : {}),
      ...(selectedTools.length ? { tools: selectedTools } : {}),
      ...(automatic && !options.reviewed ? { requireTools: true } : {}),
      ...(options.reviewed ? { target: options.reviewed.version, beforeApply: options.reviewed.beforeApply,
        afterRefresh: options.reviewed.afterRefresh } : {}),
      validate(folder, tag) {
        const required = readFileSync(join(folder, ".node-version"), "utf8").trim();
        if (!supportsNode(required)) throw new Error(`${tag} requires Node.js ${required} or a newer release in the same major version`);
        const manifest = readFileSync(join(folder, installerDependencyManifest), "utf8");
        const dependencies = parseInstallerDependencies(manifest).map((file) => ({
          file, contents: readFileSync(join(folder, file), "utf8"),
        }));
        checkAutomaticInstaller(tag, readFileSync(join(folder, entry), "utf8"), required, dependencies);
      },
      refresh(savedTools) {
        const refreshTools = savedTools ?? selectedTools;
        if (options.reviewed && refreshTools.length === 0) return 0;
        const args = ["--import", lock.preload, join(repo, entry), "--refresh-native"];
        if (refreshTools.length) args.push("--tools", refreshTools.join(","));
        const result = spawnSync(process.execPath, args, {
          ...(environment ? { env: environment } : {}),
          cwd: repo, stdio: automatic ? ["ignore", "inherit", "inherit"] : "inherit", windowsHide: true,
        });
        if (result.error) throw result.error;
        return result.status ?? 1;
      },
    }));
  } catch (error) {
    updateFailure = error;
    throw error;
  // V8 reports an unreachable continuation after this try, because every path returns or throws.
  /* node:coverage ignore next */
  } finally {
    try {
      lock?.release();
    } catch (cleanupError) {
      const message = `Could not release Agentkit update lock at ${lock?.path}`;
      if (updateFailure !== undefined) throw new AggregateError([updateFailure, cleanupError], message);
      throw new Error(message, { cause: cleanupError });
    }
  }
}
