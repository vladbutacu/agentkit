import { engineeringContext } from "../engineering/context.mjs";
import { errorText } from "../runtime/value.mjs";
async function server({ client }, loadContext = engineeringContext) {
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
        "chat.message": async ({ sessionID }, { parts }) => {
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
