import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { archiveBackup, isArchiveInstall } from "./archive-update.mjs";
import { chooseDream, chooseInstructionModes, detectTools, loadManifest, selectPlugins, type DreamAnswer } from "./choices.mjs";
import { syncCursorDashboard, syncCursorHooks } from "./cursor-hooks.mjs";
import { cleanDelivery, installedDeliveryTools, legacySharedSkills, resolveDelivery, type Preference } from "./delivery.mjs";
import { checkout, installDesloppify, nativePlugin } from "./dependencies.mjs";
import { syncCodexHooks, syncHooks } from "./engineering-wiring.mjs";
import { InstallerFiles, isObject, present, readJson, readText, resolved, skills } from "./files.mjs";
import {
  formerRules, instructionFiles, legacyPythonLauncher, localNotes, rulesPath, syncCrew,
  syncKiroAgent, syncKiroCliProfileProse, syncKiroProse, syncOpenCode, syncUpdateHook,
} from "./host-settings.mjs";
import { foreignInstructions, removeInstructions, syncInstructions, type InstructionMode } from "./instructions.mjs";
import { syncKiloEngineeringHooks } from "./kilo-hooks.mjs";
import { syncKiroHooks } from "./kiro-hooks.mjs";
import { installPaths, requirePermanentSource, type InstallPaths, type Tool } from "./paths.mjs";
import { checkUpdate, exactTag } from "./release.mjs";
import { availableRunners, syncUpdateSchedule, syncVaultSchedule, updateScheduleEnabled } from "./schedule.mjs";
import { requireAutomaticCheckout, supportsNode, update } from "./update.mjs";
import { syncAgents } from "./subagents.mjs";
import {
  saveCodexSubagentPreferences, selectedCodexSubagentPreferences, validateRequestedCodexSubagentPreferences,
  type CodexSubagentPreferences,
} from "./subagent-preferences.mjs";
import { removeVaultHooks } from "./vault-wiring.mjs";
import { nextStep } from "./wizard.mjs";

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
      const plugins = await selectPlugins(manifest, answers.plugins, writer, prompt, answers.refreshNative && !prompt);
      const modes = await chooseInstructionModes([...instructions.keys()], answers.mode, writer, prompt);
      const dream = plugins.has("obsidian")
        ? await chooseDream(answers.dream, availableRunners(paths), writer, prompt)
        : { runner: "none" as const };
      return { plugins, modes, dream };
    } finally {
      tty?.close();
    }
  })();

  const active = Object.entries(manifest).filter(([name]) => choices.plugins.has(name));
  localNotes(writer, paths);
  const sources: Record<string, string> = {};
  const features: Record<string, string> = {};
  const allPluginSkills: Record<string, string> = {};
  const upstreams: Record<string, string> = {};
  for (const [name, item] of active) {
    if (item.feature) Object.assign(features, skills(join(paths.repo, item.feature)));
    if (item.skills || item.opencode || item.cli) {
      const source = checkout(writer, name, item);
      sources[name] = source;
      if (item.skills) Object.assign(allPluginSkills, skills(join(source, item.skills)));
      if (item.opencode) upstreams[name] = join(source, item.opencode);
    }
  }
  const own = { ...skills(join(paths.repo, "skills")), ...features };
  const { modes, deliveryTools } = resolveDelivery(writer, paths, selected, answers.delivery, answers.refreshNative);
  const legacy = legacyPythonLauncher(paths);
  if (selected.has("claude")) {
    const config = join(paths.claude, "settings.json");
    const settings = readJson(config);
    if (!answers.refreshNative && isObject(settings.skillOverrides)) {
      for (const skill of Object.keys(own)) delete settings.skillOverrides[skill];
    }
    syncUpdateHook(settings, paths, existsSync(join(paths.repo, ".git")));
    syncHooks(settings, "claude", modes.claude === "links", paths.repo, legacy);
    writer.writeJson(config, settings);
  }
  if (deliveryTools.has("codex")) syncCodexHooks(writer, paths, modes.codex === "links", legacy);
  for (const [path, body] of instructions) {
    syncInstructions(writer, path, rulesPath(paths), body, choices.modes.get(path) ?? "keep", formerRules(paths));
  }
  for (const tool of ["codex", "claude"] as const) {
    if (!deliveryTools.has(tool)) continue;
    const fallback: Record<string, string> = {};
    for (const [name, item] of active) {
      if (item.marketplace && item.repository &&
          !nativePlugin(writer, paths, tool, name, item.repository, item.marketplace, false, answers.refreshNative)) {
        const source = sources[name];
        if (item.skills && source) Object.assign(fallback, skills(join(source, item.skills)));
      }
    }
    const base = modes[tool] === "plugin" ? features : own;
    writer.syncLinks(join(paths.tools[tool], "skills"), { ...base, ...fallback });
  }
  if (deliveryTools.has("cursor")) {
    writer.syncLinks(join(paths.tools.cursor, "skills"), { ...allPluginSkills, ...(modes.cursor === "plugin" ? features : own) });
    syncCursorHooks(writer, paths, modes.cursor === "links");
    syncCursorDashboard(writer, paths, true);
  }
  if (deliveryTools.has("kilo")) {
    writer.syncLinks(join(paths.tools.kilo, "skills"), { ...own, ...allPluginSkills });
    syncKiloEngineeringHooks(writer, paths, true);
  }
  if (selected.has("kiro-ide") || selected.has("kiro-cli")) {
    writer.syncLinks(join(paths.tools["kiro-cli"], "skills"), { ...own, ...allPluginSkills });
    syncKiroHooks(writer, paths, true);
  }
  if (selected.has("kiro-ide") || selected.has("crew") || (selected.has("kiro-cli") && !paths.kiroCliProfile)) {
    syncKiroProse(writer, paths);
  }
  if (selected.has("kiro-cli")) {
    syncKiroCliProfileProse(writer, paths);
    syncKiroAgent(writer, paths);
    console.log("Kiro CLI: select `kiro-cli --agent agentkit`; existing agents preserved");
  }
  if (selected.has("crew")) {
    const roots = [join(paths.repo, "skills")];
    for (const [name, item] of active) {
      if (item.feature) roots.push(join(paths.repo, item.feature));
      const source = sources[name];
      if (item.skills && source) roots.push(join(source, item.skills));
    }
    syncCrew(writer, paths, roots);
  }
  if (deliveryTools.has("opencode")) {
    writer.syncLinks(join(paths.tools.opencode, "skills"), { ...own, ...allPluginSkills });
    syncOpenCode(writer, paths, upstreams);
  }
  writer.syncLinks(legacySharedSkills(paths), {});
  for (const [name, item] of active) {
    const source = sources[name];
    if (item.cli && source) installDesloppify(writer, source);
  }
  const codexPreferences = answers.codexSubagents ??
    (deliveryTools.has("codex") ? selectedCodexSubagentPreferences(writer, undefined) : {});
  syncAgents(writer, paths, deliveryTools, modes, false, codexPreferences);
  if (answers.codexSubagents) saveCodexSubagentPreferences(writer, answers.codexSubagents);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, choices.dream);
  if (answers.autoUpdate) syncUpdateSchedule(writer, paths, true);
  for (const retired of [legacy, join(paths.state, "update-check.json")]) {
    if (present(retired)) writer.removeFile(retired);
  }
}

function uninstall(paths: InstallPaths, writer: InstallerFiles): void {
  syncUpdateSchedule(writer, paths, false);
  cleanDelivery(writer, paths);
  const roots = [legacySharedSkills(paths), ...(["claude", "kiro-cli", "cursor", "kilo", "codex", "opencode"] as const)
    .map((tool) => join(paths.tools[tool], "skills"))];
  for (const root of roots) {
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const name of readdirSync(root).sort()) writer.removeOwned(join(root, name));
  }
  removeInstructions(writer, join(paths.codex, "AGENTS.md"), formerRules(paths));
  removeInstructions(writer, join(paths.claude, "CLAUDE.md"), formerRules(paths));
  syncKiroProse(writer, paths, true);
  syncKiroCliProfileProse(writer, paths, true);
  const legacy = legacyPythonLauncher(paths);
  syncCodexHooks(writer, paths, false, legacy);
  syncCursorHooks(writer, paths, false);
  syncCursorDashboard(writer, paths, false);
  syncKiloEngineeringHooks(writer, paths, false);
  syncKiroHooks(writer, paths, false);
  const config = join(paths.claude, "settings.json");
  if (existsSync(config)) {
    const settings = readJson(config);
    syncUpdateHook(settings, paths, false);
    syncHooks(settings, "claude", false, paths.repo, legacy);
    writer.writeJson(config, settings);
  }
  syncCrew(writer, paths, [], true);
  syncOpenCode(writer, paths, {}, true);
  syncAgents(writer, paths, new Set(), {}, true);
  removeVaultHooks(writer, paths);
  syncVaultSchedule(writer, paths, { runner: "none" });
  if (present(legacy)) writer.removeFile(legacy);
  syncKiroAgent(writer, paths, true);
  console.log("Left in place for you: user content, Agentkit activity history, caches, backups, machine notes, and the clone itself.");
}

export async function main(args: string[], repo = defaultRepo): Promise<number> {
  try {
    const { values } = parseArgs({ args, options: { ...options, "recover-archive": { type: "string" } } });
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
    const required = readText(join(repo, ".node-version")).trim();
    if (!supportsNode(required)) throw new Error(`Agentkit requires Node.js ${required} or a newer release in the same major version`);
    if (values["run-auto-update"]) {
      if (!updateScheduleEnabled(paths)) return 0;
      return await update(paths.repo, { automatic: true, archive: recovery !== undefined, state: paths.state, tools: installedDeliveryTools(paths) });
    }
    if (values.update) return await update(paths.repo, { archive: recovery !== undefined, state: paths.state, tools: installedDeliveryTools(paths) });
    if (values.help) {
      console.log("Install shared skills and upstream plugin dependencies without replacing native state.");
      console.log("Options: " + Object.keys(options).map((name) => `--${name}`).join(" "));
      return 0;
    }
    if (values["check-update"]) {
      const message = checkUpdate(repo, join(paths.state, "update-check.json"));
      if (message) console.log(message);
      return 0;
    }
    const writer = new InstallerFiles(paths.home, repo, paths.state, paths.data, values["dry-run"]);
    if (values.uninstall) {
      uninstall(paths, writer);
      return 0;
    }
    requirePermanentSource(paths);

    const selected = values.tools ? new Set(values.tools.split(",") as Tool[]) : detectTools(paths);
    const unknown = [...selected].filter((tool) => !Object.hasOwn(paths.tools, tool));
    if (unknown.length) throw new Error(`Unknown tools: ${unknown.sort().join(", ")}`);
    const mode = values.instructions;
    if (mode !== undefined && mode !== "keep" && mode !== "append" && mode !== "replace") {
      throw new Error("--instructions requires keep, append or replace");
    }
    const delivery = values.delivery;
    if (delivery !== undefined && delivery !== "links" && delivery !== "native") throw new Error("--delivery requires native or links");
    const dream: DreamAnswer | undefined = values.dream ? {
      runner: values.dream, model: values["dream-model"], time: values["dream-time"], command: values["dream-command"],
    } : undefined;
    if (values.status) {
      const foreign = [...instructionFiles(paths, selected).keys()].filter(foreignInstructions);
      const step = await nextStep(paths, loadManifest(paths), {
        tools: values.tools, delivery, plugins: values.plugins, instructions: mode, dream,
        autoUpdate: values["update-mode"] ? values["update-mode"] === "automatic" :
          values["auto-update"] ? true : values["no-auto-update"] ? false : undefined,
        codexSubagents: values["codex-subagent-model"] !== undefined || values["codex-subagent-effort"] !== undefined
          ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] }
          : undefined,
      }, foreign, availableRunners(paths), selected);
      if (step.step === "done" && values["refresh-native"]) step.run_with.push("--refresh-native");
      if (step.step === "done" && values["dry-run"]) step.run_with.push("--dry-run");
      console.log(JSON.stringify(step, null, 2));
      return 0;
    }
    const requestedCodex = values["codex-subagent-model"] !== undefined || values["codex-subagent-effort"] !== undefined
      ? { model: values["codex-subagent-model"], reasoningEffort: values["codex-subagent-effort"] }
      : undefined;
    validateRequestedCodexSubagentPreferences(requestedCodex ?? {});
    const codexSubagents = selected.has("codex") ? selectedCodexSubagentPreferences(writer, requestedCodex) : undefined;
    if (values["auto-update"] && !isArchiveInstall(repo)) requireAutomaticCheckout(repo);
    if (values["no-auto-update"]) syncUpdateSchedule(writer, paths, false);
    await install(paths, writer, selected, {
      plugins: values.plugins, mode, delivery, dream, refreshNative: values["refresh-native"],
      autoUpdate: values["no-auto-update"] ? false : values["auto-update"],
      codexSubagents,
    });
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
