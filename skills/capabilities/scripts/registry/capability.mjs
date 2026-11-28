import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { inspect, parseArgs } from "node:util";
const statuses = ["candidate", "verified", "deprecated"];
const sideEffects = ["read-only", "repo-write", "beyond-repo"];
const secretPatterns = [/AKIA[0-9A-Z]{16}/, /sk-[A-Za-z0-9]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bpassword\s*[:=]\s*\S+/i];
const binaryExtensions = new Set([".png", ".jpg", ".jpeg", ".gif", ".pdf", ".zip"]);
const storePath = ".agents/skills";
function readText(path) {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}
function frontmatter(text) {
    const [first, ...lines] = text.split(/\r\n?|\n/);
    const fields = new Map();
    if (first?.trim() !== "---")
        return fields;
    let key = "";
    for (const line of lines) {
        if (line.trim() === "---")
            break;
        if (/^[ \t]/.test(line) && key) {
            fields.set(key, `${fields.get(key)} ${line.trim()}`);
        }
        else {
            const colon = line.indexOf(":");
            if (colon === -1)
                continue;
            key = line.slice(0, colon).trim();
            fields.set(key, line.slice(colon + 1).trim());
        }
    }
    return fields;
}
function setStatus(path, status) {
    const text = readText(path);
    const replacement = text.replace(/^(---[^\S\r\n]*\r?\n)([\s\S]*?)(\r?\n---[^\S\r\n]*(?=\r?\n|$))/, (_, start, fields, end) => start + fields.replace(/^status:[^\r\n]*/m, `status: ${status}`) + end);
    if (replacement === text) {
        if (frontmatter(text).get("status") === status)
            return;
        throw new Error(`no status field in ${path}`);
    }
    const temporary = mkdtempSync(join(dirname(path), ".capability-"));
    try {
        const staged = join(temporary, basename(path));
        writeFileSync(staged, replacement, { mode: statSync(path).mode });
        renameSync(staged, path);
    }
    finally {
        rmSync(temporary, { recursive: true, force: true });
    }
}
function load(path) {
    const file = join(path, "SKILL.md");
    const present = statSync(file, { throwIfNoEntry: false })?.isFile();
    const fields = present ? frontmatter(readText(file)) : new Map();
    const get = (key) => fields.get(key) ?? "";
    const cap = { path, name: get("name"), description: get("description"), status: get("status"),
        sideEffects: get("side-effects"), version: get("version"), testCommand: get("test-command"), problems: [] };
    if (!present) {
        cap.problems.push("no SKILL.md");
        return cap;
    }
    if (!cap.name)
        cap.problems.push("frontmatter has no name");
    else if (cap.name !== basename(path))
        cap.problems.push(`name ${inspect(cap.name)} does not match folder ${inspect(basename(path))}`);
    if (!cap.description)
        cap.problems.push("frontmatter has no description");
    if (!statuses.some((status) => status === cap.status)) {
        cap.problems.push(`status ${inspect(cap.status)} is not one of (${statuses.map((status) => inspect(status)).join(", ")})`);
    }
    if (!cap.sideEffects)
        cap.problems.push("frontmatter has no side-effects");
    else if (!sideEffects.includes(cap.sideEffects)) {
        cap.problems.push(`side-effects ${inspect(cap.sideEffects)} is not one of (${sideEffects.map((entry) => inspect(entry)).join(", ")})`);
    }
    return cap;
}
function store(root) {
    const path = join(root, storePath);
    if (!statSync(path, { throwIfNoEntry: false })?.isDirectory())
        return [];
    return readdirSync(path).sort().flatMap((name) => {
        const folder = join(path, name);
        return statSync(folder, { throwIfNoEntry: false })?.isDirectory() ? [load(folder)] : [];
    });
}
function containsSecret(path) {
    for (const entry of readdirSync(path, { withFileTypes: true, recursive: true })) {
        const file = join(entry.parentPath, entry.name);
        if (binaryExtensions.has(extname(file).toLowerCase()))
            continue;
        if (!statSync(file, { throwIfNoEntry: false })?.isFile())
            continue;
        try {
            if (secretPatterns.some((pattern) => pattern.test(readText(file))))
                return true;
        }
        catch {
            continue;
        }
    }
    return false;
}
function splitCommand(command, windows = process.platform === "win32") {
    const args = [];
    let token = "";
    let quote = "";
    let started = false;
    for (let i = 0; i < command.length; i += 1) {
        const letter = command.charAt(i);
        const next = command.charAt(i + 1);
        if (quote) {
            if (letter === quote)
                quote = "";
            else if (!windows && quote === '"' && letter === "\\" && (next === '"' || next === "\\")) {
                token += next;
                i += 1;
            }
            else
                token += letter;
        }
        else if (/[ \t\r\n]/.test(letter)) {
            if (started)
                args.push(token);
            token = "";
            started = false;
        }
        else {
            started = true;
            if (letter === "'" || letter === '"')
                quote = letter;
            else if (!windows && letter === "\\") {
                if (!next)
                    throw new Error("no escaped character");
                token += next;
                i += 1;
            }
            else
                token += letter;
        }
    }
    if (quote)
        throw new Error("no closing quotation");
    if (started)
        args.push(token);
    return args;
}
function hasPythonTests(path) {
    const tests = join(path, "tests");
    return statSync(tests, { throwIfNoEntry: false })?.isDirectory() === true &&
        readdirSync(tests).some((name) => /^test_.*\.py$/.test(name));
}
function runTests(cap) {
    let args;
    if (cap.testCommand) {
        args = splitCommand(cap.testCommand);
    }
    else {
        if (!hasPythonTests(cap.path))
            return { ok: false, detail: "no tests under tests/" };
        args = [process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3"),
            "-m", "unittest", "discover", "-s", resolve(cap.path, "tests"), "-p", "test_*.py"];
    }
    const [program, ...options] = args;
    if (!program)
        return { ok: false, detail: "empty test-command" };
    const run = spawnSync(program, options, { cwd: cap.testCommand ? cap.path : undefined, encoding: "utf8" });
    if (run.error)
        return { ok: false, detail: run.error.message };
    const tail = (run.stderr + run.stdout).trim().split(/\r?\n/).at(-1);
    return { ok: run.status === 0, detail: tail || `exit ${run.status ?? run.signal}` };
}
function main(args) {
    const usage = "usage: capability.mjs [--root PATH] {list,find,inspect,test,promote,disable,report}";
    const { positionals: [command, name, ...extra], values } = parseArgs({
        args, allowPositionals: true, options: {
            root: { type: "string", default: "." }, all: { type: "boolean" }, reviewed: { type: "boolean" },
            help: { type: "boolean", short: "h" },
        },
    });
    if (values.help) {
        console.log(usage);
        return 0;
    }
    if (!command || extra.length || values.all && command !== "list" || values.reviewed && command !== "promote") {
        console.error(usage);
        return 2;
    }
    const root = values.root;
    if (command === "list" || command === "find" || command === "report") {
        if (command === "find" ? name === undefined : name !== undefined) {
            console.error(usage);
            return 2;
        }
        const caps = store(root);
        if (command === "report") {
            const counts = statuses.map((status) => `${status}: ${caps.filter((cap) => cap.status === status).length}`);
            console.log(`capabilities: ${caps.length}  ${counts.join("  ")}`);
            const untested = caps.filter((cap) => cap.status !== "deprecated" && !cap.testCommand && !hasPythonTests(cap.path));
            if (untested.length)
                console.log(`without tests: ${untested.map((cap) => cap.name).join(", ")}`);
            const broken = caps.filter((cap) => cap.problems.length).length;
            if (broken)
                console.log(`with problems: ${broken}`);
            return 0;
        }
        const query = name?.toLowerCase();
        for (const cap of caps) {
            if (cap.status === "deprecated" && !values.all)
                continue;
            if (query !== undefined && !cap.name.toLowerCase().includes(query) && !cap.description.toLowerCase().includes(query))
                continue;
            const mark = cap.problems.length ? "!" : " ";
            console.log(`${mark} ${cap.name.padEnd(24)} ${cap.status.padEnd(10)} ${cap.sideEffects.padEnd(11)} ${cap.description.slice(0, 60)}`);
        }
        return 0;
    }
    if ((command !== "inspect" && command !== "test" && command !== "promote" && command !== "disable") || name === undefined) {
        console.error(usage);
        return 2;
    }
    const path = join(root, storePath, name);
    if (!name || name === "." || name === ".." || /[\\/]/.test(name) ||
        !statSync(path, { throwIfNoEntry: false })?.isDirectory())
        throw new Error(`no capability named ${name}`);
    const cap = load(path);
    if (command === "inspect") {
        console.log(`name:         ${cap.name}\nstatus:       ${cap.status}\nside-effects: ${cap.sideEffects}\nversion:      ${cap.version}\nfolder:       ${cap.path}\ndescription:  ${cap.description}`);
        for (const problem of cap.problems)
            console.log(`problem:      ${problem}`);
        return cap.problems.length ? 1 : 0;
    }
    if (command === "disable") {
        setStatus(join(path, "SKILL.md"), "deprecated");
        console.log(`${cap.name}: deprecated, excluded from list and find`);
        return 0;
    }
    if (command === "test") {
        const { ok, detail } = runTests(cap);
        console.log(`${cap.name}: ${detail}`);
        return ok ? 0 : 1;
    }
    if (cap.status !== "candidate") {
        console.log(`${cap.name}: only candidates promote, this one is ${cap.status}`);
        return 1;
    }
    if (cap.problems.length) {
        for (const problem of cap.problems)
            console.log(`${cap.name}: ${problem}`);
        return 1;
    }
    if (cap.sideEffects === "beyond-repo" && !values.reviewed) {
        console.log(`${cap.name}: acts beyond the repository; promote needs the user's --reviewed`);
        return 1;
    }
    if (containsSecret(path)) {
        console.log(`${cap.name}: secret-looking material in the capability folder; find and remove it before promoting`);
        return 1;
    }
    const { ok, detail } = runTests(cap);
    if (!ok) {
        console.log(`${cap.name}: promotion blocked, ${detail}`);
        return 1;
    }
    setStatus(join(path, "SKILL.md"), "verified");
    console.log(`${cap.name}: verified (${detail})`);
    return 0;
}
if (import.meta.main) {
    try {
        process.exitCode = main(process.argv.slice(2));
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    }
}
