import { spawn } from "cross-spawn";
import { randomUUID } from "node:crypto";
import { constants } from "node:os";
import { fileURLToPath } from "node:url";
import { recordDelegation, recordingEnabled } from "../telemetry/delegation.mts";

function requestedModel(args: string[]): string | undefined {
  let model: string | undefined;
  let provider: string | undefined;
  for (let i = 0; i < args.length && args[i] !== "--"; i++) {
    const arg = args[i]!;
    if (arg === "--model") model = args[++i];
    else if (arg.startsWith("--model=")) model = arg.slice(8);
    else if (arg === "--provider") provider = args[++i];
    else if (arg.startsWith("--provider=")) provider = arg.slice(11);
  }
  return model?.includes("/") || !provider || !model ? model : provider + "/" + model;
}

/** Run Pi with its original streams and arguments, adding only the metadata observer. */
export async function delegate(args: string[]): Promise<number> {
  const run = randomUUID();
  const enabled = recordingEnabled();
  const start = Date.now();
  const base = { host: "pi" as const, session: run, key: run, delegate: "pi" as const,
    linkKey: process.env.CODEX_THREAD_ID, requestedModel: requestedModel(args) };
  const record = (phase: "start" | "end", outcome?: "success" | "failure") => {
    if (!enabled) return;
    try { recordDelegation({ ...base, phase, outcome, durationMs: phase === "end" ? Date.now() - start : undefined }); }
    catch { /* Recording must never prevent Pi from running. */ }
  };
  const observer = fileURLToPath(new URL(import.meta.url.endsWith(".mts") ? "./delegate-observer.mts" : "./delegate-observer.mjs", import.meta.url));
  const childArgs = enabled ? ["--extension", observer, ...args] : args;
  record("start");
  return await new Promise(resolve => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("pi", childArgs, { stdio: "inherit", env: { ...process.env, AGENTKIT_PI_RUN: enabled ? run : "" } });
    } catch {
      record("end", "failure");
      console.error("Could not start Pi with these arguments.");
      resolve(127);
      return;
    }
    const forward = (signal: NodeJS.Signals) => { child.kill(signal); };
    const interrupt = () => forward("SIGINT");
    const terminate = () => forward("SIGTERM");
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", terminate);
    let finished = false;
    const finish = (code: number, interrupted = false) => {
      if (finished) return;
      finished = true;
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", terminate);
      if (!interrupted && ![129, 130, 143].includes(code)) record("end", code === 0 ? "success" : "failure");
      resolve(code);
    };
    child.once("error", () => finish(127));
    child.once("close", (code, signal) => {
      if (signal) finish(128 + (constants.signals[signal] ?? 0), true);
      else finish(code ?? 1);
    });
  });
}

// The CLI tests exercise this entry point in a separate Node process.
/* node:coverage ignore next */
if (import.meta.main) {
  const args = process.argv.slice(2);
  process.exitCode = await delegate(args[0] === "--" ? args.slice(1) : args);
}
