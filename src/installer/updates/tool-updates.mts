import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { isRecord } from "../../../hooks/runtime/value.mts";
import type { Tool } from "../paths.mts";
import { getControlReleasePolicy, readControlRecord, writeControlRecord, type ControlReleaseContext } from "./control-releases.mts";
import { inspectTool, permissionFailure, upgrade, type Installation } from "./tool-installations.mts";
import { acquireWriterLock } from "./writer-lock.mts";

type Row = Omit<Installation, "command" | "identity" | "owner"> & { id?: string; fingerprint?: string; checkedAt?: number };
const hour = 3_600_000;
const checks = new Map<string, { results: Promise<{ rows: Row[]; attemptedAt: number; due: boolean; manualOnly: boolean }>; pending: Set<Tool>; completed: Row[] }>();

function fingerprint(installation: Installation) {
  return createHash("sha256").update(JSON.stringify(installation)).digest("hex");
}

function display(installation: Installation, previous?: Row): Row {
  const { command, identity, owner, ...row } = installation;
  if (command) {
    const key = fingerprint(installation);
    const id = previous?.fingerprint === key && previous.checkedAt && Date.now() - previous.checkedAt <= 24 * hour
      ? previous.id : undefined;
    return { ...row, id: id ?? randomUUID(), fingerprint: key, checkedAt: Date.now() };
  }
  if (row.latest) return { ...row, checkedAt: Date.now() };
  if (previous?.latest && row.failed && (!row.installed || previous.installed === row.installed)) {
    return { ...row, manager: previous.manager, installed: previous.installed, latest: previous.latest,
      checkedAt: previous.checkedAt, message: "Previous result. " + row.message };
  }
  return row;
}

export async function toolUpdates(context: ControlReleaseContext, enrolled: () => Tool[], input?: Record<string, unknown>) {
  const file = join(context.state, "control-tool-updates.json");
  const tools = enrolled();
  const read = () => readControlRecord(file);
  const record = read();
  const now = Date.now();
  const rows: Row[] = Array.isArray(record.rows) ? record.rows.filter(row =>
    isRecord(row) && tools.includes(row.tool as Tool) && typeof row.path === "string" && typeof row.manager === "string") : [];
  const due = getControlReleasePolicy(context) !== "manual" &&
    (now - Number(record.attemptedAt || 0) >= hour || tools.some(tool => !rows.some(r => r.tool === tool)));
  const view = (list: Row[], attemptedAt: number, running?: string) => ({
    rows: list.map(({ fingerprint, ...row }) => {
      if (row.id && (!row.checkedAt || now - row.checkedAt > 24 * hour || running === row.id)) {
        return { ...row, id: undefined, message: running === row.id ? "Update started. Check again to verify." : "Check again before updating." };
      }
      return row;
    }),
    attemptedAt, due: list === rows && due, manualOnly: !process.execve,
  });
  const last = typeof record.attemptedAt === "number" ? record.attemptedAt : 0;
  const active = checks.get(file);
  if (!input && active) {
    const partial = tools.flatMap(tool => {
      if (!active.pending.has(tool)) return active.completed.filter(row => row.tool === tool);
      const old = rows.filter(row => row.tool === tool);
      return (old.length ? old : [{ tool, path: "", manager: "" }]).map(row => ({ ...row, id: undefined, checking: true }));
    });
    return { ...view(partial, last), checking: true };
  }
  if (!input) return view(rows, last, typeof record.running === "string" ? record.running : undefined);
  const id = input.id;
  const automatic = input.refresh === true;
  if (Object.keys(input).length && (Object.keys(input).length !== 1 || (!automatic && (typeof id !== "string" || id.length !== 36)))) {
    return { error: "Choose a tool update." };
  }
  if (!id && active) return active.results;
  if (automatic && !due) {
    return view(rows, last, typeof record.running === "string" ? record.running : undefined);
  }

  const stale = "Installation changed. Check for updates again.";
  const acquire = () => {
    const lock = acquireWriterLock(context.state);
    if (!lock) throw new Error("Another maintenance operation is running. Try again shortly.");
    return lock;
  };
  if (!id) {
    // Retire actions before releasing the lock for network I/O. Only a
    // completed check can reinstate unchanged selections.
    const snapshot = { attemptedAt: last, rows: rows.map(row => row.id
      ? { ...row, id: undefined, message: "Check again before updating." } : row) };
    const start = acquire();
    try { writeControlRecord(file, snapshot); } finally { start.release(); }
    const pending = new Set(tools);
    const completed: Row[] = [];
    const results = Promise.all(tools.map(async tool => {
      const items = (await inspectTool(tool)).map(item =>
        display(item, rows.find(r => r.tool === item.tool && r.path === item.path)));
      pending.delete(tool);
      completed.push(...items.map(row => ({ ...row, id: undefined })));
      return items;
    })).then(groups => {
      const lock = acquire();
      try {
        if (JSON.stringify(read()) !== JSON.stringify(snapshot) || enrolled().join() !== tools.join()) {
          throw new Error("Tools changed during the check. Refresh to see the latest results.");
        }
        const next = groups.flat();
        writeControlRecord(file, { rows: next, attemptedAt: now });
        return view(next, now);
      } finally { lock.release(); }
    }).finally(() => checks.delete(file));
    checks.set(file, { results, pending, completed });
    return results;
  }
  const lock = acquire();
  try {
    const selected = rows.find(row => row.id === id);
    if (!selected?.checkedAt || now - selected.checkedAt > 24 * hour || record.running) throw new Error(stale);
    const save = (row: Row, running?: string) => {
      const next = rows.map(r => r === selected ? row : r);
      writeControlRecord(file, { rows: next, attemptedAt: last, running });
      return view(next, last, running);
    };
    const current = (await inspectTool(selected.tool, false, selected.path)).find(item => item.path === selected.path);
    if (!current?.command || fingerprint(current) !== selected.fingerprint || !enrolled().includes(selected.tool)) {
      save({ ...selected, id: undefined, message: stale });
      throw new Error(stale);
    }
    save(selected, selected.id);
    try {
      await upgrade(current.command, lock);
    } catch (error) {
      const message = permissionFailure(error) ? "Installer failed. Check write permissions." :
        "Installer failed. Check the installation and try again.";
      save({ ...selected, id: undefined, message });
      throw new Error(message);
    }
    const after = (await inspectTool(selected.tool, true, selected.path)).find(item => item.path === selected.path && item.manager === selected.manager);
    if (!after || after.failed || after.owner !== current.owner || after.installed !== selected.latest) {
      const message = "Could not verify the new version. Check again before retrying.";
      save({ ...selected, id: undefined, message });
      throw new Error(message);
    }
    return save({ ...display(after), latest: selected.latest, checkedAt: selected.checkedAt, message: "Updated to " + after.installed });
  } finally { lock.release(); }
}
