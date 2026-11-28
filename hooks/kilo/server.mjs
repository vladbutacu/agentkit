import { engineeringContext } from "../engineering/engineering-mode.mjs";
async function server({ client }) {
    async function appendContext(session, output) {
        if (!session)
            return;
        const parent = await client.session.get({ path: { id: session } }).then((result) => result.data?.parentID, () => undefined);
        const context = await engineeringContext("kilo", {
            session_id: session, ...(parent ? { parent_session_id: parent } : {}),
        }, "SessionStart").catch(() => "");
        if (context)
            output.push(context);
    }
    return {
        "chat.message": async ({ sessionID }, { parts }) => {
            const prompt = parts.filter((part) => part.type === "text" && !part.synthetic && !part.ignored)
                .map((part) => part.text ?? "").join("\n");
            await engineeringContext("kilo", { session_id: sessionID, prompt }, "UserPromptSubmit").catch(() => "");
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
