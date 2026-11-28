import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  DREAM_TIME, keptInstructionFiles, requestedPlugins, storedSelection, validateDream,
  type DreamAnswer, type Manifest, type Runners,
} from "./choices.mts";
import type { InstructionMode } from "./instructions.mts";
import type { InstallPaths } from "./paths.mts";

type Option = { value: string; label: string };
type QuestionStep = "plugins" | "dream_tool" | "dream_model" | "dream_time" | "instructions";
type Question<S extends QuestionStep = QuestionStep> = {
  step: S; question: string; options: Option[]; flag: string; free_text: boolean; multiple: boolean;
};
export type WizardStep = Question | { step: "done"; run_with: string[] };
export type WizardAnswers = { plugins?: string | null; dream?: DreamAnswer | null; instructions?: InstructionMode | null };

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

export function nextStep(
  paths: InstallPaths, manifest: Manifest, answers: WizardAnswers, foreign: readonly string[], available: Runners,
): WizardStep {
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

  if (selected.has("obsidian") && (answers.dream || !existsSync(join(paths.state, "dream.json")))) {
    const step = dreamSteps(answers.dream ?? {}, available);
    if (!Array.isArray(step)) return step;
    flags.push(...step);
  }
  if (answers.instructions) flags.push("--instructions", answers.instructions);
  else {
    const kept = keptInstructionFiles(paths.state);
    if (foreign.some((path) => !kept.has(path))) {
      return ask("instructions", "Some instruction files already hold your own text. What should agentkit do?",
        [option("keep", "leave them as they are, without agentkit's instructions"),
          option("append", "add agentkit's instructions below yours"),
          option("replace", "use only agentkit's; yours are backed up first")], "--instructions");
    }
  }
  return { step: "done", run_with: flags };
}
