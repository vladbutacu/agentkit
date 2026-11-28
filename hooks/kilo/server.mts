import { engineeringContext } from "../engineering/engineering-mode.mjs";

type Session = { sessionID: string };
type Part = { type: string; text?: string; synthetic?: boolean; ignored?: boolean };
type Input = {
  client: { session: { get(input: { path: { id: string } }): Promise<{ data?: { parentID?: string | null } }> } };
};

async function server({ client }: Input) {
  async function appendContext(session: string | undefined, output: string[]): Promise<void> {
    if (!session) return;
    const parent = await client.session.get({ path: { id: session } }).then((result) => result.data?.parentID, () => undefined);
    const context = await engineeringContext("kilo", {
      session_id: session, ...(parent ? { parent_session_id: parent } : {}),
    }, "SessionStart").catch(() => "");
    if (context) output.push(context);
  }

  return {
    "chat.message": async ({ sessionID }: Session, { parts }: { parts: readonly Part[] }) => {
      const prompt = parts.filter((part) => part.type === "text" && !part.synthetic && !part.ignored)
        .map((part) => part.text ?? "").join("\n");
      await engineeringContext("kilo", { session_id: sessionID, prompt }, "UserPromptSubmit").catch(() => "");
    },
    "experimental.chat.system.transform": async ({ sessionID }: Partial<Session>, { system }: { system: string[] }) => {
      await appendContext(sessionID, system);
    },
    "experimental.session.compacting": async ({ sessionID }: Session, { context }: { context: string[] }) => {
      await appendContext(sessionID, context);
    },
  };
}

export default { id: "agentkit-engineering-mode", server };
