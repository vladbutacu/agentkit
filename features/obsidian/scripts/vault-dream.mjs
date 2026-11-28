import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { spawnOnHost } from "../../../hooks/runtime/process.mjs";
import binaries from "./runner-binaries.json" with { type: "json" };
import { INBOX, NOTES, isProperty, localDate, locate, matchingFiles, properties, stateDir } from "./vault.mjs";
import { applyApproved as approveArchive, candidates } from "./vault-prune.mjs";
import { MARKER, digest, sessions } from "./vault-sessions.mjs";
const SKILL = fileURLToPath(new URL("../vault/references/vault-dream.md", import.meta.url));
const SKILLS = [SKILL, ...["vault-capture.md", "vault-lint.md", "vault-prune.md"].map((name) => join(dirname(SKILL), name))];
const IDENTITY = { GIT_AUTHOR_NAME: "agentkit dream", GIT_AUTHOR_EMAIL: "agentkit-dream@localhost",
    GIT_COMMITTER_NAME: "agentkit dream", GIT_COMMITTER_EMAIL: "agentkit-dream@localhost" };
const DAY = 24 * 3600;
const WEEK = 7 * DAY;
const TIMEOUT = 3_600_000;
const MAX_OUTPUT = 64 * 1024 * 1024;
const now = () => Date.now() / 1000;
const digestPath = () => join(stateDir(), "dream", "digest.md");
const statePath = () => join(stateDir(), "dream-state.json");
const fail = (error) => error instanceof Error ? error.message : String(error);
export const RUNNERS = {
    claude: { binary: binaries.claude, before: ["-p"], after: ["--permission-mode", "acceptEdits",
            "--allowedTools", "Read,Write,Edit,Glob,Grep,Bash(rg *)", "--setting-sources", "project",
            "--no-session-persistence"], modelFlag: "--model", stdin: true },
    codex: { binary: binaries.codex, before: ["exec"], after: ["--sandbox", "workspace-write", "--cd", "{vault}", "--ephemeral"], modelFlag: "-m" },
    opencode: { binary: binaries.opencode, before: ["run"], after: ["--dir", "{vault}", "--auto"], modelFlag: "-m" },
    kilo: { binary: binaries.kilo, before: ["run"], after: ["--dir", "{vault}", "--auto"], modelFlag: "-m" },
    "kiro-cli": { binary: binaries["kiro-cli"], before: ["chat", "--no-interactive"], after: ["--trust-all-tools"], modelFlag: "--model" },
    cursor: { binary: binaries.cursor, before: ["-p"], after: ["--force"], modelFlag: "--model" },
};
function jsonObject(path) {
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (typeof value !== "object" || value === null || Array.isArray(value))
        throw new TypeError(`Expected a JSON object in ${path}`);
    return value;
}
function loadState() {
    if (!existsSync(statePath()))
        return {};
    const value = jsonObject(statePath());
    const { last_run, until, dirty, digest } = value;
    if ((last_run !== undefined && (typeof last_run !== "number" || !Number.isFinite(last_run))) ||
        (until !== undefined && (typeof until !== "number" || !Number.isFinite(until))) ||
        (dirty !== undefined && (!Array.isArray(dirty) || dirty.some((path) => typeof path !== "string"))) ||
        (digest !== undefined && digest !== null && typeof digest !== "string")) {
        throw new TypeError(`Invalid dream state in ${statePath()}`);
    }
    return value;
}
function loadConfig(path) {
    const { runner, model, executable, command } = jsonObject(path);
    if ((runner !== undefined && typeof runner !== "string") ||
        (model !== undefined && model !== null && typeof model !== "string") ||
        (executable !== undefined && typeof executable !== "string") ||
        (command !== undefined && typeof command !== "string")) {
        throw new TypeError(`Invalid dream configuration in ${path}`);
    }
    return { runner, model, executable, command };
}
function saveState(state) {
    mkdirSync(stateDir(), { recursive: true });
    writeFileSync(statePath(), JSON.stringify(state), "utf8");
}
function log(line) {
    mkdirSync(stateDir(), { recursive: true });
    const date = new Date();
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":");
    appendFileSync(join(stateDir(), "dream.log"), `[${localDate(date)}T${time}] ${line}\n`, "utf8");
}
function located() {
    const path = locate();
    if (!path)
        throw new Error("No knowledge vault found; run the vault skill's vault-setup reference first");
    return path;
}
function git(path, args, env) {
    const result = spawnSync("git", ["-C", path, "--literal-pathspecs", ...args], { encoding: "utf8", env, maxBuffer: MAX_OUTPUT });
    if (result.error)
        throw result.error;
    if (result.status !== 0)
        throw new Error(result.stderr.trim() || `git ${args[0]} exited ${result.status}`);
    return result.stdout;
}
function dirty(path) {
    const root = git(path, ["rev-parse", "--show-toplevel"]).replace(/\r?\n$/, "");
    const checkout = statSync(root, { bigint: true });
    const vault = statSync(path, { bigint: true });
    if (checkout.dev !== vault.dev || checkout.ino !== vault.ino) {
        throw new Error("The knowledge vault must be the root of its Git checkout");
    }
    const found = new Set();
    let skip = false;
    for (const entry of git(path, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).split("\0")) {
        if (skip || !entry) {
            skip = false;
            continue;
        }
        found.add(entry.slice(3));
        skip = /^[RC]/.test(entry);
    }
    return found;
}
function applyApproved(path) {
    const moved = approveArchive(path);
    for (const note of matchingFiles(join(path, INBOX), "*.md").sort()) {
        const meta = properties(note);
        const target = join(path, NOTES, relative(join(path, INBOX), note));
        if (!isProperty(meta, "approved", "true") || isProperty(meta, "kind", "proposal") || existsSync(target))
            continue;
        const text = readFileSync(note, "utf8").replaceAll(/\r\n?/g, "\n").replace(/^approved:.*\n/m, "");
        mkdirSync(dirname(target), { recursive: true });
        try {
            writeFileSync(target, text, { encoding: "utf8", flag: "wx" });
        }
        catch (error) {
            if (error instanceof Error && "code" in error && error.code === "EEXIST")
                continue;
            throw error;
        }
        unlinkSync(note);
        for (const file of [note, target])
            moved.add(relative(path, file).split(sep).join("/"));
    }
    return moved;
}
export function prepare(found) {
    const path = located();
    const state = loadState();
    const started = now();
    const ordered = [...(found ?? sessions(state.last_run ?? started - DAY))].sort((left, right) => left.started - right.started);
    const kept = digest(ordered);
    const snapshot = dirty(path);
    const pathToDigest = kept.count ? digestPath() : null;
    if (pathToDigest) {
        mkdirSync(dirname(pathToDigest), { recursive: true });
        writeFileSync(pathToDigest, kept.text, "utf8");
    }
    const moved = applyApproved(path);
    state.until = ordered[kept.count]?.started ?? started;
    state.dirty = [...snapshot].filter((file) => !moved.has(file)).sort();
    state.digest = pathToDigest;
    saveState(state);
    return { vault: path, digest: pathToDigest, skill: SKILL, sessions: kept.count, stale: candidates(path) };
}
export function finish(failed = false) {
    const path = located();
    const state = loadState();
    if (!state.dirty || state.until === undefined)
        throw new Error("Run vault dream prepare before finish.");
    const snapshot = new Set(state.dirty);
    const changed = [...dirty(path)].filter((file) => !snapshot.has(file)).sort();
    let committed = true;
    if (changed.length) {
        try {
            git(path, ["add", "-A", "--", ...changed]);
            git(path, ["commit", "-q", "-m", `dream: ${localDate()}`, "--", ...changed], { ...process.env, ...IDENTITY });
        }
        catch (error) {
            log(`commit failed: ${fail(error)}`);
            committed = false;
        }
    }
    if (state.digest === digestPath())
        rmSync(state.digest, { force: true });
    if (committed && !failed)
        state.last_run = state.until;
    delete state.until;
    delete state.dirty;
    delete state.digest;
    saveState(state);
    return committed;
}
function splitCommand(command) {
    const windows = process.platform === "win32";
    const words = [];
    let quote = "";
    let word = "";
    let started = false;
    for (let index = 0; index < command.length; index++) {
        const character = command[index];
        if (character === undefined)
            break;
        if (character === "\\" && !windows && quote !== "'") {
            const next = command[++index];
            if (next === undefined)
                throw new Error("No escaped character");
            if (quote === '"' && next !== "\\" && next !== '"')
                word += "\\";
            word += next;
        }
        else if (quote) {
            if (character === quote) {
                quote = "";
                if (windows) {
                    words.push(word);
                    word = "";
                    started = false;
                    continue;
                }
            }
            else
                word += character;
        }
        else if (/^[ \t\r\n]$/.test(character)) {
            if (started)
                words.push(word);
            word = "";
            started = false;
            continue;
        }
        else if ((character === '"' || character === "'") && (!windows || !started)) {
            quote = character;
        }
        else
            word += character;
        started = true;
    }
    if (quote)
        throw new Error("No closing quotation");
    if (started)
        words.push(word);
    return words;
}
function obsolete(info) {
    return !info.stale.length ? "No notes look obsolete this run."
        : "Notes that look obsolete, from vault-prune's candidates. Judge each as its steps 3 and 4 describe:\n"
            + JSON.stringify(info.stale, null, 2);
}
const noSessions = "No sessions happened since the last dream, so do only the maintenance steps.";
function prompt(info) {
    const source = info.digest ? `The digest of recent sessions is ${info.digest}.` : noSessions;
    return `${MARKER}\nYou maintain the knowledge vault at ${info.vault}. Follow ${info.skill}.\n${source}\n${obsolete(info)}\nWrite only inside the vault. Do not run git: the runner commits what you change.\n`;
}
function runner(config) {
    return config.runner && Object.hasOwn(RUNNERS, config.runner) ? RUNNERS[config.runner] : undefined;
}
export function runnerCommand(config, info) {
    if (config.runner === "command") {
        const args = splitCommand(config.command ?? "");
        const text = prompt(info);
        return args.includes("{prompt}") ? args.map((part) => part === "{prompt}" ? text : part) : [...args, text];
    }
    const selected = runner(config);
    if (!selected)
        throw new Error(`Unknown dream runner: ${config.runner}`);
    const result = [config.executable || selected.binary, ...selected.before,
        ...(config.model ? [selected.modelFlag, config.model] : []),
        ...selected.after.map((part) => part === "{vault}" ? info.vault : part)];
    return selected.stdin ? result : [...result, prompt(info)];
}
export function runnerInput(config, info) {
    if (!runner(config)?.stdin)
        return undefined;
    const skills = SKILLS.map((file) => readFileSync(file, "utf8")).join("\n\n");
    const source = info.digest ? readFileSync(info.digest, "utf8") : noSessions;
    return `${MARKER}\nYou maintain the knowledge vault at ${info.vault}. Follow the vault-dream instructions below. The vault-capture, vault-lint and vault-prune instructions it refers to follow it, and the session digest comes last. Write only inside the vault. Do not run git: the runner commits what you change.\n\n${skills}\n\n${obsolete(info)}\n\n${source}\n`;
}
function run(config) {
    if (!config.runner || config.runner === "none")
        return 0;
    const state = loadState();
    const found = sessions(state.last_run ?? now() - DAY);
    if (state.last_run !== undefined && now() - state.last_run < WEEK && !found.length) {
        log("skipped: no new sessions and maintenance ran this week");
        return 0;
    }
    const info = prepare(found);
    let ok = false;
    let output = "";
    try {
        const [program, ...args] = runnerCommand(config, info);
        if (!program)
            throw new Error("The dream command has no executable.");
        const child = spawnOnHost(program, args, { cwd: info.vault, input: runnerInput(config, info),
            encoding: "utf8", timeout: TIMEOUT, maxBuffer: MAX_OUTPUT, windowsHide: true });
        if (child.error)
            throw child.error;
        ok = child.status === 0;
        output = (child.stdout ?? "").slice(-4000) + (child.stderr ?? "").slice(-4000);
    }
    catch (error) {
        output = fail(error);
    }
    ok = finish(!ok) && ok;
    log(`${config.runner} ${ok ? "finished" : "failed"}: ${output.trim()}`);
    return ok ? 0 : 1;
}
function main() {
    const usage = "usage: vault-dream.mjs run --config FILE | prepare | finish [--failed]";
    let parsed;
    try {
        parsed = parseArgs({ allowPositionals: true, options: { config: { type: "string" },
                failed: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
    }
    catch (error) {
        console.error(fail(error));
        return 2;
    }
    const { positionals: [command, ...extra], values } = parsed;
    if (values.help) {
        console.log(usage);
        return 0;
    }
    if (extra.length) {
        console.error(usage);
        return 2;
    }
    if (command === "prepare") {
        console.log(JSON.stringify(prepare()));
        return 0;
    }
    if (command === "finish")
        return finish(values.failed) ? 0 : 1;
    if (command === "run" && values.config)
        return run(loadConfig(values.config));
    console.error(command === "run" ? "run needs --config" : usage);
    return 2;
}
if (import.meta.main) {
    try {
        process.exitCode = main();
    }
    catch (error) {
        console.error(fail(error));
        process.exitCode = 1;
    }
}
