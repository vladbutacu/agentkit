import { open } from "node:fs/promises";
import { isRecord } from "../runtime/value.mjs";

export async function codexStats(path: string | undefined): Promise<string> {
  const fields: string[] = [];
  let completed = 0;
  let transcriptUnavailable = false;
  let tokens: Record<string, unknown> = {};
  if (path) {
    try {
      await using transcript = await open(path, "r");
      for await (const line of transcript.readLines()) {
        let record: unknown;
        try {
          record = JSON.parse(line);
        } catch {
          continue;
        }
        if (!isRecord(record) || record.type !== "event_msg" || !isRecord(record.payload)) continue;
        const { type, info } = record.payload;
        if (type === "task_complete" || type === "turn_completed") completed++;
        if (type === "token_count" && isRecord(info) && isRecord(info.total_token_usage)) {
          tokens = info.total_token_usage;
        }
      }
    } catch {
      // A transcript may be unavailable when the host rotates it.
      transcriptUnavailable = true;
    }
  }
  if (transcriptUnavailable) fields.push("Codex transcript unavailable.");
  for (const [label, key] of [["Total tokens", "total_tokens"], ["Output tokens", "output_tokens"]] as const) {
    const value = tokens[key];
    if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
      fields.push(`${label}: ${value.toLocaleString("en-US")}`);
    }
  }
  if (completed) fields.push(`Completed turns: ${completed.toLocaleString("en-US")}`);
  return ["Agentkit session stats", ...fields, "Other metrics are unavailable from this Codex session."].join("\n");
}
