import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { archiveBackup, checkArchiveForUpdate, isArchiveInstall } from "./updates/archive-update.mts";
import {
  chooseDream, chooseInstructionModes, detectTools, loadManifest, persistDream, persistInstructionModes,
  persistPluginSelection, selectPlugins, validateDream, type DreamAnswer,
} from "./choices.mts";
import { listCodexModels } from "./codex-models.mts";
import { applyDeliveryPreferences, cleanDelivery, installedDeliveryTools, legacySharedSkills, type Preference } from "./delivery.mts";
import { checkout, installDesloppify, reconcileNativePlugin } from "./dependencies.mts";
import { legacyLauncherReferenced, syncCodexHooks } from "./engineering-wiring.mts";
import { InstallerFiles, present, readText, resolved, skills } from "./files.mts";
import { errorText } from "../../hooks/runtime/value.mts";
import {
  formerRules, instructionFiles, legacyPythonLauncher, localNotes, rulesPath,
} from "./host-settings.mts";
import { syncOpenCode } from "./hosts/opencode/settings.mts";
import { syncClaudeSettings } from "./hosts/claude/settings.mts";
import { installCursor, uninstallCursor } from "./hosts/cursor/installation.mts";
import { foreignInstructions, removeInstructions, syncInstructions, type InstructionMode } from "./instructions.mts";
import { syncKiloEngineeringHooks } from "./hosts/kilo/hooks.mts";
import { installKiro, uninstallKiro } from "./hosts/kiro/installation.mts";
import { installPaths, isTool, requirePermanentSource, type InstallPaths, type Tool } from "./paths.mts";
import { checkForUpdate } from "./updates/notice.mts";
import { exactTag } from "./updates/releases.mts";
import { assertVaultScheduleOwnership, availableRunners, syncVaultSchedule } from "./schedule.mts";
import { syncUpdateSchedule, updateScheduleEnabled } from "./updates/schedule.mts";
import { requireAutomaticCheckout, supportsNode, update } from "./updates/update.mts";
import { syncAgents } from "./subagents.mts";
import {
  saveCodexSubagentPreferences, selectedCodexSubagentPreferences, validateRequestedCodexSubagentPreferences,
  type CodexSubagentPreferences,
} from "./subagent-preferences.mts";
import { removeVaultHooks } from "./vault-wiring.mts";
import { nextStep } from "./wizard.mts";

const defaultRepo = fileURLToPath(new URL("../../", import.meta.url));
const options = {
  help: { type: "boolean", short: "h" }, status: { type: "boolean" }, "dry-run": { type: "boolean" },
  uninstall: { type: "boolean" }, update: { type: "boolean" }, "check-update": { type: "boolean" }, tools: { type: "string" },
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

function instructionHostRoot(paths: InstallPaths, path: string): string {
  if (path === join(paths.tools.codex, "AGENTS.md")) return paths.tools.codex;
  if (path === join(paths.tools.vibe, "AGENTS.md")) return paths.tools.vibe;
  return paths.tools.claude;
}

async function install(
  paths: InstallPaths, writer: InstallerFiles, selected: Set<Tool>,
  answers: { plugins?: string; mode?: InstructionMode; dream?: DreamAnswer; delivery?: Preference; refreshNative?: boolean; autoUpdate?: boolean;
    codexSubagents?: CodexSubagentPreferences },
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
  const instructions = instructionFiles(paths, selected);
  const tty = process.stdin.isTTY && !writer.dryRun ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  const prompt = tty ? (question: string) => tty.question(question) : undefined;
  const choices = await (async () => {
    try {
      const plugins = await selectPlugins(manifest, answers.plugins, writer, prompt, answers.refreshNative && !prompt,
        (selected) => {
          if (answers.dream && answers.dream.runner !== "none" && !selected.has("obsidian")) {
            throw new Error("Dream options require the Obsidian plugin. Include obsidian in --plugins or remove dream options.");
          }
        });
      const modes = await chooseInstructionModes([...instructions.keys()], answers.mode, writer, prompt,
        (path) => instructionHostRoot(paths, path));
      const dream = plugins.selected.has("obsidian")
        ? await chooseDream(answers.dream, availableRunners(paths), writer, prompt)
        : { runner: "none" as const };
      return { plugins, modes, dream };
    } finally {
      tty?.close();
    }
  })();

  if (answers.autoUpdate === false) syncUpdateSchedule(writer, paths, false);

  const active = Object.entries(manifest).filter(([name]) => choices.plugins.selected.has(name));
  localNotes(writer, paths);
  const sources: Record<string, string> = {};
  const features: Record<string, string> = {};
  const allPluginSkills: Record<string, string> = {};
  const pluginSkillsByName: Record<string, Record<string, string>> = {};
  const upstreams: Record<string, string> = {};
  const crewRoots = [join(paths.repo, "skills")];
  for (const [name, item] of active) {
    if (item.feature) {
      Object.assign(features, skills(join(paths.repo, item.feature)));
      crewRoots.push(join(paths.repo, item.feature));
    }
    if (item.skills || item.opencode || item.cli) {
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
  const own = { ...skills(join(paths.repo, "skills")), ...features };
  const { modes, deliveryTools, complete: completeDelivery } =
    applyDeliveryPreferences(writer, paths, selected, answers.delivery, answers.refreshNative);
  const legacy = legacyPythonLauncher(paths);
  if (selected.has("claude")) syncClaudeSettings(writer, paths, own, true, modes.claude === "links", Boolean(answers.refreshNative));
  if (deliveryTools.has("codex")) syncCodexHooks(writer, paths, modes.codex === "links", legacy);
  for (const [path, body] of instructions) {
    const hostRoot = instructionHostRoot(paths, path);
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
    const base = modes[tool] === "plugin" ? features : own;
    writer.syncManagedTargets(join(paths.tools[tool], "skills"), { ...base, ...fallback });
  }
  if (deliveryTools.has("cursor")) {
    installCursor(writer, paths, { delivery: modes.cursor!, ownSkills: own, featureSkills: features, pluginSkills: allPluginSkills });
  }
  if (deliveryTools.has("kilo")) {
    writer.syncManagedTargets(join(paths.tools.kilo, "skills"), { ...own, ...allPluginSkills });
    syncKiloEngineeringHooks(writer, paths, true);
  }
  installKiro(writer, paths, selected, own, allPluginSkills, crewRoots);
  if (deliveryTools.has("opencode")) {
    writer.syncManagedTargets(join(paths.tools.opencode, "skills"), { ...own, ...allPluginSkills });
    syncOpenCode(writer, paths, upstreams);
  }
  if (deliveryTools.has("vibe")) {
    writer.syncManagedTargets(join(paths.tools.vibe, "skills"), { ...own, ...allPluginSkills });
  }
  writer.syncManagedTargets(legacySharedSkills(paths), {});
  for (const [name, item] of active) {
    const source = sources[name];
    if (item.cli && source) installDesloppify(writer, source, item.ref);
  }
  const codexPreferences = answers.codexSubagents ??
    (deliveryTools.has("codex") ? selectedCodexSubagentPreferences(writer, undefined) : {});
  if (choices.plugins.preference || answers.plugins || !answers.refreshNative) {
    persistPluginSelection(writer, manifest, choices.plugins.selected);
  }
  persistInstructionModes(writer, choices.modes);
  if (choices.plugins.selected.has("obsidian")) persistDream(writer, choices.dream);
  syncAgents(writer, paths, deliveryTools, modes, false, codexPreferences);
  if (answers.codexSubagents) saveCodexSubagentPreferences(writer, answers.codexSubagents);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, choices.dream);
  if (answers.autoUpdate) syncUpdateSchedule(writer, paths, true);
  completeDelivery();
  if (present(legacy) && !legacyLauncherReferenced(writer, paths, legacy)) writer.removeFile(legacy);
}

function uninstall(paths: InstallPaths, writer: InstallerFiles): void {
  syncUpdateSchedule(writer, paths, false);
  cleanDelivery(writer, paths);
  const roots = [legacySharedSkills(paths), ...(["claude", "kiro-cli", "cursor", "kilo", "codex", "opencode", "vibe"] as const)
    .map((tool) => join(paths.tools[tool], "skills"))];
  for (const root of roots) {
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const name of readdirSync(root).sort()) writer.removeOwned(join(root, name));
  }
  removeInstructions(writer, join(paths.tools.codex, "AGENTS.md"), formerRules(paths), paths.tools.codex);
  removeInstructions(writer, join(paths.tools.claude, "CLAUDE.md"), formerRules(paths), paths.tools.claude);
  removeInstructions(writer, join(paths.tools.vibe, "AGENTS.md"), formerRules(paths), paths.tools.vibe);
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
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, { runner: "none" });
  if (present(legacy) && !legacyLauncherReferenced(writer, paths, legacy)) writer.removeFile(legacy);
  console.log("Left in place for you: user content, Agentkit activity history, caches, backups, machine notes, and the clone itself.");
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
      ["--status", values.status], ["--uninstall", values.uninstall], ["--update", values.update],
      ["--run-auto-update", values["run-auto-update"]], ["--check-update", values["check-update"]],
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
      return await update(paths.repo, { automatic: true, archive: recovery !== undefined, state: paths.state,
        vibeHome: paths.tools.vibe, loadTools: () => installedDeliveryTools(paths) });
    }
    if (values.update) return await update(paths.repo, { archive: recovery !== undefined, state: paths.state,
      tools: installedDeliveryTools(paths), vibeHome: paths.tools.vibe });
    if (values["check-update"]) {
      const message = isArchiveInstall(repo) ? await checkArchiveForUpdate(repo) : checkForUpdate(repo);
      if (message) console.log(message);
      return 0;
    }
    const writer = new InstallerFiles(paths.home, repo, paths.state, paths.data, values["dry-run"]);
    if (values.uninstall) {
      assertVaultScheduleOwnership(paths);
      uninstall(paths, writer);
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
        const hostRoot = instructionHostRoot(paths, path);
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
    await install(paths, writer, selected, {
      plugins: values.plugins, mode, delivery, dream, refreshNative: values["refresh-native"],
      autoUpdate,
      codexSubagents,
    });
    return 0;
  } catch (error) {
    console.error(errorText(error));
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
