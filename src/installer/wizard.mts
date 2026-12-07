import {
  DREAM_TIME, keptInstructionFiles, requestedPlugins, savedDream, storedSelection, validateDream,
  type DreamAnswer, type Manifest, type Runners,
} from "./choices.mts";
import { listCodexModels } from "./codex-models.mts";
import { hasCompletedDelivery } from "./delivery.mts";
import { updateScheduleChoice } from "./updates/schedule.mts";
import {
  resolveCodexSubagentChoice,
  type CodexSubagentAnswer,
  type CodexSubagentPreferences,
} from "./subagent-preferences.mts";
import type { InstructionMode } from "./instructions.mts";
import { isTool, type InstallPaths, type Tool } from "./paths.mts";
import { readVaultProfiles, vaultEvidence } from "./vault-profile.mts";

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
  codexSubagents?: CodexSubagentAnswer | null; refreshNative?: boolean;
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
    if (unasked.length && (!answers.refreshNative || !saved)) {
      return ask("plugins", "Which optional plugins and features should agentkit install?",
        unasked.map((name) => option(name, manifest[name]?.description ?? "")), "--plugins", false, true);
    }
  }

  flags.push("--tools", answers.tools, "--delivery", answers.delivery);
  if (answers.refreshNative) flags.push("--refresh-native");
  const selectedTools = answers.tools.split(",").filter(isTool);
  const profiles = readVaultProfiles(paths.state, selectedTools, [...selected], vaultEvidence(paths, selectedTools));
  if (answers.plugins !== undefined) for (const tool of selectedTools) profiles[tool] = selected.has("obsidian");
  const hasVault = Object.values(profiles).some(Boolean);
  if (answers.dream && answers.dream.runner !== "none" && !hasVault) throw new Error("Dream options require Vault in at least one selected tool.");
  if ((answers.dream?.runner === "codex" || answers.dream?.runner === "claude") && profiles[answers.dream.runner] === false) {
    throw new Error("The nightly Vault dream runner cannot use a tool with Vault explicitly disabled.");
  }
  if (answers.autoUpdate == null) {
    const savedUpdate = updateScheduleChoice(paths);
    if (savedUpdate !== undefined) {
      flags.push(savedUpdate ? "--auto-update" : "--no-auto-update");
    } else if (hasCompletedDelivery(paths)) {
      flags.push("--no-auto-update");
    } else return ask("auto_update", "Should Agentkit install release updates automatically each day?",
      [option("automatic", "install daily release updates"), option("manual", "update manually")], "--update-mode");
  } else flags.push(answers.autoUpdate ? "--auto-update" : "--no-auto-update");

  if (hasVault) {
    if (answers.dream) {
      const step = dreamSteps(answers.dream, available);
      if (!Array.isArray(step)) return step;
      flags.push(...step);
    } else if (!savedDream(paths.state, available)) {
      const step = dreamSteps({}, available);
      if (!Array.isArray(step)) return step;
      flags.push(...step);
    }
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
    const rawAnswer = answers.codexSubagents;
    const answer: CodexSubagentAnswer | undefined = rawAnswer ? {
      ...(typeof rawAnswer.model === "string" ? { model: rawAnswer.model } : {}),
      ...(typeof rawAnswer.reasoningEffort === "string" ? { reasoningEffort: rawAnswer.reasoningEffort } : {}),
    } : undefined;
    const choice = resolveCodexSubagentChoice(paths.state, answer, models, true);
    if (choice.step === "model") {
      return ask("subagent_model", "Which model should Agentkit's Codex subagents use? Choose inherit or a model id.",
        [option("inherit", "inherit the parent model"), ...models.map((model) => option(model.id, model.label))],
        "--codex-subagent-model", true);
    }
    if (choice.step === "effort") {
      return ask("subagent_effort", "Which reasoning effort should Agentkit's Codex subagents use?",
        [option("inherit", "inherit reasoning effort from the parent"), ...choice.efforts.map((effort) => option(effort, effort))],
        "--codex-subagent-effort");
    }
    flags.push(...codexSubagentFlags(choice.preferences));
  }
  return { step: "done", run_with: flags };
}

function codexSubagentFlags(preferences: CodexSubagentPreferences): string[] {
  return ["--codex-subagent-model", preferences.model ?? "inherit", "--codex-subagent-effort",
    preferences.reasoningEffort ?? "inherit"];
}
