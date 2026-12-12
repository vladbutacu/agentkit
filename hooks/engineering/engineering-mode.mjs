import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { stdin } from "node:process";
import { isRecord } from "../runtime/value.mjs";
import { errorText } from "../runtime/value.mjs";
import { engineeringContext } from "./context.mjs";
import { codexStats } from "./session-stats.mjs";
import { isDashboardCommand } from "../telemetry/commands.mjs";
export async function main(args = process.argv, source = stdin) {
    const host = args[2] ?? "claude";
    if (host !== "claude" && host !== "codex" && host !== "cursor")
        return;
    let input;
    let event;
    try {
        input = "";
        source.setEncoding("utf8");
        for await (const chunk of source)
            input += chunk;
        event = JSON.parse(input);
    }
    catch {
        console.error("Agentkit could not process hook input; the host session will continue.");
        return;
    }
    try {
        if (!isRecord(event))
            return;
        const kind = event.hook_event_name;
        if (host === "cursor") {
            if (kind !== "sessionStart" && kind !== "beforeSubmitPrompt")
                return;
            const cursorEvent = { session_id: event.conversation_id ?? event.session_id, prompt: event.prompt };
            const change = kind === "beforeSubmitPrompt" ? await engineeringContext(host, cursorEvent, "UserPromptSubmit") : "";
            const context = change || await engineeringContext(host, cursorEvent, "SessionStart");
            console.log(JSON.stringify({ ...(kind === "beforeSubmitPrompt" ? { continue: true } : {}),
                ...(context ? { additional_context: context } : {}) }));
        }
        else if (host === "codex" && kind === "UserPromptSubmit" && typeof event.prompt === "string" &&
            isDashboardCommand(event.prompt)) {
            const dashboard = join(import.meta.dirname, "..", "telemetry", "dashboard.mjs");
            const result = spawnSync(process.execPath, [dashboard, "--open"], {
                cwd: dirname(dashboard), stdio: "ignore", windowsHide: true, timeout: 10_000,
            });
            console.log(JSON.stringify({ decision: "block", reason: result.status === 0
                    ? "Opened the Agentkit dashboard."
                    : "Could not open the Agentkit dashboard. Open it from a local terminal." }));
        }
        else if (host === "codex" && kind === "UserPromptSubmit" && typeof event.prompt === "string" &&
            ["/agentkit-stats", "show agentkit stats"].includes(event.prompt.trim().toLowerCase())) {
            const transcript = typeof event.transcript_path === "string" ? event.transcript_path : undefined;
            console.log(JSON.stringify({
                hookSpecificOutput: { hookEventName: kind,
                    additionalContext: "Report these session metrics to the user.\n" + await codexStats(transcript) },
            }));
        }
        else if (kind === "SessionStart" || kind === "UserPromptSubmit" || kind === "SubagentStart") {
            const context = await engineeringContext(host, event, kind);
            if (context)
                console.log(JSON.stringify({
                    hookSpecificOutput: { hookEventName: kind, additionalContext: context },
                }));
        }
    }
    catch (error) {
        console.error(`Agentkit could not prepare engineering context; the host session will continue. ${errorText(error)}`);
    }
}
// Runs only when this file is started as a script; `main` holds the behaviour and is tested directly.
/* node:coverage ignore next */
if (import.meta.main)
    await main();
