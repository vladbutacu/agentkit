export const standardCodexEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;

export type CodexReasoningEffort = typeof standardCodexEfforts[number];
export type CodexSubagentPreferences = { model?: string | null; reasoningEffort?: string | null };
export type CodexModel = { id: string; label: string; efforts: string[] };

export function selectedCodexSubagentPreferences(
  files: InstallerFiles, requested: { model?: string; reasoningEffort?: string } | undefined,
): CodexSubagentPreferences {
  const saved = readJson(join(files.state, "subagent-preferences.json"));
  const model = requested?.model === undefined ? saved.model : requested.model === "inherit" ? null : requested.model;
  const reasoningEffort = requested?.reasoningEffort === undefined
    ? saved.reasoningEffort
    : requested.reasoningEffort === "inherit" ? null : requested.reasoningEffort;
  if (model !== undefined && model !== null && typeof model !== "string") throw new Error("Invalid saved Codex model id");
  if (reasoningEffort !== undefined && reasoningEffort !== null && typeof reasoningEffort !== "string") {
    throw new Error("Invalid saved Codex reasoning effort");
  }
  return validateCodexSubagentPreferences({
    model: model as string | null | undefined,
    reasoningEffort: reasoningEffort as string | null | undefined,
  }, []);
}

export function validateRequestedCodexSubagentPreferences(requested: { model?: string; reasoningEffort?: string }): void {
  const model = requested.model === undefined || requested.model === "inherit" ? null : requested.model;
  const reasoningEffort = requested.reasoningEffort === undefined || requested.reasoningEffort === "inherit"
    ? null : requested.reasoningEffort;
  validateCodexSubagentPreferences({ model, reasoningEffort }, []);
}

export function saveCodexSubagentPreferences(files: InstallerFiles, preferences: CodexSubagentPreferences): void {
  files.writeStateJson("subagent-preferences.json", {
    model: preferences.model ?? null,
    reasoningEffort: preferences.reasoningEffort ?? null,
  });
}

export function validateCodexModelId(value: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value)) throw new Error("Invalid Codex model id");
  return value;
}

export function validateCodexEffort(value: string, model?: CodexModel): string {
  if (!standardCodexEfforts.includes(value as CodexReasoningEffort) || (model && !model.efforts.includes(value))) {
    throw new Error(`Unsupported reasoning effort: ${value}`);
  }
  return value;
}

export function validateCodexSubagentPreferences(
  preferences: CodexSubagentPreferences, models: readonly CodexModel[],
): CodexSubagentPreferences {
  const modelId = preferences.model == null ? null : validateCodexModelId(preferences.model);
  const model = modelId === null ? undefined : models.find((entry) => entry.id === modelId);
  const reasoningEffort = preferences.reasoningEffort == null
    ? null
    : validateCodexEffort(preferences.reasoningEffort, model);
  return { model: modelId, reasoningEffort };
}
import { join } from "node:path";
import { readJson, type InstallerFiles } from "./files.mts";
