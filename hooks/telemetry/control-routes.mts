import { spawn } from "node:child_process";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { controlLaunchError, controlWorkerNode } from "../runtime/process.mts";
import { VaultJobError, acceptVaultPlan, createInstallerPlan, createVaultPlan, failQueuedVaultJob, parseControlChoice, readVaultJob, vaultJobContext } from "../runtime/control-jobs.mts";
import { isRecord } from "../runtime/value.mts";
import { managedInstallationRoot } from "./inventory.mts";

type Reply = { status: number; body: unknown };

export async function controlRoute(request: IncomingMessage, path: string, origin: string,
  readBody: (request: IncomingMessage) => Promise<unknown>, state?: string): Promise<Reply | undefined> {
  const isPlan = request.method === "POST" && path === "/api/plan";
  const isApply = request.method === "POST" && path === "/api/apply";
  const jobMatch = request.method === "GET" && /^\/api\/jobs\/([a-f0-9-]{36})$/.exec(path);
  if (!isPlan && !isApply && !jobMatch) return;
  if ((isPlan || isApply) && request.headers.origin !== origin) {
    return { status: 403, body: { error: "Open Agentkit Control to make changes." } };
  }
  const input = jobMatch ? undefined : await readBody(request);
  const choice = isPlan ? parseControlChoice(input) : undefined;
  const apply = isApply && isRecord(input) && Object.keys(input).length === 2 &&
    typeof input.id === "string" && typeof input.revision === "string" && /^[a-f0-9]{64}$/.test(input.revision)
    ? { id: input.id, revision: input.revision } : undefined;
  if (isPlan && !choice) return { status: 400, body: { error: "Choose a valid tool action or feature setting." } };
  if (isApply && !apply) return { status: 400, body: { error: "Review a valid plan first." } };
  const repo = managedInstallationRoot(state);
  if (!repo) return { status: 409, body: { error: "Run Agentkit setup from the permanent installation to enable changes here." } };
  const context = vaultJobContext(repo, state);
  try {
    if (jobMatch) {
      const job = readVaultJob(context, jobMatch[1]!);
      return job ? { status: 200, body: job } : { status: 404, body: { error: "Operation unavailable." } };
    }
    if (choice) return { status: 200, body: "action" in choice ? createInstallerPlan(context, choice) : createVaultPlan(context, choice) };
    const job = acceptVaultPlan(context, apply!.id, apply!.revision);
    const child = spawn(controlWorkerNode(), [join(repo, "hooks", "runtime", "install.mjs"), "--run-control-job", job.id],
      { cwd: repo, detached: true, windowsHide: true, stdio: "ignore" });
    const failIfUnstarted = (error?: NodeJS.ErrnoException) => {
      try { failQueuedVaultJob(context, job.id, error && controlLaunchError(error)); } catch { /* A later read can report the timeout. */ }
    };
    child.once("error", failIfUnstarted);
    child.once("exit", (code) => { if (code !== 0) failIfUnstarted(); });
    child.unref();
    return { status: 202, body: job };
  } catch (error) {
    return { status: 409, body: error instanceof VaultJobError
      ? { error: error.message, ...(error.dreamRequired ? { dreamRequired: true } : {}) }
      : { error: "The operation could not be prepared." } };
  }
}
