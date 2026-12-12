import { isRecord } from "../runtime/value.mjs";
const vibeEvents = new Map([
    ["session_start", "SessionStart"], ["session_end", "SessionEnd"], ["pre_agent", "UserPromptSubmit"],
    ["post_agent", "Stop"], ["post_tool", "PostToolUse"],
]);
// Vibe names a builtin by its group and tool, such as `file_system.bash`. Analytics knows the short names.
const vibeTools = new Map([
    ["skill.read", "skill"], ["agents.spawn", "subagent"], ["subagent.spawn", "subagent"],
    ["file_system.search_replace", "edit"], ["file_system.edit", "edit"], ["vibe.web_fetch", "web_fetch"], ["vibe.web_search", "web_search"],
]);
function vibeToolName(value) {
    if (typeof value !== "string")
        return value;
    const known = vibeTools.get(value);
    if (known)
        return known;
    // An MCP tool is `mcp_<server>.<tool>`; Analytics counts the `mcp__` prefix.
    if (value.startsWith("mcp_"))
        return `mcp__${value.slice(4).replace(".", "__")}`;
    return value.slice(value.lastIndexOf(".") + 1);
}
/** Mistral Vibe command hooks (https://docs.mistral.ai/vibe/code/cli/hooks) as Claude-style hook payloads.
 * The prompt, the response and the tool output are dropped here. A subagent's events join its parent's session. */
export function fromVibe(payload) {
    if (!isRecord(payload) || typeof payload.hook_event_name !== "string")
        return;
    const parent = typeof payload.parent_session_id === "string" && payload.parent_session_id ? payload.parent_session_id : undefined;
    const name = vibeEvents.get(payload.hook_event_name);
    if (!name)
        return;
    const result = { hook_event_name: name, session_id: parent ?? payload.session_id, cwd: payload.cwd };
    if (parent) {
        if (name === "SessionStart" || name === "SessionEnd")
            return;
        result.agent_id = payload.session_id;
        result.agent_type = payload.agent_name;
        if (name === "UserPromptSubmit")
            result.hook_event_name = "SubagentStart";
        else if (name === "Stop")
            result.hook_event_name = "SubagentStop";
    }
    if (name === "UserPromptSubmit" || name === "Stop")
        result.turn_id = payload.turn_id;
    if (name === "PostToolUse") {
        result.tool_name = vibeToolName(payload.tool_name);
        result.tool_use_id = payload.tool_call_id;
        result.tool_input = payload.tool_input;
        if (payload.tool_status === "failure")
            result.hook_event_name = "PostToolUseFailure";
    }
    return result;
}
const freehandEvents = new Map([["on_session_start", "SessionStart"], ["post_bash", "PostToolUse"], ["post_turn", "Stop"]]);
/** Freehand hooks (src/freehand/hooks.py in microsoft/FreeHand) as Claude-style hook payloads.
 * `pre_bash` is skipped: it blocks the command on a failure and carries nothing `post_bash` lacks. */
export function fromFreehand(payload) {
    if (!isRecord(payload) || typeof payload.event !== "string")
        return;
    const name = freehandEvents.get(payload.event);
    if (!name)
        return;
    const result = { hook_event_name: name, session_id: payload.session, cwd: payload.cwd };
    const seconds = payload.event === "post_turn" ? payload.elapsed_s : payload.duration_s;
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0)
        result.duration_ms = Math.round(seconds * 1000);
    if (name === "PostToolUse") {
        result.tool_name = "bash";
        result.tool_input = { command: payload.command };
        if (typeof payload.exit_code === "number" && payload.exit_code !== 0)
            result.hook_event_name = "PostToolUseFailure";
    }
    if (name === "Stop" && payload.status === "error")
        result.status = "error";
    return result;
}
