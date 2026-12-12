import { engineeringContext } from "../engineering/context.mjs";
import { errorText } from "../runtime/value.mjs";
const object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
const text = (value) => typeof value === "string" && value ? value : undefined;
/**
 * Turns Kilo's plugin hooks into the hook payloads Agentkit's Analytics recorder reads.
 * Only ids, tool names, tool input paths and timings are passed on: never prompts or tool output.
 * Analytics is observational, so every failure here is swallowed.
 */
function analytics(directory) {
    // Loaded on demand so a partial install without the recorder still leaves Kilo working.
    let recordHook;
    // A missing recorder cannot be simulated in-process: the import resolves relative to this file.
    /* node:coverage ignore next */
    const ready = import("../telemetry/record.mjs").then((module) => { recordHook = module.recordHook; }, () => undefined);
    const sessions = new Map();
    const tools = new Map();
    const rootOf = (id) => {
        for (let current = id, hops = 0; hops < 16; hops++) {
            const parent = sessions.get(current)?.parentID;
            if (!parent)
                return current;
            current = parent;
        }
        return id;
    };
    const send = (id, payload) => {
        try {
            const root = rootOf(id);
            const info = sessions.get(root);
            const cwd = info?.cwd ?? directory;
            recordHook?.("kilo", { session_id: root, ...(cwd ? { cwd } : {}), ...(root === id ? {} : { agent_id: id }),
                ...(info?.turns ? { turn_id: `turn-${info.turns}` } : {}), ...payload });
        }
        catch {
            // Kilo keeps control when recording fails.
        }
    };
    const open = (id, parentID, cwd) => {
        const known = sessions.get(id);
        if (known)
            return known;
        if (sessions.size > 1000)
            sessions.clear();
        const info = { turns: 0, ...(parentID ? { parentID } : {}), ...(cwd ? { cwd } : {}) };
        sessions.set(id, info);
        send(id, { hook_event_name: parentID ? "SubagentStart" : "SessionStart" });
        return info;
    };
    const finish = (id, failed) => {
        const info = sessions.get(id);
        if (!info)
            return;
        if (info.parentID) {
            if (!info.ended)
                send(id, { hook_event_name: "SubagentStop", status: failed ? "error" : "completed" });
            info.ended = true;
        }
        else
            send(id, { hook_event_name: "Stop", ...(failed ? { status: "error" } : {}) });
    };
    const toolKey = (session, call) => `${session}:${call}`;
    const start = (session, call, tool, args) => {
        open(session);
        if (tools.size > 1000)
            tools.clear();
        tools.set(toolKey(session, call), { input: object(args), at: Date.now() });
        send(session, { hook_event_name: "PreToolUse", tool_name: tool, tool_use_id: call, tool_input: object(args) });
    };
    const end = (session, call, tool, args, failed) => {
        const started = tools.get(toolKey(session, call));
        tools.delete(toolKey(session, call));
        send(session, { hook_event_name: failed ? "PostToolUseFailure" : "PostToolUse", tool_name: tool, tool_use_id: call,
            tool_input: started?.input ?? object(args), ...(started ? { duration_ms: Date.now() - started.at } : {}) });
    };
    const guard = (run) => async (...args) => {
        try {
            await ready;
            run(...args);
        }
        catch { /* Recording must never reach Kilo. */ }
    };
    return {
        prompt: guard((input) => {
            const id = text(object(input)?.sessionID);
            if (!id)
                return;
            const info = open(id);
            info.turns++;
            if (!info.parentID)
                send(id, { hook_event_name: "UserPromptSubmit" });
        }),
        before: guard((input, output) => {
            const call = object(input);
            const session = text(call?.sessionID);
            const id = text(call?.callID);
            if (session && id)
                start(session, id, call?.tool, object(output)?.args);
        }),
        after: guard((input, output) => {
            const call = object(input);
            const session = text(call?.sessionID);
            const id = text(call?.callID);
            if (session && id)
                end(session, id, call?.tool, call?.args ?? object(output)?.args, false);
        }),
        event: guard((input) => {
            const event = object(object(input)?.event);
            const properties = object(event?.properties);
            switch (event?.type) {
                case "session.created": {
                    const info = object(properties?.info);
                    const id = text(info?.id);
                    if (id)
                        open(id, text(info?.parentID), text(info?.directory));
                    break;
                }
                case "session.idle":
                case "session.error": {
                    const id = text(properties?.sessionID);
                    if (id)
                        finish(id, event.type === "session.error");
                    break;
                }
                case "session.deleted": {
                    const id = text(object(properties?.info)?.id);
                    const info = id ? sessions.get(id) : undefined;
                    if (id && info && !info.parentID)
                        send(id, { hook_event_name: "SessionEnd" });
                    if (id && info?.parentID)
                        finish(id, false);
                    break;
                }
                case "message.part.updated": {
                    // A tool that throws never reaches `tool.execute.after`, so its failure is read from the message part.
                    const part = object(properties?.part);
                    const state = object(part?.state);
                    const session = text(part?.sessionID);
                    const call = text(part?.callID);
                    if (part?.type === "tool" && state?.status === "error" && session && call)
                        end(session, call, part.tool, state.input, true);
                    break;
                }
            }
        }),
    };
}
async function server({ client, directory }, loadContext = engineeringContext) {
    const record = analytics(directory);
    async function appendContext(session, output) {
        if (!session)
            return;
        async function* parentIds() {
            const seen = new Set([session]);
            let current = session;
            while (current) {
                const parent = await client.session.get({ path: { id: current } })
                    .then((result) => result.data?.parentID, () => undefined);
                if (!parent || seen.has(parent))
                    return;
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
        if (context)
            output.push(context);
    }
    return {
        event: record.event,
        "tool.execute.before": record.before,
        "tool.execute.after": record.after,
        "chat.message": async ({ sessionID }, { parts }) => {
            await record.prompt({ sessionID });
            const prompt = parts.filter((part) => part.type === "text" && !part.synthetic && !part.ignored)
                .map((part) => part.text ?? "").join("\n");
            await loadContext("kilo", { session_id: sessionID, prompt }, "UserPromptSubmit").catch((error) => {
                console.error(`Agentkit Kilo mode update failed: ${errorText(error)}`);
                return "";
            });
        },
        "experimental.chat.system.transform": async ({ sessionID }, { system }) => {
            await appendContext(sessionID, system);
        },
        "experimental.session.compacting": async ({ sessionID }, { context }) => {
            await appendContext(sessionID, context);
        },
    };
}
export default { id: "agentkit-engineering-mode", server };
