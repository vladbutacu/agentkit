import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { spawnOnHost, splitCommand } from "../../../hooks/runtime/process.mts";
import binaries from "./runner-binaries.json" with { type: "json" };
import { INBOX, NOTES, errorMessage, isProperty, localDate, locate, matchingFiles, properties, stateDir } from "./vault.mts";
import { applyApproved as approveArchive, candidates, type Candidate } from "./vault-prune.mts";
import { MARKER, digest, sessions, type Session } from "./vault-sessions.mts";
import { hasApprovedInbox, publish, safeVaultPath, takeSnapshot, withVaultLock, type Publication } from "./vault-publication.mts";

const SKILL = fileURLToPath(new URL("../vault/references/vault-dream.md", import.meta.url));
const SKILLS = [SKILL, ...["vault-capture.md", "vault-lint.md", "vault-prune.md"].map((name) => join(dirname(SKILL), name))];
const DAY = 24 * 3600;
const WEEK = 7 * DAY;
const TIMEOUT = 3_600_000;
const MAX_OUTPUT = 64 * 1024 * 1024;
const now = () => Date.now() / 1000;
const digestPath = () => join(stateDir(), "dream", "digest.md");
const statePath = () => join(stateDir(), "dream-state.json");

type Runner = { binary: string; before: string[]; after: string[]; modelFlag: string; stdin?: "full" | "prompt" };

export const RUNNERS: Readonly<Record<string, Runner | undefined>> = {
  claude: { binary: binaries.claude, before: ["-p"], after: ["--permission-mode", "acceptEdits",
    "--allowedTools", "Read,Write,Edit,Glob,Grep,Bash(rg *)", "--setting-sources", "project",
    "--no-session-persistence"], modelFlag: "--model", stdin: "full" },
  // No --ephemeral: Codex cannot start a forked subagent without the parent's saved session.
  codex: { binary: binaries.codex, before: ["exec"], after: ["--sandbox", "workspace-write", "--cd", "{vault}", "--skip-git-repo-check", "-"], modelFlag: "-m", stdin: "prompt" },
  opencode: { binary: binaries.opencode, before: ["run"], after: ["--dir", "{vault}", "--auto"], modelFlag: "-m" },
  kilo: { binary: binaries.kilo, before: ["run"], after: ["--dir", "{vault}", "--auto"], modelFlag: "-m" },
  "kiro-cli": { binary: binaries["kiro-cli"], before: ["chat", "--no-interactive"], after: ["--trust-all-tools"], modelFlag: "--model" },
  cursor: { binary: binaries.cursor, before: ["-p"], after: ["--force"], modelFlag: "--model" },
};

type Config = { runner?: string; model?: string | null; executable?: string; command?: string };
type Info = { vault: string; digest: string | null; skill: string; sessions: number; stale: Candidate[] };
type Pending = Publication & { until: number; digest: string | null; failed?: boolean; published?: true };
type State = { last_run?: number; pending?: Pending };
const workspace = () => join(stateDir(), "dream", "snapshot");
const baselinePath = () => join(workspace(), "baseline");
const workingPath = () => join(workspace(), "working");

function jsonObject(path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError(`Expected a JSON object in ${path}`);
  return value as Record<string, unknown>;
}

function loadState(): State {
  if (!existsSync(statePath())) return {};
  const value = jsonObject(statePath());
  const { last_run, pending } = value;
  if (typeof pending === "object" && pending !== null && "base" in pending) {
    throw new Error("Finish the pending Git-based vault dream with the previous Agentkit version before upgrading.");
  }
  if ((last_run !== undefined && (typeof last_run !== "number" || !Number.isFinite(last_run))) ||
      (pending !== undefined && (typeof pending !== "object" || pending === null ||
        !("root" in pending) || typeof pending.root !== "string" ||
        !("id" in pending) || typeof pending.id !== "string" || !/^[a-f0-9-]{36}$/.test(pending.id) ||
        !("until" in pending) || typeof pending.until !== "number" || !Number.isFinite(pending.until) ||
        !("digest" in pending) || (pending.digest !== null && pending.digest !== digestPath()) ||
        !("groups" in pending) || !Array.isArray(pending.groups) || pending.groups.some((group) =>
          !Array.isArray(group) || !group.length || !group.every(safeVaultPath)) ||
        !("completed" in pending) || !Array.isArray(pending.completed) || !pending.completed.every(safeVaultPath) ||
        ("published" in pending && pending.published !== true) ||
        ("failed" in pending && typeof pending.failed !== "boolean")))) {
    throw new TypeError(`Invalid dream state in ${statePath()}`);
  }
  return value as State;
}

function loadConfig(path: string): Config {
  const { runner, model, executable, command } = jsonObject(path);
  if ((runner !== undefined && typeof runner !== "string") ||
      (model !== undefined && model !== null && typeof model !== "string") ||
      (executable !== undefined && typeof executable !== "string") ||
      (command !== undefined && typeof command !== "string")) {
    throw new TypeError(`Invalid dream configuration in ${path}`);
  }
  return { runner, model, executable, command };
}

function saveState(state: State): void {
  mkdirSync(stateDir(), { recursive: true });
  const temporary = `${statePath()}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(state), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, statePath());
  } finally {
    rmSync(temporary, { force: true });
  }
}

function log(line: string): void {
  mkdirSync(stateDir(), { recursive: true });
  const date = new Date();
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":");
  appendFileSync(join(stateDir(), "dream.log"), `[${localDate(date)}T${time}] ${line}\n`, "utf8");
}

function located(): string {
  const path = locate();
  if (!path) throw new Error("No knowledge vault found; run the vault skill's vault-setup reference first");
  return realpathSync(path);
}

function applyApproved(path: string): string[][] {
  const groups: string[][] = [];
  approveArchive(path, undefined, (paths) => groups.push(paths));
  for (const note of matchingFiles(join(path, INBOX), "*.md").sort()) {
    const meta = properties(note);
    const target = join(path, NOTES, relative(join(path, INBOX), note));
    if (!isProperty(meta, "approved", "true") || isProperty(meta, "kind", "proposal") || existsSync(target)) continue;
    const text = readFileSync(note, "utf8").replaceAll(/\r\n?/g, "\n").replace(/^approved:.*\n/m, "");
    mkdirSync(dirname(target), { recursive: true });
    try { writeFileSync(target, text, { encoding: "utf8", flag: "wx" }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") continue; // writeFileSync only throws system errors
      throw error;
    }
    unlinkSync(note);
    groups.push([note, target].map((file) => relative(path, file).split(sep).join("/")));
  }
  return groups;
}

function containsPath(root: string, path: string): boolean {
  const offset = relative(root, path);
  return !isAbsolute(offset) && offset.split(sep)[0] !== "..";
}

export function prepare(found?: Session[]): Info {
  const root = located();
  mkdirSync(stateDir(), { recursive: true, mode: 0o700 });
  const storage = realpathSync(stateDir());
  if (containsPath(root, storage) || containsPath(storage, root)) {
    throw new Error("The vault and dream state must be in separate directories.");
  }
  const state = loadState();
  if (state.pending) throw new Error("A vault dream is pending. Run finish before starting another.");
  const started = now();
  const ordered = [...(found ?? sessions(state.last_run ?? started - DAY))].sort((left, right) => left.started - right.started);
  const kept = digest(ordered);
  const pathToDigest = kept.count ? digestPath() : null;
  const path = workingPath();
  rmSync(workspace(), { recursive: true, force: true });
  mkdirSync(workspace(), { mode: 0o700, recursive: true });
  try {
    takeSnapshot(root, baselinePath(), path);
    const groups = applyApproved(path);
    if (pathToDigest) writeFileSync(pathToDigest, kept.text, { encoding: "utf8", mode: 0o600 });
    const stale = candidates(path);
    state.pending = { root, id: randomUUID(), until: ordered[kept.count]?.started ?? started, digest: pathToDigest,
      groups, completed: [] };
    saveState(state);
    return { vault: path, digest: pathToDigest, skill: SKILL, sessions: kept.count, stale };
  } catch (error) {
    rmSync(workspace(), { recursive: true, force: true });
    if (pathToDigest) rmSync(pathToDigest, { force: true });
    throw error;
  }
}

export function finish(failed = false): boolean {
  const state = loadState();
  const pending = state.pending;
  if (!pending) throw new Error("Run vault dream prepare before finish.");
  if (located() !== pending.root) throw new Error("The configured vault changed during the dream.");
  pending.failed ??= failed;
  saveState(state);
  try {
    if (!pending.published) {
      publish(pending, baselinePath(), workingPath(), () => saveState(state));
      pending.published = true;
      saveState(state);
    }
    rmSync(workspace(), { recursive: true, force: true });
  } catch (error) {
    log(`publication pending: ${errorMessage(error)}`);
    console.error(errorMessage(error));
    return false;
  }
  if (pending.digest) rmSync(pending.digest, { force: true });
  if (!pending.failed) state.last_run = pending.until;
  delete state.pending;
  saveState(state);
  return true;
}

function obsolete(info: Info): string {
  return !info.stale.length ? "No notes look obsolete this run."
    : "Notes that look obsolete, from vault-prune's candidates. Judge each as its steps 3 and 4 describe:\n"
      + JSON.stringify(info.stale, null, 2);
}

const noSessions = "No sessions happened since the last dream, so do only the maintenance steps.";

function prompt(info: Info): string {
  const source = info.digest ? `The digest of recent sessions is ${info.digest}.` : noSessions;
  return `${MARKER}\nYou maintain the knowledge vault at ${info.vault}. Follow ${info.skill}.\n${source}\n${obsolete(info)}\nWrite only inside the vault snapshot. The runner publishes your changes.\n`;
}

function runner(config: Config): Runner | undefined {
  return config.runner && Object.hasOwn(RUNNERS, config.runner) ? RUNNERS[config.runner] : undefined;
}

export function runnerCommand(config: Config, info: Info): string[] {
  if (config.runner === "command") {
    if (!config.command) throw new Error("The command runner needs a command.");
    const args = splitCommand(config.command);
    const text = prompt(info);
    return args.includes("{prompt}") ? args.map((part) => part === "{prompt}" ? text : part) : [...args, text];
  }
  const selected = runner(config);
  if (!selected) throw new Error(`Unknown dream runner: ${config.runner}`);
  const result = [config.executable || selected.binary, ...selected.before,
    ...(config.model ? [selected.modelFlag, config.model] : []),
    ...selected.after.map((part) => part === "{vault}" ? info.vault : part)];
  return selected.stdin ? result : [...result, prompt(info)];
}

export function runnerInput(config: Config, info: Info): string | undefined {
  const stdin = runner(config)?.stdin;
  if (!stdin) return undefined;
  if (stdin === "prompt") return prompt(info);
  const skills = SKILLS.map((file) => readFileSync(file, "utf8")).join("\n\n");
  const source = info.digest ? readFileSync(info.digest, "utf8") : noSessions;
  return `${MARKER}\nYou maintain the knowledge vault at ${info.vault}. Follow the vault-dream instructions below. The vault-capture, vault-lint and vault-prune instructions it refers to follow it, and the session digest comes last. Write only inside the vault snapshot. The runner publishes your changes.\n\n${skills}\n\n${obsolete(info)}\n\n${source}\n`;
}

function run(config: Config): number {
  if (!config.runner || config.runner === "none") return 0;
  const state = loadState();
  if (state.pending) {
    if (state.pending.failed === undefined) throw new Error("A vault dream is pending. Run finish before starting another.");
    return finish(state.pending.failed) && !state.pending.failed ? 0 : 1;
  }
  const found = sessions(state.last_run ?? now() - DAY);
  if (state.last_run !== undefined && now() - state.last_run < WEEK && !found.length &&
      !hasApprovedInbox(located())) {
    log("skipped: no new sessions and maintenance ran this week");
    return 0;
  }
  const info = prepare(found);
  let ok = false;
  let output = "";
  try {
    const [program, ...args] = runnerCommand(config, info);
    if (!program) throw new Error("The dream command has no executable.");
    const child = spawnOnHost(program, args, { cwd: info.vault, input: runnerInput(config, info),
      encoding: "utf8", timeout: TIMEOUT, maxBuffer: MAX_OUTPUT, windowsHide: true });
    if (child.error) throw child.error;
    ok = child.status === 0;
    output = child.stdout.slice(-4000) + child.stderr.slice(-4000);
  } catch (error) { output = errorMessage(error); }
  ok = finish(!ok) && ok;
  log(`${config.runner} ${ok ? "finished" : "failed"}: ${output.trim()}`);
  return ok ? 0 : 1;
}

function main(): number {
  const usage = "usage: vault-dream.mjs run --config FILE | prepare | finish [--failed]";
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: { config: { type: "string" },
      failed: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  } catch (error) { console.error(errorMessage(error)); return 2; }
  const { positionals: [command, ...extra], values } = parsed;
  if (values.help) { console.log(usage); return 0; }
  if (extra.length) { console.error(usage); return 2; }
  if ((values.config !== undefined && command !== "run") || (values.failed && command !== "finish")) {
    console.error(usage);
    return 2;
  }
  if (command === "prepare") { console.log(JSON.stringify(withVaultLock(stateDir(), () => prepare()))); return 0; }
  if (command === "finish") return withVaultLock(stateDir(), () => finish(values.failed)) ? 0 : 1;
  if (command === "run" && values.config) return withVaultLock(stateDir(), () => run(loadConfig(values.config!)));
  console.error(command === "run" ? "run needs --config" : usage);
  return 2;
}

if (import.meta.main) {
  try { process.exitCode = main(); }
  catch (error) { console.error(errorMessage(error)); process.exitCode = 1; }
}
