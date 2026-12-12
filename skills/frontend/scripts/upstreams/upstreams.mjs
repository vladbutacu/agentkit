import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
const routerRoot = fileURLToPath(new URL("../../", import.meta.url));
export const messageOf = (error) => error instanceof Error ? error.message : String(error);
function isSkill(value) {
    if (!value || typeof value !== "object")
        return false;
    const item = value;
    return typeof item.id === "string" && item.id.length > 0 &&
        typeof item.repository === "string" && /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(item.repository) &&
        !item.repository.endsWith("/..") && !item.repository.endsWith("/.") &&
        typeof item.commit === "string" && /^[0-9a-f]{40}$/.test(item.commit) &&
        typeof item.source_path === "string" && item.source_path.split("/").every((part) => !!part && part !== "." && part !== ".." && !/[\\:]/.test(part));
}
function loadSkills(router) {
    const lock = JSON.parse(readFileSync(join(router, "upstream.lock.json"), "utf8"));
    if (!lock || typeof lock !== "object" || !("skills" in lock) || !Array.isArray(lock.skills) || !lock.skills.every(isSkill)) {
        throw new Error("invalid upstream lock");
    }
    return lock.skills;
}
function select(skills, ids) {
    if (!ids.length)
        return skills;
    return skills.filter((item) => ids.includes(item.id));
}
export function gitPath(env = process.env, platform = process.platform) {
    const program = platform === "win32" ? "git.exe" : "git";
    for (const part of (env.PATH ?? "").split(delimiter)) {
        const file = resolve(part.replace(/^"|"$/g, ""), program);
        try {
            accessSync(file, constants.X_OK);
            if (statSync(file).isFile())
                return file;
        }
        catch {
            continue;
        }
    }
}
function git(cwd, args) {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (result.error && "code" in result.error && result.error.code === "ENOENT")
        throw new Error("git is required to fetch frontend specialist skills");
    if (result.error)
        throw result.error;
    if (result.status !== 0)
        throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout.trim();
}
function checkout(root, item) {
    return join(root, "upstreams", item.repository, item.commit);
}
function ensure(root, item) {
    const target = checkout(root, item);
    const marker = ".fex-verified";
    if (lstatSync(target, { throwIfNoEntry: false })?.isDirectory() &&
        existsSync(join(target, marker)) && existsSync(join(target, ".git")) &&
        git(target, ["rev-parse", "HEAD"]) === item.commit)
        return target;
    mkdirSync(dirname(target), { recursive: true });
    const temp = mkdtempSync(target + ".tmp-");
    try {
        git(temp, ["init", "-q"]);
        git(temp, ["remote", "add", "origin", `https://github.com/${item.repository}.git`]);
        git(temp, ["fetch", "-q", "--depth", "1", "origin", item.commit]);
        git(temp, ["checkout", "-q", "--detach", "FETCH_HEAD"]);
        const actual = git(temp, ["rev-parse", "HEAD"]);
        if (actual !== item.commit) {
            throw new Error(`commit verification failed for ${item.repository}: expected ${item.commit}, got ${actual}`);
        }
        writeFileSync(join(temp, marker), `${item.repository}\n${item.commit}\n`);
        rmSync(target, { recursive: true, force: true });
        renameSync(temp, target);
        return target;
    }
    finally {
        rmSync(temp, { recursive: true, force: true });
    }
}
function verify(root, item) {
    const target = checkout(root, item);
    if (!existsSync(join(target, ".git")))
        return "missing";
    const actual = git(target, ["rev-parse", "HEAD"]);
    if (actual !== item.commit)
        return `commit-mismatch:${actual}`;
    if (git(target, ["status", "--porcelain", "--untracked-files=no"]))
        return "modified";
    return statSync(join(target, item.source_path, "SKILL.md"), { throwIfNoEntry: false })?.isFile() ? "ok" : "path-missing";
}
export function main(args, router = routerRoot) {
    const usage = "usage: upstreams.mjs [--data-dir PATH] {ensure,path,verify,doctor} [SKILL ...]";
    let positionals;
    let dataDir;
    let help = false;
    try {
        const parsed = parseArgs({ args, allowPositionals: true, options: {
                "data-dir": { type: "string" }, help: { type: "boolean", short: "h" },
            } });
        positionals = parsed.positionals;
        dataDir = typeof parsed.values["data-dir"] === "string" ? parsed.values["data-dir"] : undefined;
        help = parsed.values.help === true;
    }
    catch (error) {
        console.error(`upstreams: ${messageOf(error)}`);
        return 2;
    }
    const [command, ...ids] = positionals;
    if (help) {
        console.log(usage);
        return 0;
    }
    if (command !== "ensure" && command !== "path" && command !== "verify" && command !== "doctor" ||
        command === "path" && ids.length !== 1 || command === "doctor" && ids.length) {
        console.error(usage);
        return 2;
    }
    try {
        const root = dataDir ? resolve(dataDir.replace(/^~(?=$|[\\/])/, homedir())) :
            resolve(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "agentkit-frontend");
        const available = loadSkills(router);
        const missing = [...new Set(ids)].filter((id) => !available.some((item) => item.id === id)).sort();
        if (missing.length) {
            console.error(`upstreams: unknown specialist skill(s): ${missing.join(", ")}`);
            return 2;
        }
        const skills = select(available, ids);
        if (command === "doctor") {
            console.log(`router_root\t${resolve(router)}\ndata_root\t${root}\ngit\t${gitPath() ?? "missing"}`);
        }
        if (command === "doctor" || command === "verify") {
            const statuses = skills.map((item) => [item.id, verify(root, item)]);
            for (const [id, status] of statuses)
                console.log(`${id}\t${status}`);
            return command === "doctor" || statuses.length && statuses.every(([, status]) => status === "ok") ? 0 : 1;
        }
        const paths = skills.map((item) => {
            const path = join(ensure(root, item), item.source_path);
            if (!statSync(join(path, "SKILL.md"), { throwIfNoEntry: false })?.isFile()) {
                throw new Error(`pinned upstream path missing SKILL.md: ${path}`);
            }
            return [item.id, path];
        });
        for (const [id, path] of paths)
            console.log(command === "path" ? path : `${id}\t${path}`);
        return 0;
    }
    catch (error) {
        console.error(`upstreams: ${messageOf(error)}`);
        return 1;
    }
}
if (import.meta.main)
    process.exitCode = main(process.argv.slice(2));
