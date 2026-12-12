import { spawn as crossSpawn } from "cross-spawn";
import { homedir } from "node:os";
import { isRecord } from "../runtime/value.mts";

/** What Codex reports about Agentkit's plugin hooks. Codex skips a hook until the person trusts its current contents. */
export type CodexHookTrust =
  | { status: "trusted"; total: number }
  | { status: "needs-review"; total: number; pending: number }
  | { status: "unknown" };

const timeoutMs = 5_000;
const maxOutputChars = 4 * 1024 * 1024;
const pluginId = "agentkit@agentkit";

/** Count Agentkit hooks by trust state from a Codex `hooks/list` response. */
export function summarizeCodexHooks(response: unknown): CodexHookTrust {
  if (!isRecord(response) || !isRecord(response.result) || !Array.isArray(response.result.data)) return { status: "unknown" };
  const seen = new Map<string, string>();
  for (const entry of response.result.data) {
    if (!isRecord(entry) || !Array.isArray(entry.hooks)) continue;
    for (const hook of entry.hooks) {
      if (!isRecord(hook) || hook.pluginId !== pluginId || typeof hook.key !== "string" || typeof hook.trustStatus !== "string") continue;
      seen.set(hook.key, hook.trustStatus);
    }
  }
  if (!seen.size) return { status: "unknown" };
  const pending = [...seen.values()].filter(status => status === "untrusted" || status === "modified").length;
  return pending ? { status: "needs-review", total: seen.size, pending } : { status: "trusted", total: seen.size };
}

/** Ask the local Codex app server for the trust state of Agentkit's hooks. Any failure reports `unknown`. */
export function readCodexHookTrust(command = "codex"): Promise<CodexHookTrust> {
  return new Promise(resolve => {
    let output = "";
    let received = 0;
    let listed = false;
    let result: CodexHookTrust | undefined;
    let forceTimer: NodeJS.Timeout | undefined;
    const child = (() => {
      try {
        return crossSpawn(command, ["app-server"], { cwd: homedir(), stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
      } catch {
        return undefined;
      }
    })();
    if (!child) { resolve({ status: "unknown" }); return; }
    const finish = (value: CodexHookTrust) => {
      // Several failure signals can arrive for one child; only the first decides the answer.
      /* node:coverage ignore next */
      if (result !== undefined) return;
      result = value;
      child.stdin.end();
      child.kill();
      forceTimer = setTimeout(() => { if (child.exitCode === null) child.kill("SIGKILL"); }, 250);
    };
    const timer = setTimeout(() => finish({ status: "unknown" }), timeoutMs);
    child.on("error", () => finish({ status: "unknown" }));
    child.stdin.on("error", () => finish({ status: "unknown" }));
    child.once("close", () => {
      clearTimeout(timer);
      if (forceTimer) clearTimeout(forceTimer);
      resolve(result ?? { status: "unknown" });
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (result !== undefined) return;
      received += chunk.length;
      if (received > maxOutputChars) { finish({ status: "unknown" }); return; }
      output += chunk;
      for (;;) {
        const end = output.indexOf("\n");
        if (end < 0) break;
        const line = output.slice(0, end);
        output = output.slice(end + 1);
        let message: unknown;
        try { message = JSON.parse(line); } catch { continue; }
        if (!isRecord(message)) continue;
        if (message.id === 1 && !listed) {
          listed = true;
          child.stdin.write(`${JSON.stringify({ method: "initialized" })}\n`);
          child.stdin.write(`${JSON.stringify({ id: 2, method: "hooks/list", params: { cwds: [homedir()] } })}\n`);
        } else if (message.id === 2) {
          finish(summarizeCodexHooks(message));
          return;
        }
      }
    });
    child.stdin.write(`${JSON.stringify({ id: 1, method: "initialize", params: { clientInfo: { name: "agentkit", version: "1" } } })}\n`);
  });
}
