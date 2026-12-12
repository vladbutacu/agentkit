import { stdin } from "node:process";
import { engineeringContext } from "./context.mjs";
import { isRecord } from "../runtime/value.mjs";
import { errorText } from "../runtime/value.mjs";
export async function main(source = stdin) {
    let event;
    try {
        let input = "";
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
// Runs only when this file is started as a script; `main` holds the behaviour and is tested directly.
/* node:coverage ignore next */
if (import.meta.main)
    await main();
