import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  DREAM_TIME, keptInstructionFiles, requestedPlugins, storedSelection, validateDream,
  type DreamAnswer, type Manifest, type Runners,
} from "./choices.mts";
import { listCodexModels } from "./codex-models.mts";
import { readJson, resolved } from "./files.mts";
import {
  validateCodexSubagentPreferences, standardCodexEfforts,
  type CodexSubagentPreferences,
} from "./subagent-preferences.mts";
import type { InstructionMode } from "./instructions.mts";
import type { InstallPaths, Tool } from "./paths.mts";

type Option = { value: string; label: string };
type QuestionStep = "tools" | "delivery" | "plugins" | "auto_update" | "dream_tool" | "dream_model" |
  "dream_time" | "instructions" | "subagent_model" | "subagent_effort";
type Question<S extends QuestionStep = QuestionStep> = {
  step: S; question: string; options: Option[]; flag: string; free_text: boolean; multiple: boolean;
};
export type WizardStep = Question | { step: "done"; run_with: string[] };
export type WizardAnswers = {
  tools?: string | null; delivery?: "native" | "links" | null; plugins?: string | null;
  autoUpdate?: boolean; dream?: DreamAnswer | null; instructions?: InstructionMode | null;
  codexSubagents?: { model?: string | null; reasoningEffort?: string | null } | null;
};

function option(value: string, label: string): Option {
  return { value, label };
}

function ask(
  step: QuestionStep, question: string, options: Option[], flag: string, free_text = false, multiple = false,
): Question {
  return { step, question, options, flag, free_text, multiple };
}

function dreamSteps(dream: DreamAnswer, available: Runners): Question | string[] {
  const { runner, model, time, command } = dream;
  if (runner == null) {
    return ask("dream_tool", "Which agent should run the nightly vault dream?",
      [...Object.keys(available).sort().map((name) => option(name, `the ${name} CLI`)), option("none", "no nightly dream")],
      "--dream");
  }
  const flags = ["--dream", runner];
  if (runner !== "none") {
    if (runner === "command") {
      if (!command) throw new Error("--dream command needs the command itself: pass --dream-command '<command>'");
      flags.push("--dream-command", command);
    } else {
      if (model == null) {
        return ask("dream_model", "Which model should the dream use? Answer default for the CLI's own.",
          [option("default", "the CLI's own default model")], "--dream-model", true);
      }
      flags.push("--dream-model", model);
    }
    if (!time) {
      return ask("dream_time", "At what time of day should the dream run, as 24-hour HH:MM?",
        [option(DREAM_TIME, "the default, while you sleep")], "--dream-time", true);
    }
    flags.push("--dream-time", time);
  }
  validateDream(dream, available);
  return flags;
}

export async function nextStep(
  paths: InstallPaths, manifest: Manifest, answers: WizardAnswers, foreign: readonly string[], available: Runners,
  detected: ReadonlySet<Tool> = new Set(Object.keys(paths.tools) as Tool[]),
): Promise<WizardStep> {
  if (answers.tools == null) {
    const tools = Object.keys(paths.tools) as Tool[];
    return ask("tools", "Which tools should Agentkit set up? Choose the detected tools or enter another supported tool.",
      tools.map((tool) => option(tool, `${tool}${detected.has(tool) ? " (detected)" : ""}`)), "--tools", true, true);
  }
  if (answers.delivery == null) {
    return ask("delivery", "How should Agentkit deliver skills to the selected tools?",
      [option("links", "link the skills directly"), option("native", "use native plugins where available")], "--delivery");
  }

  const names = Object.keys(manifest);
  const flags: string[] = [];
  let selected: Set<string>;
  if (answers.plugins) {
    selected = requestedPlugins(manifest, answers.plugins);
    flags.push("--plugins", answers.plugins);
  } else {
    const saved = storedSelection(paths.state);
    selected = new Set(names.filter((name) => saved?.selected.has(name)));
    const unasked = names.filter((name) => !saved?.offered.has(name)).sort();
    if (unasked.length) {
      return ask("plugins", "Which optional plugins and features should agentkit install?",
        unasked.map((name) => option(name, manifest[name]?.description ?? "")), "--plugins", false, true);
    }
  }

  flags.push("--tools", answers.tools, "--delivery", answers.delivery);
  if (answers.autoUpdate == null) {
    const savedUpdate = readJson(join(paths.state, "update-schedule.json"));
    if (savedUpdate.repo === resolved(paths.repo) && typeof savedUpdate.enabled === "boolean") {
      flags.push(savedUpdate.enabled ? "--auto-update" : "--no-auto-update");
    } else if (existsSync(join(paths.state, "delivery.json"))) {
      flags.push("--no-auto-update");
    } else return ask("auto_update", "Should Agentkit install release updates automatically each day?",
      [option("automatic", "install daily release updates"), option("manual", "update manually")], "--update-mode");
  } else flags.push(answers.autoUpdate ? "--auto-update" : "--no-auto-update");

  if (selected.has("obsidian") && (answers.dream || !existsSync(join(paths.state, "dream.json")))) {
    const step = dreamSteps(answers.dream ?? {}, available);
    if (!Array.isArray(step)) return step;
    flags.push(...step);
  }
  if (answers.instructions) flags.push("--instructions", answers.instructions);
  else {
    const kept = keptInstructionFiles(paths.state);
    if (foreign.some((path) => !kept.has(path))) {
      return ask("instructions", "Some instruction files already hold your own text. What should Agentkit do?",
        [option("keep", "leave them as they are, without agentkit's instructions"),
          option("append", "add agentkit's instructions below yours"),
          option("replace", "use only agentkit's; yours are backed up first")], "--instructions");
    }
  }

  if (answers.tools.split(",").includes("codex")) {
    const models = await listCodexModels();
    const answer = answers.codexSubagents ?? {};
    const savedPreferences = readJson(join(paths.state, "subagent-preferences.json"));
    const modelAnswer = answer.model ?? (Object.hasOwn(savedPreferences, "model")
      ? savedPreferences.model === null ? "inherit" : savedPreferences.model : undefined);
    const effortAnswer = answer.reasoningEffort ?? (Object.hasOwn(savedPreferences, "reasoningEffort")
      ? savedPreferences.reasoningEffort === null ? "inherit" : savedPreferences.reasoningEffort : undefined);
    if (modelAnswer === undefined) {
      return ask("subagent_model", "Which model should Agentkit's Codex subagents use? Choose inherit or a model id.",
        [option("inherit", "inherit the parent model"), ...models.map((model) => option(model.id, model.label))],
        "--codex-subagent-model", true);
    }
    if (typeof modelAnswer !== "string") throw new Error("Invalid saved Codex model id");
    if (effortAnswer !== undefined && typeof effortAnswer !== "string") throw new Error("Invalid saved Codex reasoning effort");
    const modelId = modelAnswer === "inherit" ? null : modelAnswer;
    const model = models.find((entry) => entry.id === modelId);
    validateCodexSubagentPreferences({ model: modelId, reasoningEffort: null }, models);
    const savedEffortIsUnsupported = answer.reasoningEffort === undefined && effortAnswer !== undefined && effortAnswer !== "inherit" &&
      model !== undefined && modelAnswer !== (savedPreferences.model ?? "inherit") && !model.efforts.includes(effortAnswer);
    if (effortAnswer === undefined || savedEffortIsUnsupported) {
      const efforts = model?.efforts ?? [...standardCodexEfforts];
      return ask("subagent_effort", "Which reasoning effort should Agentkit's Codex subagents use?",
        [option("inherit", "inherit reasoning effort from the parent"), ...efforts.map((effort) => option(effort, effort))],
        "--codex-subagent-effort");
    }
    const rawEffort = effortAnswer === "inherit" ? null : effortAnswer;
    const preferences = validateCodexSubagentPreferences({ model: modelId, reasoningEffort: rawEffort }, models);
    flags.push(...codexSubagentFlags(preferences));
  }
  return { step: "done", run_with: flags };
}

function codexSubagentFlags(preferences: CodexSubagentPreferences): string[] {
  return ["--codex-subagent-model", preferences.model ?? "inherit", "--codex-subagent-effort",
    preferences.reasoningEffort ?? "inherit"];
}
