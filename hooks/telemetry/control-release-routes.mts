import { toolUpdates } from "../../src/installer/updates/tool-updates.mts";
import type { IncomingMessage } from "node:http";
import { fileURLToPath } from "node:url";
import { isRecord } from "../runtime/value.mts";
import { installPaths } from "../../src/installer/paths.mts";
import {
  checkControlReleases, configureControlReleasePolicy, getControlReleasePolicy,
  isReleasePolicy, readControlReleases, type ControlReleaseContext,
} from "../../src/installer/updates/control-releases.mts";
import {
  acceptControlUpdatePlan, createControlUpdatePlan, readControlUpdateJob, startControlUpdateJob,
} from "../../src/installer/updates/control-update-jobs.mts";
import { managedInstallationRoot, readInstallationInventory } from "./inventory.mts";

type Reply = { status: number; body: unknown; afterResponse?: () => void };
type ReadBody = (request: IncomingMessage) => Promise<unknown>;

function releaseContext(stateOverride?: string): ControlReleaseContext | undefined {
  const local = fileURLToPath(new URL("../../", import.meta.url));
  const state = stateOverride ?? installPaths(local).state;
  const repo = managedInstallationRoot(state);
  return repo ? { repo, state } : undefined;
}

function view(context: ControlReleaseContext) {
  const inventory = readInstallationInventory(context);
  const scopes = new Set<string>();
  for (const tool of inventory.tools) {
    if (!tool.enrolled) continue;
    scopes.add(`tool:${tool.id}`);
    for (const feature of tool.features) {
      if (!(feature.configured ?? feature.status === "enabled")) continue;
      scopes.add(`feature:${feature.id}`);
      if (feature.id === "obsidian") scopes.add("feature:vault");
    }
  }
  return { ...readControlReleases(context, scopes), job: readControlUpdateJob(context) ?? null };
}

async function refreshView(context: ControlReleaseContext): Promise<Reply> {
  if (getControlReleasePolicy(context) !== "manual") await checkControlReleases(context);
  return { status: 200, body: view(context) };
}

export async function controlReleaseRoute(request: IncomingMessage, path: string, origin: string,
  readBody: ReadBody, stateOverride?: string): Promise<Reply | undefined> {
  const method = request.method;
  const toolRoute = path === "/api/tool-updates" && (method === "GET" || method === "POST");
  const listing = method === "GET" && path === "/api/releases";
  const policy = method === "PUT" && path === "/api/releases";
  const check = method === "POST" && path === "/api/check";
  const plan = method === "POST" && path === "/api/update/plan";
  const apply = method === "POST" && path === "/api/update/apply";
  const jobMatch = method === "GET" && /^\/api\/update\/jobs\/([a-f0-9-]{36})$/.exec(path);
  if (!toolRoute && !listing && !policy && !check && !plan && !apply && !jobMatch) return;
  if (method !== "GET" && request.headers.origin !== origin) {
    return { status: 403, body: { error: "Open Agentkit Control to make changes." } };
  }
  const context = releaseContext(stateOverride);
  if (!context) {
    if (listing) return { status: 200, body: {
      installed: null, latest: null, policy: "manual", checkedAt: null,
      error: null, releases: [], job: null,
    } };
    return { status: 409, body: { error: "Run Agentkit setup from the permanent installation to manage updates." } };
  }
  try {
    if (toolRoute) {
      const input = method === "GET" ? undefined : await readBody(request);
      if (method === "POST" && !isRecord(input)) return { status: 400, body: { error: "Use a JSON tool request." } };
      const body = await toolUpdates(context, () => readInstallationInventory(context).tools.filter(tool => tool.enrolled).map(tool => tool.id),
        isRecord(input) ? input : undefined);
      return { status: "error" in body ? 400 : 200, body };
    }
    if (listing) return await refreshView(context);
    if (jobMatch) {
      const job = readControlUpdateJob(context, jobMatch[1]);
      return job ? { status: 200, body: job } : { status: 404, body: { error: "The update operation is unavailable." } };
    }
    const input = await readBody(request);
    if (!isRecord(input)) return { status: 400, body: { error: "Use a JSON release request." } };
    const keys = Object.keys(input).length;
    if (policy && keys === 1 && isReleasePolicy(input.policy)) {
      configureControlReleasePolicy(context, input.policy);
      return await refreshView(context);
    }
    if (check && keys === 0) {
      await checkControlReleases(context, { force: true });
      return { status: 200, body: view(context) };
    }
    if (plan && keys === 1 && typeof input.version === "string" && input.version.length <= 60) {
      return { status: 200, body: createControlUpdatePlan(context, input.version) };
    }
    if (apply && keys === 1 && typeof input.id === "string" && input.id.length === 36) {
      const job = acceptControlUpdatePlan(context, input.id);
      return { status: 202, body: job, afterResponse: () => {
        try { startControlUpdateJob(context, job); } catch { /* The durable job reports launch failure. */ }
      } };
    }
    return { status: 400, body: { error: "Choose a valid release or update policy." } };
  } catch (error) {
    return { status: 409, body: { error: error instanceof Error ? error.message : "The release operation is unavailable." } };
  }
}
