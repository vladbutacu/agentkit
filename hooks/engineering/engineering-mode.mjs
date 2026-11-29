import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { stdin } from "node:process";
import { proseInstruction } from "../runtime/prose-instruction.mjs";
import { codexStats, isRecord } from "./session-stats.mjs";
const rules = new URL("../../skills/engineering/references/engineering-mode.md", import.meta.url);
const sharedInstructions = new URL("../../instructions/global.md", import.meta.url);
const levels = new Map([
    ["lite", "Call out a smaller option when there is a meaningful tradeoff."],
    ["full", ""],
    ["ultra", "Question unnecessary scope before implementing."],
]);
const dashboardCommands = new Set(["/agentkit-dashboard", "open agentkit dashboard"]);
const command = /^\/(?:agentkit:)?engineering-mode (off|lite|full|ultra)$/;
async function savedLevel(path) {
    try {
        return await readFile(path, "utf8");
    }
    catch (error) {
        if (!isRecord(error) || error.code !== "ENOENT")
            throw error;
        return undefined;
    }
}
export async function engineeringContext(host, event, kind) {
    const { session_id: session } = event;
    if (typeof session !== "string" || !session)
        return "";
    const state = process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state");
    const pathFor = (id) => join(state, "agentkit", "engineering-mode", host, createHash("sha256").update(id).digest("hex"));
    const path = pathFor(session);
    let level;
    if (kind === "UserPromptSubmit") {
        const prompt = typeof event.prompt === "string" ? event.prompt.trim() : "";
        if (host === "codex" && ["/agentkit-stats", "show agentkit stats"].includes(prompt.toLowerCase())) {
            const transcript = typeof event.transcript_path === "string" ? event.transcript_path : undefined;
            return "Report these session metrics to the user.\n" + await codexStats(transcript);
        }
        level = command.exec(prompt)?.[1];
        if (!level)
            return "";
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        await writeFile(path, level);
    }
    else {
        const parent = event.parent_session_id;
        level = await savedLevel(path) ?? (typeof parent === "string" && parent && parent !== session
            ? await savedLevel(pathFor(parent)) : undefined) ?? "full";
    }
    // Kiro loads the rule from its global steering file.
    const prose = host === "kiro" || kind === "UserPromptSubmit" ? "" :
        proseInstruction(await readFile(sharedInstructions, "utf8").catch(() => ""));
    if (level === "off") {
        return ["Agentkit engineering mode: off. Stop applying the previously injected mode.", prose]
            .filter(Boolean).join("\n");
    }
    if (!levels.has(level))
        level = "full";
    return [`Agentkit engineering mode: ${level}.`, (await readFile(rules, "utf8")).trim(), levels.get(level), prose]
        .filter(Boolean).join("\n");
}
async function main() {
    try {
        const host = process.argv[2] ?? "claude";
        if (host !== "claude" && host !== "codex" && host !== "cursor")
            return;
        let input = "";
        stdin.setEncoding("utf8");
        for await (const chunk of stdin)
            input += chunk;
        const event = JSON.parse(input);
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
            dashboardCommands.has(event.prompt.trim().toLowerCase())) {
            const dashboard = join(import.meta.dirname, "..", "telemetry", "dashboard.mjs");
            const result = spawnSync(process.execPath, [dashboard, "--open"], {
                cwd: dirname(dashboard), stdio: "ignore", windowsHide: true, timeout: 10_000,
            });
            console.log(JSON.stringify({ decision: "block", reason: result.status === 0
                    ? "Opened the Agentkit dashboard."
                    : "Could not open the Agentkit dashboard. Open it from a local terminal." }));
        }
        else if (kind === "SessionStart" || kind === "UserPromptSubmit" || kind === "SubagentStart") {
            const context = await engineeringContext(host, event, kind);
            if (context)
                console.log(JSON.stringify({
                    hookSpecificOutput: { hookEventName: kind, additionalContext: context },
                }));
        }
    }
    catch {
        // A malformed or unavailable hook input must leave the host session usable.
    }
}
if (import.meta.main)
    await main();
