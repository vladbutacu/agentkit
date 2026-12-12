import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { archiveBackup, checkArchiveForUpdate, isArchiveInstall } from "./updates/archive-update.mts";
import {
  chooseDream, chooseInstructionModes, detectTools, loadManifest, persistDream, persistInstructionModes,
  persistPluginSelection, selectPlugins, validateDream, type DreamAnswer,
} from "./choices.mts";
import { listCodexModels } from "./codex-models.mts";
import { applyDeliveryPreferences, cleanDelivery, installedDeliveryTools, legacySharedSkills, removeDeliveryTool, type Preference } from "./delivery.mts";
import { checkout, installDesloppify, reconcileNativePlugin } from "./dependencies.mts";
import { legacyLauncherReferenced, syncCodexHooks } from "./engineering-wiring.mts";
import { InstallerFiles, present, readJson, readText, resolved, skills, within } from "./files.mts";
import { errorText } from "../../hooks/runtime/value.mts";
import {
  formerRules, instructionFiles, legacyPythonLauncher, localNotes, rulesPath,
} from "./host-settings.mts";
import { syncOpenCode } from "./hosts/opencode/settings.mts";
import { syncClaudeSettings } from "./hosts/claude/settings.mts";
import { installCursor, uninstallCursor } from "./hosts/cursor/installation.mts";
import { foreignInstructions, removeInstructions, syncInstructions, type InstructionMode } from "./instructions.mts";
import { syncFreehandHooks } from "./hosts/freehand/hooks.mts";
import { syncVibeHooks } from "./hosts/vibe/hooks.mts";
import { syncKiloEngineeringHooks } from "./hosts/kilo/hooks.mts";
import { readInstallationInventory } from "../../hooks/telemetry/inventory.mts";
import { installKiro, uninstallKiro } from "./hosts/kiro/installation.mts";
import { syncCrew } from "./hosts/kiro/settings.mts";
import { installPaths, isTool, profileEnvironment, requirePermanentSource, sharedReaders, type InstallPaths, type Tool } from "./paths.mts";
import { queueScheduledControlUpdate } from "./updates/control-update-jobs.mts";
import { checkForUpdate } from "./updates/notice.mts";
import { exactTag } from "./updates/releases.mts";
import { assertVaultScheduleOwnership, availableRunners, syncVaultSchedule } from "./schedule.mts";
import { syncUpdateSchedule, updateScheduleEnabled } from "./updates/schedule.mts";
import { requireAutomaticCheckout, supportsNode, update } from "./updates/update.mts";
import { removeToolAgents, syncAgents } from "./subagents.mts";
import { syncPiExtension } from "./hosts/pi/installation.mts";
import {
  saveCodexSubagentPreferences, selectedCodexSubagentPreferences, validateRequestedCodexSubagentPreferences,
  type CodexSubagentPreferences,
} from "./subagent-preferences.mts";
import { removeVaultHooks } from "./vault-wiring.mts";
import { nextStep } from "./wizard.mts";
import { assertVaultToolRemovalSafe, exclusiveVaultProfiles, readVaultProfiles, saveVaultProfiles, vaultEvidence, withVaultInstruction } from "./vault-profile.mts";
import { applyVaultChoice } from "./vault-profile.mts";
import { acquireWriterLock, joinWriterLock } from "./updates/writer-lock.mts";
import { runVaultJob, vaultJobContext, type InstallerChoice, type VaultChoice } from "../../hooks/runtime/control-jobs.mts";

const defaultRepo = fileURLToPath(new URL("../../", import.meta.url));
const options = {
  help: { type: "boolean", short: "h" }, status: { type: "boolean" }, inventory: { type: "boolean" }, "dry-run": { type: "boolean" },
  uninstall: { type: "boolean" }, update: { type: "boolean" }, "check-update": { type: "boolean" }, tools: { type: "string" },
  "run-control-job": { type: "string" },
  plugins: { type: "string" }, instructions: { type: "string" }, delivery: { type: "string" }, "refresh-native": { type: "boolean" },
  "codex-subagent-model": { type: "string" }, "codex-subagent-effort": { type: "string" },
  "auto-update": { type: "boolean" }, "no-auto-update": { type: "boolean" }, "run-auto-update": { type: "boolean" },
  "update-mode": { type: "string" },
  dream: { type: "string" }, "dream-model": { type: "string" }, "dream-time": { type: "string" },
  "dream-command": { type: "string" },
} as const;

function rejectActionFlags(action: string, flags: readonly (readonly [string, unknown])[]): void {
  const invalid = flags.find(([, value]) => value !== undefined && value !== false);
  if (invalid) throw new Error(`${action} does not accept ${invalid[0]}`);
}

async function withWriterLock<T>(state: string, operation: () => Promise<T> | T, dryRun = false, waitMs = 0): Promise<T> {
  if (dryRun) return operation();
  const inherited = joinWriterLock(state);
  if (inherited) return operation();
  let lock = acquireWriterLock(state);
  // A Control job can start while the previous change is still releasing the lock; wait briefly instead of failing.
  for (const deadline = Date.now() + waitMs; !lock && Date.now() < deadline;) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    lock = acquireWriterLock(state);
  }
  if (!lock) throw new Error("Another Agentkit update or configuration change is running.");
  try { return await operation(); } finally { lock.release(); }
}

async function install(
  paths: InstallPaths, writer: InstallerFiles, selected: Set<Tool>,
  answers: { plugins?: string; mode?: InstructionMode; dream?: DreamAnswer; delivery?: Preference; refreshNative?: boolean; autoUpdate?: boolean;
    codexSubagents?: CodexSubagentPreferences; scoped?: boolean; strictNative?: boolean; newTool?: Tool },
): Promise<void> {
  if (!selected.size) {
    console.log("No supported tool found, so there is nothing to install. Choose tools with --tools.");
    return;
  }
  console.log(`Installing for: ${[...selected].sort().join(", ")}`);
  const skipped = Object.keys(paths.tools).filter((tool) => !selected.has(tool as Tool)).sort();
  if (skipped.length) console.log(`Skipping, not installed or not chosen: ${skipped.join(", ")}`);
  if (existsSync(join(paths.repo, ".git")) && !exactTag(paths.repo)) {
    console.log("WARNING: this tree is not at a release tag; run 'make update' to pin one before wiring skills into your tools");
  }

  const manifest = loadManifest(paths);
  let instructions = instructionFiles(paths, selected);
  const tty = process.stdin.isTTY && !writer.dryRun ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  const prompt = tty ? (question: string) => tty.question(question) : undefined;
  const choices = await (async () => {
    try {
      const defaults = answers.scoped ? "core" : answers.refreshNative && !prompt ? "saved" : undefined;
      const plugins = await selectPlugins(manifest, answers.plugins, writer, prompt, defaults);
      const profileTools = answers.scoped ? [...selected] : [...new Set([...selected, ...installedDeliveryTools(paths)])];
      let profiles = readVaultProfiles(paths.state, profileTools, [...plugins.selected], vaultEvidence(paths, profileTools));
      const previousVaultOwner = Object.keys(profiles).filter(isTool).find(tool => profiles[tool] === true);
      if (answers.newTool) profiles[answers.newTool] = false;
      if (answers.plugins !== undefined) for (const tool of selected) profiles[tool] = plugins.selected.has("obsidian");
      if (!answers.scoped) {
        const schedule = readJson(join(paths.state, "dream-schedule.json")).config;
        const runner = schedule && typeof schedule === "object" && "runner" in schedule ? schedule.runner : undefined;
        const preferred = isTool(answers.dream?.runner) ? answers.dream.runner
          : isTool(runner) ? runner : previousVaultOwner;
        profiles = exclusiveVaultProfiles(profiles, selected, preferred);
      }
      const hasVault = Object.values(profiles).some(Boolean);
      if (answers.dream && answers.dream.runner !== "none" && !hasVault) throw new Error("Dream options require Vault in at least one selected tool.");
      if (answers.dream?.runner === "codex" || answers.dream?.runner === "claude") {
        if (profiles[answers.dream.runner] === false) throw new Error("The nightly Vault dream runner cannot use a tool with Vault explicitly disabled.");
      }
      const modes = await chooseInstructionModes([...instructions.keys()], answers.mode, writer, prompt, dirname);
      const dream = answers.scoped ? undefined : hasVault
        ? await chooseDream(answers.dream, availableRunners(paths), writer, prompt)
        : { runner: "none" as const };
      if ((dream?.runner === "codex" || dream?.runner === "claude") && profiles[dream.runner] !== true) {
        throw new Error("The nightly Vault dream runner must be the tool with Vault enabled.");
      }
      return { plugins, modes, dream, profiles };
    } finally {
      tty?.close();
    }
  })();

  if (answers.autoUpdate === false) syncUpdateSchedule(writer, paths, false);

  const vaultProfiles = choices.profiles;
  const active = Object.entries(manifest).filter(([name]) => choices.plugins.selected.has(name) ||
    name === "obsidian" && Object.values(vaultProfiles).some(Boolean));
  instructions = withVaultInstruction(instructions, paths, vaultProfiles);
  if (!answers.scoped) localNotes(writer, paths);
  const sources: Record<string, string> = {};
  const features: Record<string, string> = {};
  const allPluginSkills: Record<string, string> = {};
  const pluginSkillsByName: Record<string, Record<string, string>> = {};
  const upstreams: Record<string, string> = {};
  const crewRoots = [join(paths.repo, "skills")];
  for (const [name, item] of active) {
    if (item.feature) {
      Object.assign(features, skills(join(paths.repo, item.feature)));
      if (name !== "obsidian" || vaultProfiles.crew) crewRoots.push(join(paths.repo, item.feature));
    }
    if (item.skills || item.opencode || (item.cli && !answers.scoped)) {
      const source = checkout(writer, {
        name, repository: item.repository ?? "", ref: item.ref ?? "HEAD", target: join(paths.data, "plugins", name),
        replaceStaleCache: true, receiptKey: name,
      });
      sources[name] = source;
      if (item.skills) {
        const pluginSkills = skills(join(source, item.skills));
        pluginSkillsByName[name] = pluginSkills;
        Object.assign(allPluginSkills, pluginSkills);
        crewRoots.push(join(source, item.skills));
      }
      if (item.opencode) upstreams[name] = join(source, item.opencode);
    }
  }
  const featureSkillsFor = (tool: Tool) => {
    const available = { ...features };
    if (!vaultProfiles[tool]) delete available.vault;
    return available;
  };
  const ownSkillsFor = (tool: Tool) => ({ ...skills(join(paths.repo, "skills")), ...featureSkillsFor(tool) });
  const { modes, deliveryTools, complete: completeDelivery } =
    applyDeliveryPreferences(writer, paths, selected, answers.delivery, answers.refreshNative, answers.scoped, answers.strictNative);
  const legacy = legacyPythonLauncher(paths);
  if (selected.has("claude")) syncClaudeSettings(writer, paths, ownSkillsFor("claude"), true, modes.claude === "links", Boolean(answers.refreshNative));
  if (deliveryTools.has("codex")) syncCodexHooks(writer, paths, modes.codex === "links", legacy);
  for (const [path, body] of instructions) {
    const hostRoot = dirname(path);
    syncInstructions(writer, path, rulesPath(paths), body, choices.modes.get(path) ?? "keep", formerRules(paths), hostRoot);
  }
  for (const tool of ["codex", "claude"] as const) {
    if (!deliveryTools.has(tool)) continue;
    const fallback: Record<string, string> = {};
    for (const [name, item] of active) {
      if (item.marketplace && item.repository &&
          !reconcileNativePlugin(writer, paths, tool, {
            name,
            repository: item.repository,
            marketplace: item.marketplace,
            policy: answers.refreshNative ? "preserve-disabled" : "install",
          })) {
        Object.assign(fallback, pluginSkillsByName[name] ?? {});
      }
    }
    const base = modes[tool] === "plugin" ? featureSkillsFor(tool) : ownSkillsFor(tool);
    writer.syncManagedTargets(join(paths.tools[tool], "skills"), { ...base, ...fallback });
  }
  if (deliveryTools.has("cursor")) {
    installCursor(writer, paths, { delivery: modes.cursor!, ownSkills: ownSkillsFor("cursor"), featureSkills: featureSkillsFor("cursor"), pluginSkills: allPluginSkills });
  }
  if (deliveryTools.has("kilo")) {
    writer.syncManagedTargets(join(paths.tools.kilo, "skills"), { ...ownSkillsFor("kilo"), ...allPluginSkills });
    syncKiloEngineeringHooks(writer, paths, true);
  }
  installKiro(writer, paths, selected, ownSkillsFor("kiro-cli"), allPluginSkills, crewRoots);
  if (deliveryTools.has("opencode")) {
    writer.syncManagedTargets(join(paths.tools.opencode, "skills"), { ...ownSkillsFor("opencode"), ...allPluginSkills });
    syncOpenCode(writer, paths, upstreams);
  }
  for (const tool of ["vibe", "freehand", "pi"] as const) {
    const base = modes[tool] === "plugin" ? featureSkillsFor(tool) : ownSkillsFor(tool);
    if (deliveryTools.has(tool)) writer.syncManagedTargets(join(paths.tools[tool], "skills"), { ...base, ...allPluginSkills });
  }
  if (deliveryTools.has("pi")) syncPiExtension(writer, paths, modes.pi !== "plugin");
  if (deliveryTools.has("vibe")) syncVibeHooks(writer, paths, true);
  if (deliveryTools.has("freehand")) syncFreehandHooks(writer, paths, true);
  if (!answers.scoped) writer.syncManagedTargets(legacySharedSkills(paths), {});
  for (const [name, item] of active) {
    const source = sources[name];
    if (item.cli && source && !answers.scoped) installDesloppify(writer, source, item.ref);
  }
  const codexPreferences = answers.codexSubagents ??
    (deliveryTools.has("codex") ? selectedCodexSubagentPreferences(writer, undefined) : {});
  if (choices.plugins.preference || answers.plugins || !answers.refreshNative) {
    persistPluginSelection(writer, manifest, choices.plugins.selected, choices.plugins.preference?.offered);
  }
  saveVaultProfiles(writer, paths.state, vaultProfiles);
  persistInstructionModes(writer, choices.modes);
  if (choices.dream && (choices.plugins.selected.has("obsidian") || answers.dream !== undefined || Object.values(vaultProfiles).some(Boolean))) {
    persistDream(writer, choices.dream);
  }
  syncAgents(writer, paths, deliveryTools, modes, false, codexPreferences);
  if (answers.codexSubagents) saveCodexSubagentPreferences(writer, answers.codexSubagents);
  if (!answers.scoped) removeVaultHooks(writer, paths);
  if (choices.dream) syncVaultSchedule(writer, paths, choices.dream);
  if (answers.autoUpdate) syncUpdateSchedule(writer, paths, true);
  completeDelivery();
  if (!answers.scoped && present(legacy) && !legacyLauncherReferenced(writer, paths, legacy)) writer.removeFile(legacy);
}

function uninstall(paths: InstallPaths, writer: InstallerFiles): void {
  syncUpdateSchedule(writer, paths, false);
  cleanDelivery(writer, paths);
  const roots = [legacySharedSkills(paths), ...(["claude", "kiro-cli", "cursor", "kilo", "codex", "opencode", "vibe", "freehand", "pi"] as const)
    .map((tool) => join(paths.tools[tool], "skills"))];
  for (const root of roots) {
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const name of readdirSync(root).sort()) writer.removeOwned(join(root, name));
  }
  removeInstructions(writer, join(paths.tools.codex, "AGENTS.md"), formerRules(paths), paths.tools.codex);
  removeInstructions(writer, join(paths.tools.claude, "CLAUDE.md"), formerRules(paths), paths.tools.claude);
  for (const tool of ["vibe", "freehand", "pi"] as const) {
    removeInstructions(writer, join(paths.tools[tool], "AGENTS.md"), formerRules(paths), paths.tools[tool]);
  }
  uninstallKiro(writer, paths);
  const legacy = legacyPythonLauncher(paths);
  syncCodexHooks(writer, paths, false, legacy);
  uninstallCursor(writer, paths);
  syncKiloEngineeringHooks(writer, paths, false);
  if (existsSync(join(paths.tools.claude, "settings.json"))) {
    syncClaudeSettings(writer, paths, {}, false, false, true);
  }
  syncOpenCode(writer, paths, {}, true);
  syncAgents(writer, paths, new Set(), {}, true);
  syncPiExtension(writer, paths, false);
  syncVibeHooks(writer, paths, false);
  syncFreehandHooks(writer, paths, false);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, { runner: "none" });
  if (present(legacy) && !legacyLauncherReferenced(writer, paths, legacy)) writer.removeFile(legacy);
  console.log("Left in place for you: user content, Agentkit activity history, caches, backups, machine notes, and the clone itself.");
}

function removeTool(paths: InstallPaths, writer: InstallerFiles, tool: Tool): void {
  assertVaultToolRemovalSafe(paths, tool);
  const savedDelivery = readJson(join(paths.state, "delivery.json")).resolved;
  const delivery = savedDelivery !== null && typeof savedDelivery === "object" && !Array.isArray(savedDelivery)
    ? savedDelivery as Record<string, unknown> : {};
  if ((tool === "kiro-cli" && delivery["kiro-ide"]) || (tool === "kiro-ide" && delivery["kiro-cli"])) {
    throw new Error("Kiro CLI and Kiro IDE share Agentkit's skill root. Remove both together through setup.");
  }
  const savedProfiles = readJson(join(paths.state, "vault-profiles.json")).tools;
  const vaultEnabled = tool !== "kiro-cli" && tool !== "kiro-ide" && (savedProfiles !== null && typeof savedProfiles === "object" && !Array.isArray(savedProfiles) &&
    (savedProfiles as Record<string, unknown>)[tool] === true || vaultEvidence(paths, [tool])[tool] === true);
  if (vaultEnabled) applyVaultChoice(paths, { tool, enabled: false });
  const skillsRoot = join(paths.tools[tool], "skills");
  writer.validateNativePath(skillsRoot, paths.tools[tool]);
  if (statSync(skillsRoot, { throwIfNoEntry: false })?.isDirectory()) {
    for (const name of readdirSync(skillsRoot).sort()) writer.removeOwned(join(skillsRoot, name));
  }
  if (tool === "codex") {
    removeInstructions(writer, join(paths.tools.codex, "AGENTS.md"), formerRules(paths), paths.tools.codex);
    syncCodexHooks(writer, paths, false, legacyPythonLauncher(paths));
  } else if (tool === "claude") {
    removeInstructions(writer, join(paths.tools.claude, "CLAUDE.md"), formerRules(paths), paths.tools.claude);
    syncClaudeSettings(writer, paths, {}, false, false, true);
  } else if (tool === "vibe" || tool === "freehand" || tool === "pi") {
    removeInstructions(writer, join(paths.tools[tool], "AGENTS.md"), formerRules(paths), paths.tools[tool]);
    if (tool === "pi") {
      removeToolAgents(writer, paths, tool);
      syncPiExtension(writer, paths, false);
    } else if (tool === "vibe") syncVibeHooks(writer, paths, false);
    else if (tool === "freehand") syncFreehandHooks(writer, paths, false);
  } else if (tool === "cursor") {
    uninstallCursor(writer, paths);
  } else if (tool === "kiro-cli" || tool === "kiro-ide") {
    uninstallKiro(writer, paths);
  } else if (tool === "crew") {
    syncCrew(writer, paths, [], true);
  } else if (tool === "kilo") {
    syncKiloEngineeringHooks(writer, paths, false);
  } else if (tool === "opencode") {
    syncOpenCode(writer, paths, {}, true);
  }

  const profiles = readJson(join(paths.state, "vault-profiles.json"));
  if (profiles.tools && typeof profiles.tools === "object" && !Array.isArray(profiles.tools)) {
    const savedTools = profiles.tools as Record<string, unknown>;
    delete savedTools[tool];
    writer.writeStateJson("vault-profiles.json", profiles);
  }
  removeDeliveryTool(writer, paths, tool);
  const remaining = installedDeliveryTools(paths);
  if (!remaining.some((entry) => sharedReaders.has(entry))) {
    const shared = legacySharedSkills(paths);
    if (statSync(shared, { throwIfNoEntry: false })?.isDirectory()) {
      for (const name of readdirSync(shared).sort()) writer.removeOwned(join(shared, name));
    }
  }
}

async function applyInstallerChoice(paths: InstallPaths, choice: InstallerChoice) {
  if (choice.action === "remove") {
    const writer = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
    removeTool(paths, writer, choice.tool as Tool);
    const enrolled = installedDeliveryTools(paths).includes(choice.tool as Tool);
    const crewRoots = readJson(join(paths.tools.crew, "config.json")).skills;
    const crewPaths = crewRoots && typeof crewRoots === "object" && !Array.isArray(crewRoots) &&
      Array.isArray((crewRoots as Record<string, unknown>).extra_paths)
      ? (crewRoots as { extra_paths: unknown[] }).extra_paths : [];
    const crewStillManaged = crewPaths.some((path) => typeof path === "string" &&
      [paths.repo, join(paths.data, "plugins")].some((root) => within(resolved(path), resolved(root))));
    return { verified: !enrolled && (choice.tool !== "crew" || !crewStillManaged), changed: true };
  }
  const writer = new InstallerFiles(paths.home, paths.repo, paths.state, paths.data);
  const previousDelivery = readJson(join(paths.state, "delivery.json"));
  const currentResolved = previousDelivery.resolved && typeof previousDelivery.resolved === "object"
    ? (previousDelivery.resolved as Record<string, unknown>)[choice.tool] : undefined;
  const strictNative = choice.action === "delivery" && choice.value === "native" || choice.action === "repair" && currentResolved === "plugin";
  await install(paths, writer, new Set([choice.tool]), {
    refreshNative: true, mode: "keep", delivery: choice.action === "delivery" ? choice.value : undefined,
    scoped: true, strictNative, ...(choice.action === "install" ? { newTool: choice.tool } : {}),
  });
  writer.writeStateJson("installation.json", { repo: resolved(paths.repo) });
  const receipt = readJson(join(paths.state, "delivery.json"));
  const resolvedDelivery = receipt.resolved && typeof receipt.resolved === "object"
    ? (receipt.resolved as Record<string, unknown>)[choice.tool] : undefined;
  const verified = receipt.complete !== false && ["plugin", "links"].includes(String(resolvedDelivery)) &&
    (!choice.value || (choice.value === "links" ? resolvedDelivery === "links" : resolvedDelivery === "plugin"));
  return { verified, changed: true };
}

export async function main(args: string[], repo = defaultRepo): Promise<number> {
  try {
    const { values } = parseArgs({ args, options: { ...options, "recover-archive": { type: "string" } } });
    if (values.help) {
      console.log("Install shared skills and upstream plugin dependencies without replacing native state.");
      console.log("Options: " + Object.keys(options).map((name) => `--${name}`).join(" "));
      console.log("--check-update refreshes Git tags and origin/main in a checkout; archive installs check published release metadata.");
      return 0;
    }
    const actions = [
      ["--status", values.status], ["--inventory", values.inventory], ["--uninstall", values.uninstall], ["--update", values.update],
      ["--run-auto-update", values["run-auto-update"]], ["--check-update", values["check-update"]],
      ["--run-control-job", values["run-control-job"]],
    ] as const;
    const selectedActions = actions.filter(([, selected]) => selected).map(([name]) => name);
    if (selectedActions.length > 1) throw new Error(`Choose one primary action. Conflicting actions: ${selectedActions.join(", ")}`);
    const setupFlags = [
      ["--plugins", values.plugins], ["--instructions", values.instructions], ["--delivery", values.delivery],
      ["--refresh-native", values["refresh-native"]], ["--codex-subagent-model", values["codex-subagent-model"]],
      ["--codex-subagent-effort", values["codex-subagent-effort"]], ["--auto-update", values["auto-update"]],
      ["--no-auto-update", values["no-auto-update"]], ["--update-mode", values["update-mode"]], ["--dream", values.dream],
      ["--dream-model", values["dream-model"]], ["--dream-time", values["dream-time"]], ["--dream-command", values["dream-command"]],
    ] as const;
    if (values.uninstall && values.tools !== undefined) {
      throw new Error("--tools cannot be combined with --uninstall; uninstall applies to all installed hosts");
    }
    if (values["dry-run"] && (values.update || values["run-auto-update"] || values["check-update"])) {
      throw new Error("--dry-run cannot be combined with --update, --run-auto-update or --check-update");
    }
    if ((values.update || values["run-auto-update"]) && values.tools !== undefined) {
      throw new Error("--tools cannot be combined with --update or --run-auto-update; update actions use the installed host selection");
    }
    if (values.uninstall) rejectActionFlags("--uninstall", setupFlags);
    if (values.update || values["run-auto-update"]) rejectActionFlags(values.update ? "--update" : "--run-auto-update", setupFlags);
    if (values["check-update"]) rejectActionFlags("--check-update", [["--tools", values.tools], ...setupFlags]);
    if (values["dream-model"] !== undefined && values.dream === undefined) {
      throw new Error("--dream-model requires --dream");
    }
    if (values["dream-time"] !== undefined && values.dream === undefined && values["dream-command"] === undefined) {
      throw new Error("--dream-time requires --dream");
    }
    const recovery = values["recover-archive"];
    if (recovery !== undefined && (!recovery || (!values.update && !values["run-auto-update"]) ||
        !isArchiveInstall(repo) || archiveBackup(resolved(recovery)) !== resolved(repo))) {
      throw new Error("Invalid Agentkit archive recovery");
    }
    const paths = installPaths(recovery === undefined ? repo : resolved(recovery));
    if (values["run-control-job"] !== undefined) {
      const jobId = values["run-control-job"];
      rejectActionFlags("--run-control-job", [["--tools", values.tools], ["--dry-run", values["dry-run"]], ...setupFlags]);
      requirePermanentSource(paths);
      const installedRoot = readJson(join(paths.state, "installation.json")).repo;
      if (typeof installedRoot === "string" && resolved(installedRoot) !== resolved(repo)) {
        throw new Error("This Agentkit release does not match the recorded installation root.");
      }
      const result = await withWriterLock(paths.state, () => runVaultJob(vaultJobContext(repo), jobId,
        (choice) => "action" in choice ? applyInstallerChoice(paths, choice) : applyVaultChoice(paths, choice)), false, 30_000);
      console.log(JSON.stringify(result));
      return result?.status === "succeeded" ? 0 : 1;
    }
    if (values["auto-update"] && values["no-auto-update"]) throw new Error("Choose either --auto-update or --no-auto-update");
    if (values["update-mode"] !== undefined && values["update-mode"] !== "automatic" && values["update-mode"] !== "manual") {
      throw new Error("--update-mode requires automatic or manual");
    }
    const autoUpdate = values["update-mode"] === undefined
      ? values["auto-update"] ? true : values["no-auto-update"] ? false : undefined
      : values["update-mode"] === "automatic";
    if ((values["auto-update"] && autoUpdate === false) || (values["no-auto-update"] && autoUpdate === true)) {
      throw new Error(`--update-mode ${values["update-mode"]} conflicts with ${values["auto-update"] ? "--auto-update" : "--no-auto-update"}`);
    }
    const required = readText(join(repo, ".node-version")).trim();
    if (!supportsNode(required)) throw new Error(`Agentkit requires Node.js ${required} or a newer release in the same major version`);
    if (values["run-auto-update"]) {
      if (!updateScheduleEnabled(paths)) return 0;
      if (recovery === undefined && await queueScheduledControlUpdate({ repo: paths.repo, state: paths.state })) return 0;
      return await update(paths.repo, { automatic: true, archive: recovery !== undefined, state: paths.state,
        profiles: profileEnvironment(paths), loadTools: () => installedDeliveryTools(paths) });
    }
    if (values.update) return await update(paths.repo, { archive: recovery !== undefined, state: paths.state,
      tools: installedDeliveryTools(paths), profiles: profileEnvironment(paths) });
    if (values["check-update"]) {
      const message = isArchiveInstall(repo) ? await checkArchiveForUpdate(repo) : checkForUpdate(repo);
      if (message) console.log(message);
      return 0;
    }
    if (values.inventory) {
      rejectActionFlags("--inventory", [["--tools", values.tools], ["--dry-run", values["dry-run"]], ...setupFlags]);
      console.log(JSON.stringify(readInstallationInventory({ repo }), null, 2));
      return 0;
    }
    const writer = new InstallerFiles(paths.home, repo, paths.state, paths.data, values["dry-run"]);
    if (values.uninstall) {
      assertVaultScheduleOwnership(paths);
      await withWriterLock(paths.state, () => {
        uninstall(paths, writer);
        const receipt = join(paths.state, "installation.json");
        if (readJson(receipt).repo === resolved(paths.repo)) writer.removeFile(receipt);
      }, Boolean(values["dry-run"]));
      return 0;
    }
    requirePermanentSource(paths);

    const requestedTools = values.tools?.split(",");
    const unknown = requestedTools?.filter((tool) => !isTool(tool)) ?? [];
    if (unknown.length) throw new Error(`Unknown tools: ${unknown.sort().join(", ")}`);
    const selected = requestedTools ? new Set(requestedTools as Tool[]) : detectTools(paths);
    const mode = values.instructions;
    if (mode !== undefined && mode !== "keep" && mode !== "append" && mode !== "replace") {
      throw new Error("--instructions requires keep, append or replace");
    }
    const delivery = values.delivery;
    if (delivery !== undefined && delivery !== "links" && delivery !== "native") throw new Error("--delivery requires native or links");
    if (values.dream === "") throw new Error("--dream requires an agent name or none");
    const dream: DreamAnswer | undefined = values.dream !== undefined || values["dream-command"] !== undefined ? {
      runner: values.dream ?? "command", model: values["dream-model"],
      time: values["dream-time"], command: values["dream-command"],
    } : undefined;
    if (dream?.runner === "none") validateDream(dream, {});
    if (values.status) {
      const foreign = [...instructionFiles(paths, selected).keys()].filter((path) => {
        const hostRoot = dirname(path);
        return foreignInstructions(path, writer, hostRoot);
      });
      const step = await nextStep(paths, loadManifest(paths), {
        tools: values.tools, delivery, plugins: values.plugins, instructions: mode, dream,
        autoUpdate,
        refreshNative: values["refresh-native"],
        codexSubagents: values["codex-subagent-model"] !== undefined || values["codex-subagent-effort"] !== undefined
          ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] }
          : undefined,
      }, foreign, availableRunners(paths), selected);
      if (step.step === "done" && step.run_with.includes("--auto-update") && !isArchiveInstall(repo)) requireAutomaticCheckout(repo);
      if (step.step === "done" && values["dry-run"]) step.run_with.push("--dry-run");
      console.log(JSON.stringify(step, null, 2));
      return 0;
    }
    const requestedCodex = values["codex-subagent-model"] !== undefined || values["codex-subagent-effort"] !== undefined
      ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] }
      : undefined;
    const codexModels = selected.has("codex") ? await listCodexModels() : [];
    validateRequestedCodexSubagentPreferences(requestedCodex ?? {}, codexModels);
    const codexSubagents = selected.has("codex") ? selectedCodexSubagentPreferences(writer, requestedCodex, codexModels) : undefined;
    if ((autoUpdate === true || autoUpdate === undefined && updateScheduleEnabled(paths)) && !isArchiveInstall(repo)) {
      requireAutomaticCheckout(repo);
    }
    assertVaultScheduleOwnership(paths);
    await withWriterLock(paths.state, async () => {
      await install(paths, writer, selected, {
        plugins: values.plugins, mode, delivery, dream, refreshNative: values["refresh-native"], autoUpdate, codexSubagents,
      });
      if (!values["dry-run"]) writer.writeStateJson("installation.json", { repo: resolved(paths.repo) });
    }, Boolean(values["dry-run"]));
    return 0;
  } catch (error) {
    console.error(errorText(error));
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
