import { engineeringContext } from "../engineering/context.mjs";
import { errorText } from "../runtime/value.mjs";

type Session = { sessionID: string };
type Part = { type: string; text?: string; synthetic?: boolean; ignored?: boolean };
type Input = {
  client: { session: { get(input: { path: { id: string } }): Promise<{ data?: { parentID?: string | null } }> } };
};

async function server({ client }: Input, loadContext = engineeringContext) {
  async function appendContext(session: string | undefined, output: string[]): Promise<void> {
    if (!session) return;
    async function* parentIds(): AsyncGenerator<string> {
      const seen = new Set([session]);
      let current = session;
      while (current) {
        const parent = await client.session.get({ path: { id: current } })
          .then((result) => result.data?.parentID, () => undefined);
        if (!parent || seen.has(parent)) return;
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
    if (context) output.push(context);
  }

  return {
    "chat.message": async ({ sessionID }: Session, { parts }: { parts: readonly Part[] }) => {
      const prompt = parts.filter((part) => part.type === "text" && !part.synthetic && !part.ignored)
        .map((part) => part.text ?? "").join("\n");
      await loadContext("kilo", { session_id: sessionID, prompt }, "UserPromptSubmit").catch((error) => {
        console.error(`Agentkit Kilo mode update failed: ${errorText(error)}`);
        return "";
      });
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
