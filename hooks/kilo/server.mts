import { engineeringContext } from "../engineering/context.mts";
import { errorText } from "../runtime/value.mts";

type Session = { sessionID: string; messageID?: string };
type Part = { type: string; text?: string; synthetic?: boolean; ignored?: boolean };
type Input = {
  client: { session: { get(input: { path: { id: string } }): Promise<{ data?: { parentID?: string | null } }> } };
  directory?: string;
};
type Payload = Record<string, unknown>;
type Info = { knownRoot?: boolean; parentID?: string; cwd?: string; turn?: string; inferred?: boolean; ended?: boolean };

const object = (value: unknown): Payload | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Payload : undefined;
const text = (value: unknown) => typeof value === "string" && value ? value : undefined;

/**
 * Turns Kilo's plugin hooks into the hook payloads Agentkit's Analytics recorder reads.
 * Only ids, tool names, tool input paths and timings are passed on: never prompts or tool output.
 * Analytics is observational, so every failure here is swallowed.
 */
function analytics(directory: string | undefined) {
  // Loaded on demand so a partial install without the recorder still leaves Kilo working.
  let recordHook: ((host: "kilo", payload: Payload) => void) | undefined;
  // A missing recorder cannot be simulated in-process: the import resolves relative to this file.
  /* node:coverage ignore next */
  const ready = import("../telemetry/record.mts").then((module) => { recordHook = module.recordHook as typeof recordHook; }, () => undefined);
  const sessions = new Map<string, Info>();
  const tools = new Map<string, { input?: unknown; at: number }>();
  const rootOf = (id: string) => {
    for (let current = id, hops = 0; hops < 16; hops++) {
      const parent = sessions.get(current)?.parentID;
      if (!parent) return current;
      current = parent;
    }
    return id;
  };
  const send = (id: string, payload: Payload) => {
    try {
      const root = rootOf(id);
      const info = sessions.get(root);
      const cwd = info?.cwd ?? directory;
      recordHook?.("kilo", { session_id: root, ...(cwd ? { cwd } : {}), ...(root === id ? (info?.knownRoot ? { actor_role: "parent" } : {}) : { agent_id: id }),
        turn_id: info?.turn, inferred_turn: info?.inferred, ...payload });
    } catch {
      // Kilo keeps control when recording fails.
    }
  };
  const open = (id: string, parentID?: string, cwd?: string, created = false) => {
    const known = sessions.get(id);
    if (known) return known;
    if (sessions.size > 1000) sessions.clear();
    const info: Info = { ...(created && !parentID ? { knownRoot: true } : {}), ...(parentID ? { parentID } : {}), ...(cwd ? { cwd } : {}) };
    sessions.set(id, info);
    send(id, { hook_event_name: parentID ? "SubagentStart" : "SessionStart" });
    return info;
  };
  const finish = (id: string, failed: boolean) => {
    const info = sessions.get(id);
    if (!info) return;
    if (info.parentID) {
      if (!info.ended) send(id, { hook_event_name: "SubagentStop", status: failed ? "error" : "completed" });
      info.ended = true;
    } else send(id, { hook_event_name: "Stop", ...(failed ? { status: "error" } : {}) });
  };
  const toolKey = (session: string, call: string) => `${session}:${call}`;
  const start = (session: string, call: string, tool: unknown, args: unknown) => {
    open(session);
    if (tools.size > 1000) tools.clear();
    tools.set(toolKey(session, call), { input: object(args), at: Date.now() });
    send(session, { hook_event_name: "PreToolUse", tool_name: tool, tool_use_id: call, tool_input: object(args) });
  };
  const end = (session: string, call: string, tool: unknown, args: unknown, failed: boolean, response?: Payload) => {
    const started = tools.get(toolKey(session, call));
    tools.delete(toolKey(session, call));
    send(session, { hook_event_name: failed ? "PostToolUseFailure" : "PostToolUse", tool_name: tool, tool_use_id: call,
      tool_input: started?.input ?? object(args), tool_response: response, ...(started ? { duration_ms: Date.now() - started.at } : {}) });
  };
  const guard = <A extends unknown[]>(run: (...args: A) => void) => async (...args: A) => {
    try { await ready; run(...args); } catch { /* Recording must never reach Kilo. */ }
  };

  return {
    prompt: guard((input: unknown) => {
      const id = text(object(input)?.sessionID);
      if (!id) return;
      const info = open(id);
      const message = text(object(input)?.messageID);
      info.turn = message ?? crypto.randomUUID();
      info.inferred = !message;
      if (!info.parentID) send(id, { hook_event_name: "UserPromptSubmit" });
    }),
    before: guard((input: unknown, output: unknown) => {
      const call = object(input);
      const session = text(call?.sessionID);
      const id = text(call?.callID);
      if (session && id) start(session, id, call?.tool, object(output)?.args);
    }),
    after: guard((input: unknown, output: unknown) => {
      const call = object(input);
      const session = text(call?.sessionID);
      const id = text(call?.callID);
      if (session && id) end(session, id, call?.tool, call?.args ?? object(output)?.args, false, { truncated: object(output)?.truncated, metadata: object(output)?.metadata });
    }),
    event: guard((input: unknown) => {
      const event = object(object(input)?.event);
      const properties = object(event?.properties);
      switch (event?.type) {
        case "session.created": {
          const info = object(properties?.info);
          const id = text(info?.id);
          if (id) open(id, text(info?.parentID), text(info?.directory), true);
          break;
        }
        case "session.idle":
        case "session.error": {
          const id = text(properties?.sessionID);
          if (id) finish(id, event.type === "session.error");
          break;
        }
        case "session.deleted": {
          const id = text(object(properties?.info)?.id);
          const info = id ? sessions.get(id) : undefined;
          if (id && info && !info.parentID) send(id, { hook_event_name: "SessionEnd" });
          if (id && info?.parentID) finish(id, false);
          break;
        }
        case "message.part.updated": {
          // A tool that throws never reaches `tool.execute.after`, so its failure is read from the message part.
          const part = object(properties?.part);
          const state = object(part?.state);
          const session = text(part?.sessionID);
          const call = text(part?.callID);
          if (part?.type === "tool" && state?.status === "error" && session && call) end(session, call, part.tool, state.input, true);
          break;
        }
      }
    }),
  };
}

async function server({ client, directory }: Input, loadContext = engineeringContext) {
  const record = analytics(directory);
  async function appendContext(session: string | undefined, output: string[]): Promise<void> {
    if (!session) return;
    async function* parentIds(): AsyncGenerator<string> {
      const seen = new Set([session]);
      let current = session;
      while (current) {
        const parent = await client.session.get({ path: { id: current } })
          .then((result) => result.data?.parentID, () => undefined);
        if (!parent || seen.has(parent)) return;
        seen.add(parent);
        yield parent;
        current = parent;
      }
    }
    const context = await loadContext("kilo", {
      session_id: session, parent_session_ids: parentIds(),
    }, "SessionStart").catch((error) => {
      console.error(`Agentkit Kilo context load failed: ${errorText(error)}`);
      return "";
    });
    if (context) output.push(context);
  }

  return {
    event: record.event,
    "tool.execute.before": record.before,
    "tool.execute.after": record.after,
    "chat.message": async ({ sessionID, messageID }: Session, { parts }: { parts: readonly Part[] }) => {
      await record.prompt({ sessionID, messageID });
      const prompt = parts.filter((part) => part.type === "text" && !part.synthetic && !part.ignored)
        .map((part) => part.text ?? "").join("\n");
      await loadContext("kilo", { session_id: sessionID, prompt }, "UserPromptSubmit").catch((error) => {
        console.error(`Agentkit Kilo mode update failed: ${errorText(error)}`);
        return "";
      });
    },
    "experimental.chat.system.transform": async ({ sessionID }: Partial<Session>, { system }: { system: string[] }) => {
      await appendContext(sessionID, system);
    },
    "experimental.session.compacting": async ({ sessionID }: Session, { context }: { context: string[] }) => {
      await appendContext(sessionID, context);
    },
  };
}

export default { id: "agentkit-engineering-mode", server };
