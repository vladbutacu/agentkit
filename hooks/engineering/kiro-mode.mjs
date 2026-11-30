import { stdin } from "node:process";
import { engineeringContext } from "./context.mjs";
import { isRecord } from "../runtime/value.mjs";
import { errorText } from "../runtime/value.mjs";
async function main() {
    let event;
    try {
        let input = "";
        stdin.setEncoding("utf8");
        for await (const chunk of stdin)
            input += chunk;
        event = JSON.parse(input);
    }
    catch {
        console.error("Agentkit could not process hook input; the host session will continue.");
        return;
    }
    try {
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
    catch (error) {
        console.error(`Agentkit could not prepare engineering context; the host session will continue. ${errorText(error)}`);
    }
}
if (import.meta.main)
    await main();
