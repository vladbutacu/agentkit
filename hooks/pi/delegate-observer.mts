import { recordDelegation } from "../telemetry/delegation.mts";

type Pi = { on(name: string, handler: (event: Record<string, unknown>) => void): void };

/** Only assistant response metadata from the explicitly launched run is evidence. */
export default function observer(pi: Pi): void {
  pi.on("message_end", event => {
    const session = process.env.AGENTKIT_PI_RUN;
    const message = event.message;
    if (!session || !message || typeof message !== "object") return;
    const m = message as Record<string, unknown>;
    if (m.role !== "assistant" || m.stopReason === "error" || m.stopReason === "aborted" ||
        !Array.isArray(m.content) || !m.content.some(part => part && typeof part === "object" &&
          part.type === "text" && typeof part.text === "string" && part.text.trim())) return;
    try {
      recordDelegation({ host: "pi", session, key: session, delegate: "pi", phase: "start",
        reply: true, observedModel: typeof m.provider === "string" && typeof m.model === "string" ? m.provider + "/" + m.model : undefined });
    } catch { /* Recording must never interrupt Pi. */ }
  });
}
