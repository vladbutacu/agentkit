import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  childList, ensureChildObject, formerRules, removeProseFile, rulesPath, syncProseFile,
} from "../../host-settings.mts";
import { InstallerFiles, present, readJson, resolved, within } from "../../files.mts";
import { isRecord } from "../../../../hooks/runtime/value.mts";
import { kiroAgentFile, kiroAgentRoot } from "../../subagents.mts";
import type { InstallPaths } from "../../paths.mts";

const portable = (path: string) => path.replaceAll("\\", "/");

function managed(path: string, paths: InstallPaths): boolean {
  const full = resolved(path.replace(/^~(?=$|[/\\])/, paths.home));
  return [paths.repo, join(paths.data, "plugins")].some((root) => within(full, resolved(root)));
}

export function syncKiroAgent(writer: InstallerFiles, paths: InstallPaths, remove = false): void {
  const path = kiroAgentFile(paths);
  const hostRoot = kiroAgentRoot(paths);
  writer.validateNativePath(path, hostRoot);
  const current = "file://" + portable(rulesPath(paths));
  const former = "file://" + portable(formerRules(paths));
  if (remove) {
    if (existsSync(path)) {
      const existing = readJson(path);
      if (existing.name === "agentkit" && Array.isArray(existing.resources) &&
          existing.resources.some((resource: unknown) => resource === current || resource === former)) writer.removeFile(path, hostRoot);
    }
    return;
  }
  if (!existsSync(path)) {
    writer.writeJson(path, {
      name: "agentkit", description: "Kiro CLI agent for agentkit: shared instructions and skills",
      resources: [current, "file://.kiro/steering/**/*.md", "skill://~/.kiro/skills/*/SKILL.md"],
      tools: ["*"], allowedTools: [], includeMcpJson: true,
    }, hostRoot);
    return;
  }
  const config = readJson(path);
  if (Array.isArray(config.resources) && config.resources.includes(former)) {
    writer.writeJson(path, { ...config, resources: config.resources.map((item: unknown) => item === former ? current : item) }, hostRoot);
  }
}

export function syncKiroProse(writer: InstallerFiles, paths: InstallPaths, remove = false): void {
  const file = join(paths.home, ".kiro", "steering", "agentkit-prose.md");
  if (remove) removeProseFile(writer, file);
  else syncProseFile(writer, paths, file);
}

export function syncKiroCliProfileProse(writer: InstallerFiles, paths: InstallPaths, remove = false): void {
  const profile = paths.kiroCliProfile;
  if (!profile) return;
  const scoped = new InstallerFiles(profile, paths.repo, paths.state, paths.data, writer.dryRun);
  const rule = join(profile, "steering", "agentkit-prose.md");
  const writing = join(profile, "skills", "writing");
  if (remove) {
    removeProseFile(scoped, rule, rulesPath(paths));
    scoped.removeOwned(writing);
    return;
  }
  const source = join(paths.repo, "skills", "writing");
  if (!existsSync(join(source, "SKILL.md"))) return;
  if (present(writing) && !scoped.owned(writing)) {
    console.log(`PENDING: Keeping unmanaged writing skill at ${writing}`);
    return;
  }
  if (syncProseFile(scoped, paths, rule)) scoped.syncManagedTarget(writing, source);
}

export function syncCrew(writer: InstallerFiles, paths: InstallPaths, roots: string[], remove = false): void {
  const config = join(paths.tools.crew, "config.json");
  if (remove && !existsSync(config)) return;
  const settings = readJson(config);
  if (remove && !isRecord(settings.skills)) return;
  const crew = ensureChildObject(settings, "skills");
  const current = new Set(roots.map(resolved));
  const existing = childList(crew.extra_paths, "skills.extra_paths")
    .filter((path) => typeof path !== "string" || !managed(path, paths) || current.has(resolved(path)));
  for (const root of roots) {
    if (!existing.some((path) => typeof path === "string" && resolved(path) === resolved(root))) existing.push(root);
  }
  crew.extra_paths = existing;
  writer.writeJson(config, settings);
  if (!remove) console.log("Crew: external skill roots configured; native projections and specialist scopes preserved");
}
