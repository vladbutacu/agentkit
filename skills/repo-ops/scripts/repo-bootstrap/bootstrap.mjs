import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { EOL } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
const sharedSkills = ".agents/skills";
const localOverrides = "AGENTS.local.md";
const pointer = "@AGENTS.md";
const worktreeSecrets = ".env.local";
export const messageOf = (error) => error instanceof Error ? error.message : String(error);
function readText(path) {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}
/** Windows needs a junction to an absolute folder; elsewhere a relative link keeps the repository movable. */
export function makeLink(shared, path, platform = process.platform) {
    if (platform === "win32")
        symlinkSync(shared, path, "junction");
    else
        symlinkSync(relative(dirname(path), shared), path, "dir");
}
function findings(root, links) {
    const found = [];
    const agents = resolve(root, "AGENTS.md");
    if (!statSync(agents, { throwIfNoEntry: false })?.isFile()) {
        found.push({ message: "AGENTS.md is missing; write the project's rulebook" });
    }
    else if (!readText(agents).includes(localOverrides)) {
        found.push({ message: `AGENTS.md does not mention ${localOverrides}, where local overrides live` });
    }
    const claude = resolve(root, "CLAUDE.md");
    if (!existsSync(claude)) {
        found.push({ message: `CLAUDE.md is missing; it should hold the single line ${pointer}`,
            fix: () => writeFileSync(claude, pointer + EOL, { flag: "wx" }) });
    }
    else if (readText(claude).trim() !== pointer) {
        found.push({ message: `CLAUDE.md must contain only ${pointer}; move its content into AGENTS.md by hand` });
    }
    const shared = resolve(root, sharedSkills);
    if (!statSync(shared, { throwIfNoEntry: false })?.isDirectory()) {
        found.push({ message: `${sharedSkills} is missing`, fix: () => { mkdirSync(shared, { recursive: true }); } });
    }
    const ignore = resolve(root, ".gitignore");
    const ignored = new Set(existsSync(ignore) ? readText(ignore).split(/\r\n?|\n|\u0085|\u2028|\u2029/) : []);
    for (const entry of new Set([localOverrides, ...links])) {
        if (ignored.has(entry))
            continue;
        found.push({ message: `.gitignore does not list ${entry}`, fix: () => {
                const text = existsSync(ignore) ? readText(ignore) : "";
                const separator = text && !/[\r\n]$/.test(text) ? EOL : "";
                appendFileSync(ignore, separator + entry + EOL);
            } });
    }
    for (const link of new Set(links)) {
        const path = resolve(root, link);
        if (lstatSync(path, { throwIfNoEntry: false })) {
            if (!existsSync(path) || !existsSync(shared) || realpathSync(path) !== realpathSync(shared)) {
                found.push({ message: `${link} exists but does not point to ${sharedSkills}; remove it by hand` });
            }
        }
        else {
            found.push({ message: `${link} is missing`, fix: () => {
                    mkdirSync(dirname(path), { recursive: true });
                    makeLink(shared, path);
                } });
        }
    }
    const include = resolve(root, ".worktreeinclude");
    if (existsSync(resolve(root, worktreeSecrets)) &&
        (!statSync(include, { throwIfNoEntry: false })?.isFile() ||
            !readText(include).split(/\r\n?|\n|\u0085|\u2028|\u2029/).some((line) => line.trim() === worktreeSecrets))) {
        found.push({ message: `${worktreeSecrets} exists but .worktreeinclude does not name it` });
    }
    return found;
}
function main(args) {
    const [command, ...options] = args;
    const usage = "usage: bootstrap.mjs {check,apply} [--root PATH] [--link PATH ...]";
    if (command === "-h" || command === "--help") {
        console.log(usage);
        return 0;
    }
    if (command !== "check" && command !== "apply") {
        console.error(usage);
        return 2;
    }
    let parsed;
    try {
        parsed = parseArgs({ args: options, options: {
                root: { type: "string", default: process.cwd() },
                link: { type: "string", multiple: true, default: [] },
                help: { type: "boolean", short: "h" },
            } });
    }
    catch (error) {
        console.error(messageOf(error));
        return 2;
    }
    const { root, link, help } = parsed.values;
    if (help) {
        console.log(usage);
        return 0;
    }
    try {
        let remaining = findings(root, link);
        if (command === "apply") {
            for (const { message, fix } of remaining) {
                if (!fix)
                    continue;
                fix();
                console.log(`fixed: ${message}`);
            }
            remaining = findings(root, link);
        }
        for (const { message } of remaining)
            console.log(message);
        if (remaining.length)
            return 1;
        console.log("layout OK");
        return 0;
    }
    catch (error) {
        console.error(`error: ${messageOf(error)}`);
        return 1;
    }
}
if (import.meta.main)
    process.exitCode = main(process.argv.slice(2));
