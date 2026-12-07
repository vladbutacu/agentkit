import type { IncomingMessage } from "node:http";
import { dispatchControlMaintenance, type ControlMaintenanceAction } from "../../src/installer/control-maintenance.mts";
import { readControlServiceSettings, setControlServiceStartup, type ControlServiceSettings } from "../../src/installer/control-service.mts";
import { acquireWriterLock } from "../../src/installer/updates/writer-lock.mts";
import { installPaths } from "../runtime/tool-paths.mts";
import { isRecord } from "../runtime/value.mts";
import { managedInstallationRoot } from "./inventory.mts";

type Reply = { status: number; body: unknown };
type SettingsOperations = {
  resolveRoot: typeof managedInstallationRoot;
  readService: typeof readControlServiceSettings;
  setStartup: typeof setControlServiceStartup;
  dispatch: typeof dispatchControlMaintenance;
};

const defaultOperations: SettingsOperations = {
  resolveRoot: managedInstallationRoot,
  readService: readControlServiceSettings,
  setStartup: setControlServiceStartup,
  dispatch: dispatchControlMaintenance,
};
const unavailable: ControlServiceSettings = { installed: false, running: false, startAtLogin: null };

function startupChoice(value: unknown): boolean | undefined {
  if (isRecord(value) && Object.keys(value).length === 1 && typeof value.startAtLogin === "boolean") {
    return value.startAtLogin;
  }
}

function maintenanceChoice(value: unknown): ControlMaintenanceAction | undefined {
  if (isRecord(value) && Object.keys(value).length === 2 && value.confirmed === true &&
      (value.action === "repair" || value.action === "remove")) return value.action;
}

export async function controlSettingsRoute(request: IncomingMessage, path: string, origin: string,
  readBody: (request: IncomingMessage) => Promise<unknown>, state?: string,
  afterReply?: (run: () => void) => void, ops = defaultOperations): Promise<Reply | undefined> {
  const isSettings = path === "/api/control/settings";
  const read = isSettings && request.method === "GET";
  const write = isSettings && request.method === "PUT";
  const maintain = path === "/api/control/service" && request.method === "POST";
  if (!read && !write && !maintain) return;
  if (!read && request.headers.origin !== origin) {
    return { status: 403, body: { error: "Open Agentkit Control to make changes." } };
  }

  const input = read ? undefined : await readBody(request);
  const startup = startupChoice(input);
  const action = maintenanceChoice(input);
  if ((write && startup === undefined) || (maintain && !action)) {
    return { status: 400, body: { error: write ? "Choose whether Control starts at login." : "Confirm a repair or removal of the local service." } };
  }
  const installPath = ops.resolveRoot(state) ?? null;
  const supported = installPath !== null && ["darwin", "linux", "win32"].includes(process.platform);
  if (!supported || !installPath) {
    return read ? { status: 200, body: { installPath, supported, service: unavailable } }
      : { status: 409, body: { error: "Set up Agentkit Control in its permanent installation first." } };
  }
  const paths = installPaths(installPath);
  if (state) paths.state = state;
  try {
    const service = await ops.readService(paths);
    if (read) return { status: 200, body: { installPath, supported, service } };
    if (!service.installed) return { status: 409, body: { error: "Agentkit Control does not have an owned service to change." } };
    if (startup !== undefined) {
      const lock = acquireWriterLock(paths.state);
      if (!lock) return { status: 409, body: { error: "Wait for the other Agentkit operation to finish." } };
      try {
        return { status: 200, body: { installPath, supported, service: await ops.setStartup(startup, paths) } };
      } finally { lock.release(); }
    }
    if (!action || !afterReply) return { status: 409, body: { error: "Service maintenance is unavailable from this launch." } };
    afterReply(() => {
      try { ops.dispatch(paths, action); }
      catch { console.error("Could not queue Agentkit Control maintenance."); }
    });
    return { status: 202, body: { accepted: true } };
  } catch {
    return { status: 409, body: { error: "Could not verify or change the owned Agentkit Control service." } };
  }
}
