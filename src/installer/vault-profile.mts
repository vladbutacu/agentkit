import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { InstallerFiles, ReportableError, present, readTargetSource, resolved } from "./files.mts";
import { installPaths, isTool, type InstallPaths, type Tool } from "./paths.mts";
import { readJson } from "./files.mts";
import { availableRunners, syncVaultSchedule } from "./schedule.mts";
import { instructionFiles, rulesPath } from "./host-settings.mts";
import { readText } from "./files.mts";
import { persistDream, validateDream, type DreamAnswer, type DreamSelection } from "./choices.mts";
import { renderInstructions, syncInstructions } from "./instructions.mts";
import { formerRules } from "./host-settings.mts";
import { withVaultRollback } from "./vault-rollback.mts";
import { isRecord } from "../../hooks/runtime/value.mts";

type VaultProfiles = Partial<Record<Tool, boolean>>;

function record(path: string): Record<string, unknown> {
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024) return {};
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}

function safeJson(path: string): Record<string, unknown> {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return {};
  if (stat.isSymbolicLink()) throw new Error(`Refusing to rewrite symlinked native configuration: ${path}`);
  if (!stat.isFile() || stat.size > 1024 * 1024) {
    throw new Error(`Unsupported Agent settings file: ${path}`);
  }
  let value: unknown;
  try { value = JSON.parse(readFileSync(path, "utf8")); }
  catch (error) { throw new Error(`Could not read Agent settings file: ${path}`, { cause: error }); }
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid Agent settings file: ${path}`);
  return value as Record<string, unknown>;
}

export function readVaultProfiles(state: string, selected: readonly Tool[], legacyFeatures: readonly string[], evidence: VaultProfiles = {}): VaultProfiles {
  const path = join(state, "vault-profiles.json");
  const saved = existsSync(path) ? record(path).tools : undefined;
  const existing = saved !== null && typeof saved === "object" ? saved as Record<string, unknown> : {};
  const enabled = legacyFeatures.includes("obsidian");
  const profiles: VaultProfiles = Object.fromEntries(Object.entries(existing).filter(([tool, value]) => isTool(tool) && typeof value === "boolean"));
  for (const tool of selected) if (profiles[tool] === undefined) profiles[tool] = evidence[tool] ?? enabled;
  return profiles;
}

export function exclusiveVaultProfiles(profiles: VaultProfiles, selected: ReadonlySet<Tool>, preferred: unknown): VaultProfiles {
  const enabled = Object.keys(profiles).filter(isTool).filter(tool => profiles[tool] === true);
  const owner = enabled.find(tool => !selected.has(tool))
    ?? (isTool(preferred) && profiles[preferred] ? preferred : enabled[0]);
  const next = { ...profiles };
  for (const tool of selected) next[tool] = tool === owner;
  return next;
}

export function vaultOwnerConflict(profiles: VaultProfiles, requested: Tool): string | undefined {
  const owner = Object.keys(profiles).find(tool => isTool(tool) && tool !== requested && profiles[tool] === true);
  return owner ? `Vault is already enabled in ${owner}. Turn it off there before enabling it here.` : undefined;
}

export function vaultEvidence(paths: InstallPaths, selected: readonly Tool[]): VaultProfiles {
  const evidence: VaultProfiles = {};
  const source = join(paths.repo, "features/obsidian/vault");
  for (const tool of selected) if (resolved(readTargetSource(join(paths.tools[tool], "skills", "vault")) ?? "") === resolved(source)) evidence[tool] = true;
  if (selected.includes("crew")) {
    const crewSkills = safeJson(join(paths.tools.crew, "config.json")).skills;
    const crewRoots = crewSkills !== null && typeof crewSkills === "object" && !Array.isArray(crewSkills)
      ? (crewSkills as Record<string, unknown>).extra_paths : undefined;
    if (Array.isArray(crewRoots) && crewRoots.some((root) => typeof root === "string" && resolved(root) === resolved(join(paths.repo, "features/obsidian")))) {
      evidence.crew = true;
    }
  }
  if (selected.includes("claude")) {
    const overrides = safeJson(join(paths.tools.claude, "settings.json")).skillOverrides;
    if (overrides !== null && typeof overrides === "object" && !Array.isArray(overrides) &&
        (overrides as Record<string, unknown>).vault === "off") evidence.claude = false;
  }
  return evidence;
}

export function assertVaultToolRemovalSafe(paths: InstallPaths, tool: Tool): void {
  const schedule = readJson(join(paths.state, "dream-schedule.json"));
  const runner = isRecord(schedule.config) && typeof schedule.config.runner === "string" ? schedule.config.runner : "none";
  const delivery = readJson(join(paths.state, "delivery.json")).resolved;
  const enrolled = delivery !== null && typeof delivery === "object" ? Object.keys(delivery).filter(isTool) : [];
  const savedPlugins = readJson(join(paths.state, "plugins.json")).selected;
  const legacyPlugins = Array.isArray(savedPlugins) ? savedPlugins.filter((value): value is string => typeof value === "string") : [];
  const profiles = readVaultProfiles(paths.state, enrolled, legacyPlugins, vaultEvidence(paths, enrolled));
  if (runner === tool || runner !== "none" && profiles[tool] === true && !Object.entries(profiles).some(([host, enabled]) => host !== tool && enabled)) {
    throw new Error("This removal affects the active Vault dream. Disable Vault and stop or move the dream first.");
  }
}

export function saveVaultProfiles(writer: InstallerFiles, state: string, profiles: VaultProfiles): void {
  writer.writeStateJson("vault-profiles.json", { version: 1, tools: profiles });
}

export const vaultInstruction = "When `AGENTS.local.md` names a knowledge vault, check it with the vault skill's `vault-recall` reference first for questions about past decisions, earlier findings or how something was set up, and before researching from scratch. Use `vault-capture` only when asked to save something.";

/** The dream runner in effect: the schedule record when it exists, otherwise the saved dream choice. */
function scheduledRunner(paths: InstallPaths): string {
  const schedule = readJson(join(paths.state, "dream-schedule.json"));
  if (isRecord(schedule.config) && typeof schedule.config.runner === "string") return schedule.config.runner;
  const saved = readJson(join(paths.state, "dream.json")).runner;
  return typeof saved === "string" && saved ? saved : "none";
}

/** Rethrows a validation message so Control can show it. */
function reportable<T>(check: () => T): T {
  try { return check(); } catch (error) { throw new ReportableError((error as Error).message); }
}

export function withVaultInstruction(instructions: Map<string, string>, paths: InstallPaths, profiles: VaultProfiles): Map<string, string> {
  const result = new Map(instructions);
  const directive = vaultInstruction;
  for (const [tool, path] of [["codex", join(paths.tools.codex, "AGENTS.md")], ["claude", join(paths.tools.claude, "CLAUDE.md")],
    ["vibe", join(paths.tools.vibe, "AGENTS.md")], ["freehand", join(paths.tools.freehand, "AGENTS.md")], ["pi", join(paths.tools.pi, "AGENTS.md")]] as const) {
    if (!profiles[tool] || !result.has(path)) continue;
    result.set(path, `${result.get(path)}\n\n${directive}`);
  }
  return result;
}

/** The dream as it runs now, read from its schedule record, so a failed change can put it back. */
function previousDream(paths: InstallPaths, saved: DreamAnswer, runner: string, available: Record<string, string>): DreamSelection {
  const schedule = readJson(join(paths.state, "dream-schedule.json"));
  const config = schedule.config !== null && typeof schedule.config === "object" ? schedule.config as Record<string, unknown> : {};
  return validateDream({
    ...saved, runner,
    time: typeof schedule.time === "string" ? schedule.time : saved.time,
    model: typeof config.model === "string" || config.model === null ? config.model : saved.model,
    command: typeof config.command === "string" ? config.command : saved.command,
  }, available);
}

function applyAdditionalVaultChoice(paths: InstallPaths, choice: { tool: Tool; enabled: boolean; dream?: "none" | "codex" | "claude" }) {
  const delivery = readJson(join(paths.state, "delivery.json")).resolved;
  const enrolled = delivery !== null && typeof delivery === "object" ? Object.keys(delivery).filter(isTool) : [];
  const savedPlugins = readJson(join(paths.state, "plugins.json")).selected;
  const legacyPlugins = Array.isArray(savedPlugins) ? savedPlugins.filter((value): value is string => typeof value === "string") : [];
  const profiles = readVaultProfiles(paths.state, enrolled, legacyPlugins, vaultEvidence(paths, enrolled));
  const conflict = choice.enabled ? vaultOwnerConflict(profiles, choice.tool) : undefined;
  if (conflict) throw new ReportableError(conflict);
  const next = { ...profiles, [choice.tool]: choice.enabled };
  const currentRunner = scheduledRunner(paths);
  const stopDream = !choice.enabled && !Object.values(next).some(Boolean) && currentRunner !== "none";
  if (stopDream && choice.dream !== "none") throw new ReportableError("Choose to stop the nightly Vault dream before disabling the last Vault integration.");
  const writer = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
  const profilePath = join(paths.state, "vault-profiles.json");
  const crew = choice.tool === "crew";
  const root = join(paths.tools[choice.tool], "skills");
  const target = join(root, "vault");
  const source = join(paths.repo, "features/obsidian/vault");
  const configPath = join(paths.tools.crew, "config.json");
  const config = crew ? safeJson(configPath) : {};
  const skillSettings = config.skills;
  if (crew && skillSettings !== undefined && !isRecord(skillSettings)) throw new Error("Crew skill settings are not a JSON object.");
  if (crew) writer.validateNativeParent(configPath, paths.tools.crew);
  const crewConfig = crew ? config : undefined;
  const savedRoots = crew && isRecord(crewConfig?.skills) ? crewConfig.skills.extra_paths : undefined;
  if (crew && savedRoots !== undefined && !Array.isArray(savedRoots)) throw new Error("Crew skills.extra_paths must be an array.");
  const roots = Array.isArray(savedRoots) ? [...savedRoots] : [];
  const expectedRoot = join(paths.repo, "features/obsidian");
  const nextRoots = roots.filter((item) => typeof item !== "string" || resolved(item) !== resolved(expectedRoot));
  if (choice.enabled) nextRoots.push(expectedRoot);
  if (crew) {
    const skills = isRecord(config.skills) ? config.skills : {};
    config.skills = { ...skills, extra_paths: nextRoots };
  }
  const host = paths.tools[choice.tool];
  const instructions = choice.tool === "vibe" || choice.tool === "freehand" || choice.tool === "pi" ? join(host, "AGENTS.md") : undefined;
  if (!crew) writer.validateNativeParent(target, paths.tools[choice.tool]);
  if (instructions) writer.validateNativeParent(instructions, host);
  const currentSource = crew ? undefined : readTargetSource(target);
  if (!crew && present(target) && currentSource !== resolved(source)) throw new ReportableError("The Vault skill target is not an owned Agentkit projection.");
  const instructionBase = instructions ? instructionFiles(paths, new Set([choice.tool])).get(instructions) : undefined;
  const kept = readJson(join(paths.state, "instructions.json")).keep;
  const instructionKept = Array.isArray(kept) && instructions !== undefined && kept.includes(instructions);
  const savedDream = readJson(join(paths.state, "dream.json")) as DreamAnswer;
  const validatedDream = stopDream ? validateDream({ runner: "none" }, availableRunners(paths)) : undefined;
  const enabled = choice.enabled;
  return withVaultRollback((rollback) => {
    if (crew) {
      const expected = `${JSON.stringify(config, null, 2)}\n`;
      rollback.write(configPath, expected, () => writer.writeJson(configPath, config, paths.tools.crew));
    } else {
      // Disabling moves the projection aside inside the rollback, so only enabling needs a write.
      rollback.projection(target, enabled, () => writer.syncManagedTarget(target, source));
    }
    if (instructions && instructionBase && !instructionKept) {
      const existing = existsSync(instructions) ? readText(instructions) : undefined;
      const body = enabled ? `${instructionBase}\n\n${vaultInstruction}` : instructionBase;
      const expected = renderInstructions(existing, rulesPath(paths), body, "append");
      if (expected !== undefined) rollback.write(instructions, expected,
        () => syncInstructions(writer, instructions, rulesPath(paths), body, "append", formerRules(paths), host));
    }
    rollback.write(profilePath, `${JSON.stringify({ version: 1, tools: next }, null, 2)}\n`, () => saveVaultProfiles(writer, paths.state, next));
    if (stopDream && validatedDream) {
      const previous = previousDream(paths, savedDream, currentRunner, availableRunners(paths));
      const expectedSchedule = syncVaultSchedule(writer, paths, validatedDream);
      if (expectedSchedule) registerScheduleRecovery(paths, rollback, expectedSchedule, () => syncVaultSchedule(writer, paths, previous));
      rollback.write(join(paths.state, "dream.json"), `${JSON.stringify(validatedDream, null, 2)}\n`, () => persistDream(writer, validatedDream));
    }
    const verified = crew
      ? enabled ? vaultEvidence(paths, ["crew"]).crew === true : vaultEvidence(paths, ["crew"]).crew !== true
      : (enabled ? readTargetSource(target) === resolved(source) : !present(target));
    // Defensive: the state checked here was written a few lines above, so no test can make it differ.
    /* node:coverage ignore next */
    if (!verified) throw new ReportableError("The Vault projection could not be verified.");
    return { tool: choice.tool, enabled, verified, changed: profiles[choice.tool] !== enabled || (crew ? false : currentSource !== (enabled ? resolved(source) : undefined)) };
  });
}

export function registerScheduleRecovery(paths: InstallPaths, rollback: { recover(restore: () => void): void },
  expected: { record: unknown; runner: unknown }, restore: () => void): void {
  const snapshot = (name: string) => {
    const path = join(paths.state, name);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return null;
    if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error("Cannot verify Vault scheduler state.");
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Cannot verify Vault scheduler state.");
    return value;
  };
  rollback.recover(() => {
    let current: unknown;
    try {
      current = { record: snapshot("dream-schedule.json"), runner: snapshot("dream-runner.json") };
    } catch {
      throw new Error("Vault scheduler state changed outside Agentkit.");
    }
    if (!isDeepStrictEqual(current, expected)) throw new Error("Vault scheduler state changed outside Agentkit.");
    restore();
  });
}

export function applyVaultChoice(paths: InstallPaths, choice: { tool: Tool; enabled: boolean; dream?: "none" | "codex" | "claude" }) {
  if (choice.tool !== "codex" && choice.tool !== "claude") return applyAdditionalVaultChoice(paths, choice);
  const delivered = readJson(join(paths.state, "delivery.json")).resolved;
  const enrolled = delivered !== null && typeof delivered === "object" ? Object.keys(delivered).filter(isTool) : [];
  const savedPlugins = readJson(join(paths.state, "plugins.json")).selected;
  const legacyPlugins = Array.isArray(savedPlugins) ? savedPlugins.filter((value): value is string => typeof value === "string") : [];
  const profiles = readVaultProfiles(paths.state, enrolled, legacyPlugins, vaultEvidence(paths, enrolled));
  const conflict = choice.enabled ? vaultOwnerConflict(profiles, choice.tool) : undefined;
  if (conflict) throw new ReportableError(conflict);
  const next = { ...profiles, [choice.tool]: choice.enabled };
  const currentRunner = scheduledRunner(paths);
  const savedDream = readJson(join(paths.state, "dream.json")) as DreamAnswer;
  let dream: DreamAnswer & { runner: string } = { ...savedDream, runner: currentRunner };
  const lastVaultDisabled = !choice.enabled && !Object.values(next).some(Boolean);
  const runnerDisabled = !choice.enabled && currentRunner === choice.tool;
  if (lastVaultDisabled && currentRunner !== "none" || runnerDisabled) {
    if (!choice.dream) throw new ReportableError("Choose a replacement dream runner or stop the Vault dream before disabling the last Vault integration.");
    dream = { ...dream, runner: choice.dream };
  } else if (choice.dream) dream = { ...dream, runner: choice.dream };
  // Stopping the dream drops its saved model, time and command; validation rejects them next to "none".
  if (dream.runner === "none") dream = { runner: "none" };
  const available = availableRunners(paths);
  const runner = dream.runner;
  if ((runner === "codex" || runner === "claude") && next[runner] === false) throw new ReportableError("The selected dream runner cannot use a tool with Vault explicitly disabled.");
  if (runner !== "none" && runner !== "command" && !available[runner]) throw new ReportableError("The selected Vault dream runner is unavailable.");
  const validatedDream = reportable(() => validateDream(dream, available)) as DreamSelection;

  const writer = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
  const root = join(paths.tools[choice.tool], "skills");
  const target = join(root, "vault");
  const source = join(paths.repo, "features/obsidian/vault");
  writer.validateNativeParent(target, paths.tools[choice.tool]);
  const previous = readTargetSource(target);
  if (present(target) && previous !== resolved(source)) throw new ReportableError("The Vault skill target is not an owned Agentkit projection.");
  const profilePath = join(paths.state, "vault-profiles.json");
  const profileStat = lstatSync(profilePath, { throwIfNoEntry: false });
  if (profileStat && (!profileStat.isFile() || profileStat.isSymbolicLink())) throw new Error("Vault profile state is not a regular file.");
  const instructionPath = choice.tool === "codex" ? join(paths.tools.codex, "AGENTS.md") : join(paths.tools.claude, "CLAUDE.md");
  writer.validateNativeParent(instructionPath, paths.tools[choice.tool]);
  const instructionStat = lstatSync(instructionPath, { throwIfNoEntry: false });
  if (instructionStat && (!instructionStat.isFile() || instructionStat.isSymbolicLink() || instructionStat.size > 1024 * 1024)) {
    throw new Error("The tool instruction file must be a regular file under 1 MiB.");
  }
  const claudeSettingsPath = join(paths.tools.claude, "settings.json");
  const claudeSettings = safeJson(claudeSettingsPath);
  const claudeOverrides = claudeSettings.skillOverrides;
  const hasClaudeVaultOverride = claudeOverrides !== null && typeof claudeOverrides === "object" && !Array.isArray(claudeOverrides) &&
    (claudeOverrides as Record<string, unknown>).vault === "off";
  const changed = profiles[choice.tool] !== choice.enabled || (choice.enabled ? previous !== resolved(source) : previous !== undefined);
  const kept = readJson(join(paths.state, "instructions.json")).keep;
  const instructionKept = Array.isArray(kept) && kept.includes(instructionPath);
  const reschedule = Boolean(choice.dream || lastVaultDisabled && currentRunner !== "none" || runnerDisabled);
  return withVaultRollback((rollback) => {
    const dreamPath = join(paths.state, "dream.json");
    const saveDream = () => rollback.write(dreamPath, `${JSON.stringify(validatedDream, null, 2)}\n`, () => persistDream(writer, validatedDream));
    const changeSchedule = () => {
      const previous = previousDream(paths, savedDream, currentRunner, available);
      const expected = syncVaultSchedule(writer, paths, validatedDream);
      if (expected) registerScheduleRecovery(paths, rollback, expected, () => syncVaultSchedule(writer, paths, previous));
      saveDream();
    };
    let scheduleChanged = false;
    if (!choice.enabled && reschedule) {
      changeSchedule();
      scheduleChanged = true;
    }
    // Disabling moves the projection aside inside the rollback, so only enabling needs a write.
    rollback.projection(target, choice.enabled, () => writer.syncManagedTarget(target, source));
    const profileExpected = `${JSON.stringify({ version: 1, tools: next }, null, 2)}\n`;
    rollback.write(profilePath, profileExpected, () => saveVaultProfiles(writer, paths.state, next));
    if (choice.tool === "claude" && choice.enabled && hasClaudeVaultOverride) {
      delete (claudeOverrides as Record<string, unknown>).vault;
      const settingsExpected = `${JSON.stringify(claudeSettings, null, 2)}\n`;
      rollback.write(claudeSettingsPath, settingsExpected, () => writer.writeJson(claudeSettingsPath, claudeSettings, paths.tools.claude));
    }
    const base = choice.tool === "codex" ? readText(rulesPath(paths)) : `@${rulesPath(paths).replaceAll(" ", "\\ ")}`;
    const body = next[choice.tool] ? `${base}\n\n${vaultInstruction}` : base;
    if (!instructionKept) {
      const existing = existsSync(instructionPath) ? readText(instructionPath) : undefined;
      const expected = renderInstructions(existing, rulesPath(paths), body, "append");
      if (expected !== undefined) rollback.write(instructionPath, expected,
        () => syncInstructions(writer, instructionPath, rulesPath(paths), body, "append", formerRules(paths), paths.tools[choice.tool]));
    }
    if (reschedule && !scheduleChanged) {
      changeSchedule();
    } else if (choice.enabled && savedDream.runner === undefined) {
      saveDream();
    }
    const verifiedSource = readTargetSource(target);
    const updatedOverrides = safeJson(claudeSettingsPath).skillOverrides;
    const claudeDisabled = updatedOverrides !== null && typeof updatedOverrides === "object" && !Array.isArray(updatedOverrides) &&
      (updatedOverrides as Record<string, unknown>).vault === "off";
    const verified = (choice.enabled ? verifiedSource === resolved(source) : !present(target)) &&
      !(choice.tool === "claude" && choice.enabled && claudeDisabled);
    // Defensive: the state checked here was written a few lines above, so no test can make it differ.
    /* node:coverage ignore next */
    if (!verified) throw new ReportableError("The Vault projection could not be verified.");
    return { tool: choice.tool, enabled: choice.enabled, verified, changed };
  });
}
