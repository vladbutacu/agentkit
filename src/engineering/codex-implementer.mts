import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "smol-toml";

const profileName = "agentkit-implementer";
const role = "implementer";
const efforts = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
const profileSource = fileURLToPath(new URL("../../hooks/runtime/profiles/codex", import.meta.url));

export class ProfileUnavailable extends Error {}

type Profile = {
  requestedName: string;
  name: string;
  role: string;
  model: string;
  reasoningEffort: string;
  source: string;
};

function read(directory: string, name: string): Omit<Profile, "requestedName" | "role"> {
  if (!/^[a-z][a-z0-9-]*$/u.test(name)) throw new Error(`Invalid Codex profile name: ${JSON.stringify(name)}`);
  const source = join(directory, `${name}.config.toml`);
  if (!statSync(source, { throwIfNoEntry: false })?.isFile()) {
    throw new ProfileUnavailable(`Codex profile ${JSON.stringify(name)} is unavailable at ${source}`);
  }
  let config;
  try {
    config = parse(readFileSync(source, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read Codex profile ${JSON.stringify(name)}: ${String(error)}`, { cause: error });
  }
  const unknown = Object.keys(config).filter((key) => key !== "model" && key !== "model_reasoning_effort").sort();
  if (unknown.length) throw new Error(`Unsupported Codex profile settings: ${unknown.join(", ")}`);
  const { model, model_reasoning_effort: reasoningEffort } = config;
  if (typeof model !== "string" || !model.trim()) throw new Error("Codex profile requires a non-empty model");
  if (typeof reasoningEffort !== "string" || !efforts.has(reasoningEffort)) {
    throw new Error("Codex profile requires a supported model_reasoning_effort");
  }
  return { name, model, reasoningEffort, source };
}

export function loadProfile(
  directory = profileSource,
  { name = profileName, fallback }: { name?: string; fallback?: string } = {},
): Profile {
  try {
    return { requestedName: name, role, ...read(directory, name) };
  } catch (error) {
    if (!(error instanceof ProfileUnavailable) || fallback === undefined) throw error;
    return { requestedName: name, role, ...read(directory, fallback) };
  }
}

export function dispatchEvidence(
  profile: Profile,
  { observedModel, observedEffort }: { observedModel?: string; observedEffort?: string } = {},
) {
  return {
    requested_role: profile.role,
    profile_requested: profile.requestedName,
    profile_resolved: profile.name,
    model_requested: profile.model,
    effort_requested: profile.reasoningEffort,
    model_observed: observedModel || "unknown",
    effort_observed: observedEffort || "unknown",
  };
}
