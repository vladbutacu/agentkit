import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { controlServiceDefinition } from "./control-service.mts";
import { controlTaskXml } from "./control-task-xml.mts";
import { run } from "./installer-commands.mts";
import { controlWorkerNode } from "../../hooks/runtime/process.mts";
import type { InstallPaths } from "./paths.mts";
import type { Command } from "./schedule.mts";

type WorkerKind = "maintenance" | "update";
const taskIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const taskName = (kind: WorkerKind, id: string) => `Agentkit Control ${kind} ${id}`;

export function deleteControlWorkerTask(kind: WorkerKind, id: string, command: Command = run): void {
  if (!taskIdPattern.test(id)) throw new Error(`Invalid ${kind} task ID.`);
  const name = taskName(kind, id);
  const xml = command("schtasks", ["/Query", "/TN", name, "/XML"]);
  if (!xml.includes(`<Description>${name}</Description>`)) throw new Error(`Refusing to delete an unowned ${kind} task.`);
  command("schtasks", ["/Delete", "/F", "/TN", name]);
}

function dispatchWindows(paths: InstallPaths, kind: WorkerKind, args: string[], id: string, command: Command): void {
  if (!taskIdPattern.test(id) || args.some(arg => /["\u0000-\u001f]/.test(arg))) throw new Error("Invalid Control worker arguments.");
  const name = taskName(kind, id);
  const definition = controlServiceDefinition(paths, "win32");
  const file = join(paths.state, `control-${kind}-${id}.xml`);
  const quoted = [...args, id].map(arg => /[ \t]/.test(arg) ? `"${arg.replace(/\\+$/, "$&$&")}"` : arg).join(" ");
  writeFileSync(file, controlTaskXml(definition, name, quoted), { flag: "wx", mode: 0o600 });
  let created = false;
  try {
    command("schtasks", ["/Create", "/TN", name, "/XML", file]);
    created = true;
    command("schtasks", ["/Run", "/TN", name]);
  } catch (error) {
    if (created) deleteControlWorkerTask(kind, id, command);
    throw error;
  } finally { rmSync(file, { force: true }); }
}

export function dispatchControlWorker(paths: InstallPaths, kind: WorkerKind, args: string[],
  options: { platform?: NodeJS.Platform; command?: Command; id?: string; env?: string[]; onError?: (error: NodeJS.ErrnoException) => void } = {}): void {
  const { platform = process.platform, command = run, id = randomUUID(), env = [], onError = () => {} } = options;
  if (platform === "win32") return dispatchWindows(paths, kind, args, id, command);
  if (platform === "linux") {
    command("systemd-run", ["--user", "--collect", "--quiet", ...env, "--", controlWorkerNode(), ...args]);
    return;
  }
  const child = spawn(controlWorkerNode(), args, { cwd: paths.state, detached: true, stdio: ["ignore", "ignore", "inherit"] });
  child.once("error", onError);
  child.unref();
}
