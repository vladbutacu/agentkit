import { join } from "node:path";
import { readJson, type InstallerFiles } from "./files.mts";

export const standardCodexEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;
const preferenceFilename = "subagent-preferences.json";

export type CodexReasoningEffort = typeof standardCodexEfforts[number];
export type CodexSubagentPreferencesInput = { model?: string | null; reasoningEffort?: CodexReasoningEffort | null };
export type CodexSubagentPreferences = Required<CodexSubagentPreferencesInput>;
export type CodexModel = { id: string; label: string; efforts: CodexReasoningEffort[] };
export type CodexSubagentAnswer = { model?: string; reasoningEffort?: string };
export type CodexSubagentChoice =
  | { step: "model" }
  | { step: "effort"; efforts: CodexReasoningEffort[] }
  | { step: "done"; preferences: CodexSubagentPreferences };

function resolveCodexSubagentRecord(
  saved: unknown, requested: CodexSubagentAnswer | undefined, models: readonly CodexModel[], askForMissing: boolean,
): CodexSubagentChoice {
  if (saved === null || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Invalid saved Codex preferences");
  const savedRecord = saved as Record<string, unknown>;
  const savedModel = savedRecord.model;
  const savedEffort = savedRecord.reasoningEffort;
  if (savedModel !== undefined && savedModel !== null && typeof savedModel !== "string") {
    throw new Error("Invalid saved Codex model id");
  }
  if (savedEffort !== undefined && savedEffort !== null && typeof savedEffort !== "string") {
    throw new Error("Invalid saved Codex reasoning effort");
  }
  const modelAnswer = requested?.model ?? (Object.hasOwn(savedRecord, "model")
    ? savedModel === null ? "inherit" : savedModel : undefined);
  const effortAnswer = requested?.reasoningEffort ?? (Object.hasOwn(savedRecord, "reasoningEffort")
    ? savedEffort === null ? "inherit" : savedEffort : undefined);
  if (askForMissing && modelAnswer === undefined) return { step: "model" };
  if (modelAnswer !== undefined && typeof modelAnswer !== "string") throw new Error("Invalid saved Codex model id");
  if (effortAnswer !== undefined && typeof effortAnswer !== "string") throw new Error("Invalid saved Codex reasoning effort");

  const modelId = modelAnswer === undefined || modelAnswer === "inherit" ? null : modelAnswer;
  const model = models.find((entry) => entry.id === modelId);
  validateCodexSubagentPreferences({ model: modelId, reasoningEffort: null }, models);
  const savedEffortIsUnsupported = requested?.reasoningEffort === undefined && effortAnswer !== undefined &&
    effortAnswer !== "inherit" && model !== undefined && modelAnswer !== (savedModel ?? "inherit") &&
    (!isCodexReasoningEffort(effortAnswer) || !model.efforts.includes(effortAnswer));
  if (askForMissing && (effortAnswer === undefined || savedEffortIsUnsupported)) {
    return { step: "effort", efforts: model?.efforts ?? [...standardCodexEfforts] };
  }
  const reasoningEffort = effortAnswer === undefined || effortAnswer === "inherit"
    ? null : validateCodexEffort(effortAnswer, model);
  const preferences = validateCodexSubagentPreferences({ model: modelId, reasoningEffort }, models);
  return { step: "done", preferences };
}

export function resolveCodexSubagentChoice(
  stateDirectory: string, requested: CodexSubagentAnswer | undefined, models: readonly CodexModel[], askForMissing: boolean,
): CodexSubagentChoice {
  return resolveCodexSubagentRecord(readJson(join(stateDirectory, preferenceFilename)), requested, models, askForMissing);
}

export function isCodexReasoningEffort(value: unknown): value is CodexReasoningEffort {
  return typeof value === "string" && standardCodexEfforts.includes(value as CodexReasoningEffort);
}

export function selectedCodexSubagentPreferences(
  files: InstallerFiles, requested: { model?: string; reasoningEffort?: string } | undefined,
  models: readonly CodexModel[] = [],
): CodexSubagentPreferences {
  const choice = resolveCodexSubagentChoice(files.state, requested, models, false);
  if (choice.step !== "done") throw new Error("Codex subagent preferences are incomplete");
  return choice.preferences;
}

export function validateRequestedCodexSubagentPreferences(
  requested: { model?: string; reasoningEffort?: string }, models: readonly CodexModel[] = [],
): void {
  const model = requested.model === undefined || requested.model === "inherit" ? null : requested.model;
  const reasoningEffort = requested.reasoningEffort === undefined || requested.reasoningEffort === "inherit"
    ? null : validateCodexEffort(requested.reasoningEffort);
  validateCodexSubagentPreferences({ model, reasoningEffort }, models);
}

export function saveCodexSubagentPreferences(files: InstallerFiles, preferences: CodexSubagentPreferences): void {
  files.writeStateJson(preferenceFilename, {
    model: preferences.model ?? null,
    reasoningEffort: preferences.reasoningEffort ?? null,
  });
}

export function validateCodexModelId(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value)) throw new Error("Invalid Codex model id");
  return value;
}

export function validateCodexEffort(value: string, model?: CodexModel): CodexReasoningEffort {
  if (!isCodexReasoningEffort(value) || (model && !model.efforts.includes(value))) {
    throw new Error(`Unsupported reasoning effort: ${value}`);
  }
  return value;
}

export function validateCodexSubagentPreferences(
  preferences: CodexSubagentPreferencesInput, models: readonly CodexModel[],
): CodexSubagentPreferences {
  const modelId = preferences.model == null ? null : validateCodexModelId(preferences.model);
  const model = modelId === null ? undefined : models.find((entry) => entry.id === modelId);
  if (modelId !== null && models.length > 0 && model === undefined) throw new Error(`Unsupported Codex model: ${modelId}`);
  const reasoningEffort = preferences.reasoningEffort == null
    ? null
    : validateCodexEffort(preferences.reasoningEffort, model);
  return { model: modelId, reasoningEffort };
}
