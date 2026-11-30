import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { proseInstruction } from "../runtime/prose-instruction.mjs";
import { errorText, isRecord } from "../runtime/value.mjs";
import { isEngineeringMode, modeContext, type EngineeringMode } from "./mode-policy.mjs";

const rules = new URL("../../skills/engineering/references/engineering-mode.md", import.meta.url);
const sharedInstructions = new URL("../../instructions/global.md", import.meta.url);
const command = /^\/(?:agentkit:)?engineering-mode (off|lite|full|ultra)$/;

type Host = "claude" | "codex" | "cursor" | "kiro" | "kilo";
type EventKind = "SessionStart" | "UserPromptSubmit" | "SubagentStart";
type ModeEvent = {
  session_id?: unknown;
  parent_session_id?: unknown;
  parent_session_ids?: unknown;
  prompt?: unknown;
};

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return typeof value === "object" && value !== null &&
    typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === "function";
}

async function publishLevel(path: string, level: EngineeringMode): Promise<void> {
  const directory = await mkdtemp(join(dirname(path), ".agentkit-mode-"));
  const staged = join(directory, "level");
  let publishError: unknown;
  try {
    await writeFile(staged, level);
    await rename(staged, path);
  } catch (error) {
    publishError = error;
    throw error;
  } finally {
    try {
      await rm(directory, { recursive: true, force: true });
    } catch (cleanupError) {
      if (publishError === undefined) throw new Error(`Could not clean session mode staging directory ${directory}.`, { cause: cleanupError });
      const detail = (error: unknown) => error instanceof Error ? error.message : String(error);
      throw new AggregateError(
        [publishError, cleanupError],
        `Could not publish session mode: ${detail(publishError)}. Could not clean staging directory ${directory}: ${detail(cleanupError)}.`,
      );
    }
  }
}

async function savedLevel(path: string): Promise<EngineeringMode | undefined> {
  try {
    const level = await readFile(path, "utf8");
    return isEngineeringMode(level) ? level : undefined;
  } catch (error) {
    if (!isRecord(error) || error.code !== "ENOENT") throw error;
    return undefined;
  }
}

export async function engineeringContext(
  host: Host,
  event: ModeEvent,
  kind: EventKind,
  readSharedInstructions = () => readFile(sharedInstructions, "utf8"),
  readRules = () => readFile(rules, "utf8"),
): Promise<string> {
  const { session_id: session } = event;
  if (typeof session !== "string" || !session) return "";

  const state = process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state");
  const pathFor = (id: string) => join(state, "agentkit", "engineering-mode", host, createHash("sha256").update(id).digest("hex"));
  const path = pathFor(session);
  let level;
  if (kind === "UserPromptSubmit") {
    const prompt = typeof event.prompt === "string" ? event.prompt.trim() : "";
    const requested = command.exec(prompt)?.[1];
    if (!isEngineeringMode(requested)) return "";
    level = requested;
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await publishLevel(path, level);
  } else {
    const parent = event.parent_session_id;
    const ancestors = Array.isArray(event.parent_session_ids) || isAsyncIterable(event.parent_session_ids)
      ? event.parent_session_ids
      : typeof parent === "string" && parent && parent !== session ? [parent] : [];
    level = await savedLevel(path) ?? await (async () => {
      for await (const candidate of ancestors) {
        if (typeof candidate !== "string" || !candidate || candidate === session) continue;
        const ancestor = candidate;
        const inherited = await savedLevel(pathFor(ancestor));
        if (inherited !== undefined) return inherited;
      }
      return undefined;
    })() ?? "full";
  }
  // Kiro loads the rule from its global steering file.
  let prose = "";
  if (host !== "kiro" && kind !== "UserPromptSubmit") {
    const instructions = await readSharedInstructions().catch((error) => {
      console.error(`Agentkit could not read shared writing instructions: ${errorText(error)}`);
      return "";
    });
    prose = proseInstruction(instructions);
  }
  const ruleText = level === "off" ? "" : (await readRules()).trim();
  return modeContext(level, ruleText, prose);
}
