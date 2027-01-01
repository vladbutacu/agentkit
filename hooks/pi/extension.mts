import { recordHook } from "../telemetry/record.mts";

type Event = Record<string, unknown>;
type Context = { cwd?: string; sessionManager?: { getSessionId?(): string; getCwd?(): string } };
type Pi = { on(name: string, handler: (event: Event, ctx: Context) => unknown): void };

const record = (value: unknown): Event | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Event : undefined;

/** Turns Pi extension events into the hook payloads Agentkit's Analytics recorder reads. */
export default function agentkit(pi: Pi): void {
  let turn: string | undefined;
  // `before_agent_start` sees the expanded prompt; the raw `/skill:name` text arrives only in `input`.
  let typed: string | undefined;
  // Pi reports a tool's arguments only when it starts, and Analytics reads paths from them when it ends.
  const started = new Map<unknown, Event | undefined>();
  const send = (ctx: Context, payload: Event) => {
    try {
      const session = ctx.sessionManager?.getSessionId?.();
      if (!session) return;
      const cwd = ctx.sessionManager?.getCwd?.() ?? ctx.cwd;
      recordHook("pi", { session_id: session, turn_id: turn, inferred_turn: !!turn, ...(cwd ? { cwd } : {}), ...payload });
    } catch {
      // Analytics is observational; Pi keeps control when recording fails.
    }
  };
  const subagent = (name: unknown, args: Event | undefined) => name === "subagent" && typeof args?.agent === "string" ? args.agent : undefined;

  pi.on("session_start", (_event, ctx) => send(ctx, { hook_event_name: "SessionStart" }));
  pi.on("session_shutdown", (_event, ctx) => send(ctx, { hook_event_name: "SessionEnd" }));
  pi.on("input", (event) => {
    typed = typeof event.text === "string" ? event.text : undefined;
  });
  pi.on("before_agent_start", (event, ctx) => {
    const prompt = typed ?? (typeof event.prompt === "string" ? event.prompt : "");
    typed = undefined;
    if (event.messageType !== "user") return;
    turn = crypto.randomUUID();
    send(ctx, { hook_event_name: "UserPromptSubmit", prompt });
  });
  pi.on("agent_settled", (_event, ctx) => send(ctx, { hook_event_name: "Stop" }));
  pi.on("tool_execution_start", (event, ctx) => {
    const args = record(event.args);
    if (started.size > 1000) started.clear();
    started.set(event.toolCallId, args);
    send(ctx, { hook_event_name: "PreToolUse", tool_name: event.toolName, tool_use_id: event.toolCallId, tool_input: args });
    const agent = subagent(event.toolName, args);
    if (agent) send(ctx, { hook_event_name: "SubagentStart", agent_type: agent, agent_id: event.toolCallId });
  });
  pi.on("tool_execution_end", (event, ctx) => {
    const args = record(event.args) ?? started.get(event.toolCallId);
    started.delete(event.toolCallId);
    const failed = event.isError === true;
    send(ctx, { hook_event_name: failed ? "PostToolUseFailure" : "PostToolUse", tool_name: event.toolName,
      tool_use_id: event.toolCallId, tool_input: args, tool_response: record(record(event.result)?.details)?.truncation, duration_ms: event.durationMs });
    const agent = subagent(event.toolName, args);
    if (agent) send(ctx, { hook_event_name: "SubagentStop", agent_type: agent, agent_id: event.toolCallId,
      status: failed ? "error" : "completed", duration_ms: event.durationMs });
  });
}
