import { spawn as crossSpawn } from "cross-spawn";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isRecord } from "../../hooks/runtime/value.mts";
import { isCodexReasoningEffort, type CodexModel, type CodexReasoningEffort } from "./subagent-preferences.mts";

const timeoutMs = 3_000;
const maxOutputChars = 2 * 1024 * 1024;

function readModels(value: unknown): CodexModel[] {
  if (!isRecord(value) || !isRecord(value.result) || !Array.isArray(value.result.data)) return [];
  return value.result.data.slice(0, 100).flatMap((entry): CodexModel[] => {
    if (!isRecord(entry) || typeof entry.id !== "string" || typeof entry.model !== "string" ||
        entry.id !== entry.model || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(entry.id) || entry.hidden !== false ||
        !Array.isArray(entry.supportedReasoningEfforts)) return [];
    const efforts = entry.supportedReasoningEfforts.flatMap((effort): CodexReasoningEffort[] => {
      if (!isRecord(effort) || !isCodexReasoningEffort(effort.reasoningEffort)) return [];
      return [effort.reasoningEffort];
    });
    if (!efforts.length) return [];
    const label = typeof entry.displayName === "string" && entry.displayName.length > 0 && entry.displayName.length <= 200
      ? entry.displayName : entry.id;
    return [{ id: entry.id, label, efforts: [...new Set(efforts)] }];
  });
}

export async function listCodexModels(): Promise<CodexModel[]> {
  const isolatedHome = mkdtempSync(join(tmpdir(), "agentkit-codex-models-"));
  const cleanup = () => {
    try { rmSync(isolatedHome, { recursive: true, force: true }); } catch {
      console.error("Agentkit could not remove its temporary Codex model directory.");
    }
  };
  return new Promise((resolve) => {
    let output = "";
    let receivedChars = 0;
    let requestedModels = false;
    let result: CodexModel[] | undefined;
    let timer: NodeJS.Timeout;
    let forceTimer: NodeJS.Timeout | undefined;
    const child = (() => {
      try {
        return crossSpawn("codex", ["app-server"], {
          env: { ...process.env, CODEX_HOME: isolatedHome }, stdio: ["pipe", "pipe", "ignore"],
        });
      } catch {
        cleanup();
        return undefined;
      }
    })();
    if (!child) { resolve([]); return; }
    const finish = (models: CodexModel[]) => {
      if (result !== undefined) return;
      result = models;
      child.stdin.end();
      child.kill();
      forceTimer = setTimeout(() => {
        if (child.exitCode === null) child.kill("SIGKILL");
      }, 250);
    };
    timer = setTimeout(() => finish([]), timeoutMs);
    child.on("error", () => finish([]));
    child.once("close", () => {
      clearTimeout(timer);
      if (forceTimer) clearTimeout(forceTimer);
      cleanup();
      resolve(result ?? []);
    });
    child.stdin.on("error", () => finish([]));
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      if (result !== undefined) return;
      receivedChars += chunk.length;
      if (receivedChars > maxOutputChars) {
        finish([]);
        return;
      }
      output += chunk;
      for (;;) {
        const end = output.indexOf("\n");
        if (end < 0) break;
        const line = output.slice(0, end);
        output = output.slice(end + 1);
        let message: unknown;
        try { message = JSON.parse(line); } catch { continue; }
        if (!isRecord(message)) continue;
        if (message.id === 1 && !requestedModels) {
          requestedModels = true;
          child.stdin.write(`${JSON.stringify({ method: "initialized" })}\n`);
          child.stdin.write(`${JSON.stringify({ id: 2, method: "model/list", params: {} })}\n`);
        } else if (message.id === 2) {
          finish(readModels(message));
          return;
        }
      }
    });
    child.stdin.write(`${JSON.stringify({
      id: 1, method: "initialize", params: { clientInfo: { name: "agentkit", version: "1" } },
    })}\n`);
  });
}
