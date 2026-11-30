import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { spawnOnHost, splitCommand } from "../../../hooks/runtime/process.mjs";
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
            "--no-session-persistence"], modelFlag: "--model", stdin: "full" },
    codex: { binary: binaries.codex, before: ["exec"], after: ["--sandbox", "workspace-write", "--cd", "{vault}", "--ephemeral", "-"], modelFlag: "-m", stdin: "prompt" },
    opencode: { binary: binaries.opencode, before: ["run"], after: ["--dir", "{vault}", "--auto"], modelFlag: "-m" },
    kilo: { binary: binaries.kilo, before: ["run"], after: ["--dir", "{vault}", "--auto"], modelFlag: "-m" },
    "kiro-cli": { binary: binaries["kiro-cli"], before: ["chat", "--no-interactive"], after: ["--trust-all-tools"], modelFlag: "--model" },
    cursor: { binary: binaries.cursor, before: ["-p"], after: ["--force"], modelFlag: "--model" },
};
const worktreePath = () => join(stateDir(), "dream", "worktree");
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
    const { last_run, pending } = value;
    const sha = (value) => typeof value === "string" && /^[a-f0-9]{40,64}$/.test(value);
    if ((last_run !== undefined && (typeof last_run !== "number" || !Number.isFinite(last_run))) ||
        (pending !== undefined && (typeof pending !== "object" || pending === null ||
            !("root" in pending) || typeof pending.root !== "string" ||
            !("base" in pending) || !sha(pending.base) ||
            !("until" in pending) || typeof pending.until !== "number" || !Number.isFinite(pending.until) ||
            !("digest" in pending) || (pending.digest !== null && pending.digest !== digestPath()) ||
            !("inputs" in pending) || !Array.isArray(pending.inputs) || pending.inputs.some((item) => !item || typeof item.path !== "string" || !item.path.endsWith(".md") ||
            item.path.split("/").some((part) => !part || part === "." || part === ".." || part.includes("\0") ||
                (process.platform === "win32" && /[\\:]/.test(part))) ||
            (item.hash !== null && !sha(item.hash)) || typeof item.approved !== "boolean" ||
            (item.approved && !/^00 Inbox\/[^/]+\.md$/.test(item.path))) ||
            ("target" in pending && !sha(pending.target)) ||
            ("unborn" in pending && pending.unborn !== true) || ("published" in pending && pending.published !== true) ||
            ("failed" in pending && typeof pending.failed !== "boolean")))) {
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
    const temporary = `${statePath()}.${process.pid}.tmp`;
    try {
        writeFileSync(temporary, JSON.stringify(state), { encoding: "utf8", mode: 0o600 });
        renameSync(temporary, statePath());
    }
    finally {
        rmSync(temporary, { force: true });
    }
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
function git(path, args, { env, input = "", allowMissing = false } = {}) {
    const result = spawnSync("git", ["-C", path, "--literal-pathspecs", ...args], { encoding: "utf8", input, maxBuffer: MAX_OUTPUT, env: { ...process.env, ...env,
            GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_COMMON_DIR: undefined, GIT_INDEX_FILE: undefined } });
    if (result.error)
        throw result.error;
    if (allowMissing && result.status === 1)
        return "";
    if (result.status !== 0)
        throw new Error(result.stderr.trim() || `git ${args[0]} exited ${result.status}`);
    return result.stdout;
}
function checkRoot(path) {
    const root = git(path, ["rev-parse", "--show-toplevel"]).replace(/\r?\n$/, "");
    const checkout = statSync(root, { bigint: true });
    const vault = statSync(path, { bigint: true });
    if (checkout.dev !== vault.dev || checkout.ino !== vault.ino) {
        throw new Error("The knowledge vault must be the root of its Git checkout");
    }
}
const headOf = (path, ref = "HEAD") => git(path, ["rev-parse", "--verify", "--quiet", ref], { allowMissing: true }).trim();
function dirty(path, base = "HEAD") {
    return [...new Set([
            ...git(path, ["diff", "--name-only", "--no-renames", "-z", base]).split("\0"),
            ...git(path, ["diff", "--cached", "--name-only", "--no-renames", "-z", base]).split("\0"),
            ...git(path, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0"),
        ].filter(Boolean))];
}
function workingInputs(root, worktree, base) {
    return dirty(root, base).filter((file) => file.endsWith(".md")).flatMap((path) => {
        const live = join(root, path);
        const target = join(worktree, path);
        const stat = lstatSync(live, { throwIfNoEntry: false });
        if (stat && !stat.isFile())
            return [];
        if (!stat) {
            if (existsSync(target))
                unlinkSync(target);
            return [{ path, hash: null, approved: false }];
        }
        const content = readFileSync(live);
        mkdirSync(dirname(target), { recursive: true });
        if (existsSync(target))
            unlinkSync(target);
        writeFileSync(target, content, { flag: "wx", mode: stat.mode });
        return [{ path, hash: createHash("sha256").update(content).digest("hex"),
                approved: /^00 Inbox\/[^/]+\.md$/.test(path) && isProperty(properties(target), "approved", "true") }];
    });
}
function applyApproved(path, protectedPaths) {
    approveArchive(path, protectedPaths);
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
    }
}
export function prepare(found) {
    const root = located();
    const state = loadState();
    if (state.pending)
        throw new Error("A vault dream is pending. Run finish before starting another.");
    checkRoot(root);
    const head = headOf(root);
    const base = head || git(root, ["commit-tree", git(root, ["mktree"]).trim(), "-m", "Initial vault"], { env: IDENTITY }).trim();
    const path = worktreePath();
    const started = now();
    const ordered = [...(found ?? sessions(state.last_run ?? started - DAY))].sort((left, right) => left.started - right.started);
    const kept = digest(ordered);
    const pathToDigest = kept.count ? digestPath() : null;
    mkdirSync(dirname(path), { mode: 0o700, recursive: true });
    git(root, ["worktree", "add", "--quiet", "--detach", path, base]);
    try {
        const inputs = workingInputs(root, path, base);
        applyApproved(path, new Set(inputs.map((input) => input.path)));
        if (pathToDigest)
            writeFileSync(pathToDigest, kept.text, { encoding: "utf8", mode: 0o600 });
        const stale = candidates(path);
        state.pending = { root, base, until: ordered[kept.count]?.started ?? started, digest: pathToDigest, inputs, ...(!head && { unborn: true }) };
        saveState(state);
        return { vault: path, digest: pathToDigest, skill: SKILL, sessions: kept.count, stale };
    }
    catch (error) {
        git(root, ["worktree", "remove", "--force", path]);
        if (pathToDigest)
            rmSync(pathToDigest, { force: true });
        throw error;
    }
}
function prepareTarget(pending, path) {
    const { root, base, inputs, unborn } = pending;
    const head = headOf(root);
    const resolveConflict = () => new Error(`Resolve and stage the vault merge conflicts in ${path}, then rerun finish.`);
    if (headOf(path, "MERGE_HEAD")) {
        if (git(path, ["ls-files", "--unmerged"]))
            throw resolveConflict();
        git(path, ["commit", "--quiet", "--no-edit"], { env: IDENTITY });
    }
    const current = headOf(path);
    if (!head && !unborn)
        throw new Error("The vault no longer has a committed HEAD.");
    const consumed = inputs.filter((item) => item.approved && !lstatSync(join(path, item.path), { throwIfNoEntry: false }));
    if (current === base || (current !== head && pending.target !== head)) {
        const ignored = new Set(inputs.filter((item) => !consumed.includes(item)).map((item) => item.path));
        const changed = dirty(path).filter((file) => !ignored.has(file));
        if (changed.length) {
            git(path, ["add", "-A", "--", ...changed]);
            const message = current === base ? ["-m", `dream: ${localDate()}`] : ["--amend", "--no-edit", "--allow-empty"];
            git(path, ["commit", "--quiet", ...message, "--", ...changed], { env: IDENTITY });
        }
    }
    const isolated = headOf(path);
    let target = isolated === base ? head : isolated;
    if (isolated !== base && head && head !== base && head !== isolated) {
        if (pending.target === head)
            target = head;
        else {
            const tree = git(root, ["merge-tree", "--write-tree", head, isolated], { allowMissing: true }).trim();
            if (!tree) {
                git(path, ["merge", "--no-ff", "--no-commit", "--no-autostash", head], { env: IDENTITY, allowMissing: true });
                if (headOf(path, "MERGE_HEAD"))
                    throw resolveConflict();
                throw new Error(`Could not prepare a merge in ${path}. The isolated dream changes are still available.`);
            }
            target = tree === git(root, ["rev-parse", `${head}^{tree}`]).trim() ? head :
                git(root, ["commit-tree", tree, "-p", head, "-m", `dream: ${localDate()}`], { env: IDENTITY }).trim();
        }
    }
    return { root, base, head, target, isolated, consumed };
}
function prepareApprovalRecovery({ root, base, head, target, isolated, consumed }) {
    const changed = new Set(git(root, ["diff", "--name-only", "--no-renames", "-z", base, isolated]).split("\0"));
    const local = new Set(dirty(root, head || base));
    const backupDir = join(root, INBOX, `.agentkit-dream-${base.slice(0, 12)}`);
    const backupFor = (file) => join(backupDir, basename(file));
    const approvalExists = (location, { path: file, hash }) => {
        const stat = lstatSync(location, { throwIfNoEntry: false });
        if (stat && (!stat.isFile() || createHash("sha256").update(readFileSync(location)).digest("hex") !== hash)) {
            throw new Error(`Approved inbox item changed during the dream: ${file}`);
        }
        return stat !== undefined;
    };
    const index = new Map();
    for (const item of consumed) {
        const file = item.path;
        const live = join(root, file);
        const backup = backupFor(file);
        const onDisk = approvalExists(live, item);
        const saved = approvalExists(backup, item);
        if (onDisk && saved)
            throw new Error(`Approved inbox item was recreated during the dream: ${file}`);
        const entry = git(root, ["ls-files", "--stage", "-z", "--", file]);
        if (entry) {
            if (git(root, ["diff", "--cached", "--name-only", "--", file])) {
                const source = onDisk ? live : saved ? backup : undefined;
                const staged = /^[0-7]+ ([a-f0-9]+) 0\t/.exec(entry)?.[1];
                if (!source || !staged || staged !== git(root, ["hash-object", `--path=${file}`, source]).trim()) {
                    throw new Error(`Approved inbox item has distinct staged edits: ${file}`);
                }
            }
            index.set(file, entry);
        }
        local.delete(file);
    }
    if (head !== target) {
        const conflict = [...changed].find((file) => local.has(file));
        if (conflict)
            throw new Error(`Vault file changed during the dream: ${conflict}`);
    }
    return { index, backupDir, backupFor, approvalExists };
}
function publish(state, pending) {
    const prepared = prepareTarget(pending, worktreePath());
    const { root, base, head, target, isolated, consumed } = prepared;
    if (target && pending.target !== target) {
        pending.target = target;
        saveState(state);
    }
    const { index, backupDir, backupFor, approvalExists } = prepareApprovalRecovery(prepared);
    try {
        for (const item of consumed) {
            const live = join(root, item.path);
            if (!approvalExists(live, item))
                continue;
            mkdirSync(backupDir, { mode: 0o700, recursive: true });
            if (!lstatSync(backupDir).isDirectory())
                throw new Error("Expected a real vault approval backup directory.");
            const backup = backupFor(item.path);
            if (lstatSync(backup, { throwIfNoEntry: false }))
                throw new Error(`Approval backup already exists: ${backup}`);
            renameSync(live, backup);
            approvalExists(backup, item);
        }
        if (index.size)
            git(root, ["update-index", "--force-remove", "--", ...index.keys()]);
        if (head !== target)
            git(root, ["merge", "--ff-only", "--no-edit", "--no-overwrite-ignore", target]);
    }
    catch (error) {
        try {
            for (const item of consumed) {
                const backup = backupFor(item.path);
                if (!lstatSync(backup, { throwIfNoEntry: false }))
                    continue;
                linkSync(backup, join(root, item.path));
                unlinkSync(backup);
            }
        }
        finally {
            const restore = [...index].filter(([file]) => !git(root, ["ls-files", "-z", "--", file])).map(([, entry]) => entry);
            if (restore.length)
                git(root, ["update-index", "-z", "--index-info"], { input: restore.join("") });
        }
        throw error;
    }
    for (const item of consumed) {
        const backup = backupFor(item.path);
        if (approvalExists(backup, item))
            unlinkSync(backup);
    }
}
export function finish(failed = false) {
    const state = loadState();
    const pending = state.pending;
    if (!pending)
        throw new Error("Run vault dream prepare before finish.");
    if (located() !== pending.root)
        throw new Error("The configured vault changed during the dream.");
    pending.failed ??= failed;
    saveState(state);
    try {
        if (!pending.published) {
            publish(state, pending);
            pending.published = true;
            saveState(state);
        }
        if (existsSync(worktreePath()))
            git(pending.root, ["worktree", "remove", "--force", worktreePath()]);
    }
    catch (error) {
        log(`commit failed: ${fail(error)}`);
        console.error(fail(error));
        return false;
    }
    if (pending.digest)
        rmSync(pending.digest, { force: true });
    if (!pending.failed)
        state.last_run = pending.until;
    delete state.pending;
    saveState(state);
    return true;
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
    const stdin = runner(config)?.stdin;
    if (!stdin)
        return undefined;
    if (stdin === "prompt")
        return prompt(info);
    const skills = SKILLS.map((file) => readFileSync(file, "utf8")).join("\n\n");
    const source = info.digest ? readFileSync(info.digest, "utf8") : noSessions;
    return `${MARKER}\nYou maintain the knowledge vault at ${info.vault}. Follow the vault-dream instructions below. The vault-capture, vault-lint and vault-prune instructions it refers to follow it, and the session digest comes last. Write only inside the vault. Do not run git: the runner commits what you change.\n\n${skills}\n\n${obsolete(info)}\n\n${source}\n`;
}
function hasApprovedInbox(root) {
    const inputs = git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", INBOX]);
    return inputs.split("\0").some((file) => /^00 Inbox\/[^/]+\.md$/.test(file) &&
        lstatSync(join(root, file), { throwIfNoEntry: false })?.isFile() &&
        isProperty(properties(join(root, file)), "approved", "true"));
}
function run(config) {
    if (!config.runner || config.runner === "none")
        return 0;
    const state = loadState();
    if (state.pending) {
        if (state.pending.failed === undefined)
            throw new Error("A vault dream is pending. Run finish before starting another.");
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
    if ((values.config !== undefined && command !== "run") || (values.failed && command !== "finish")) {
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
