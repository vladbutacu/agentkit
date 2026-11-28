import { stdin } from "node:process";
import { engineeringContext } from "./engineering-mode.mjs";
import { isRecord } from "./session-stats.mjs";
try {
    let input = "";
    stdin.setEncoding("utf8");
    for await (const chunk of stdin)
        input += chunk;
    const event = JSON.parse(input);
    if (isRecord(event) && typeof event.hook_event_name === "string") {
        const trigger = event.hook_event_name.toLowerCase();
        const kind = trigger === "sessionstart" || trigger === "agentspawn" || trigger === "postcompact" ? "SessionStart"
            : trigger === "userpromptsubmit" ? "UserPromptSubmit" : undefined;
        if (kind) {
            const prompt = typeof event.prompt === "string" && event.prompt.trim() ? event.prompt : process.env.USER_PROMPT;
            const context = await engineeringContext("kiro", { ...event, prompt }, kind);
            if (context)
                console.log(context);
        }
    }
}
catch {
    // Hook errors must leave the session usable.
}
