import { createHash } from "node:crypto";
import { appendFileSync, constants, copyFileSync, cpSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, closeSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, unlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { INBOX, isProperty, properties } from "./vault.mjs";
const LOG = "90 System/log.md";
const contentHash = (content) => createHash("sha256").update(content).digest("hex");
const posix = (root, file) => relative(root, file).split(sep).join("/");
const isPrivate = (name) => name === ".git" || name.startsWith(".agentkit-dream-");
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
export const safeVaultPath = (path) => safePathOn(path, process.platform);
/** The platform is a parameter so tests can check the Windows rules on any system. */
export function safePathOn(path, platform) {
    return typeof path === "string" && path.split("/").every((part) => part !== "" && part !== "." && part !== ".." && !isPrivate(part) && !part.includes("\0") &&
        (platform !== "win32" || !/[\\:]/.test(part)));
}
export function isApproved(root, path) {
    const inbox = INBOX + "/";
    return path.startsWith(inbox) && !path.slice(inbox.length).includes("/") && path.endsWith(".md") &&
        stat(join(root, path))?.isFile() === true && isProperty(properties(join(root, path)), "approved", "true");
}
export function hasApprovedInbox(root) {
    const inbox = join(root, INBOX);
    return stat(inbox)?.isDirectory() === true &&
        readdirSync(inbox).some((name) => isApproved(root, `${INBOX}/${name}`));
}
export function withVaultLock(directory, action) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const lock = new DatabaseSync(join(directory, "dream-lock.sqlite"));
    try {
        try {
            lock.exec("BEGIN IMMEDIATE");
        }
        catch (error) {
            if (error instanceof Error && "errcode" in error && error.errcode === 5) {
                throw new Error("Another vault dream command is running.", { cause: error });
            }
            throw error;
        }
        return action();
    }
    finally {
        lock.close();
    }
}
export function takeSnapshot(root, baseline, work) {
    cpSync(root, baseline, { recursive: true, preserveTimestamps: true, filter: (source) => {
            if (source === root)
                return true;
            const entry = stat(source);
            return safeVaultPath(posix(root, source)) && !!entry && (entry.isDirectory() || entry.isFile());
        } });
    cpSync(baseline, work, { recursive: true, preserveTimestamps: true });
}
function files(root, folder = root, found = new Map()) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const file = join(folder, entry.name);
        const path = posix(root, file);
        if (!safeVaultPath(path))
            continue;
        if (entry.isDirectory())
            files(root, file, found);
        else if (entry.isFile())
            found.set(path, contentHash(readFileSync(file)));
        else
            throw new Error(`The dream created an unsupported vault file: ${path}`);
    }
    return found;
}
function vaultFile(root, path, createParents = false) {
    const parts = path.split("/");
    const name = parts.pop();
    for (const part of parts) {
        root = join(root, part);
        if (!stat(root) && createParents)
            mkdirSync(root, { recursive: true });
        const kind = stat(root);
        if (kind && !kind.isDirectory())
            throw new Error(`Vault path changed during the dream: ${path}`);
    }
    const file = join(root, name);
    const kind = stat(file);
    if (kind && !kind.isFile())
        throw new Error(`Vault path changed during the dream: ${path}`);
    return file;
}
function hash(file) {
    const entry = stat(file);
    if (!entry)
        return undefined;
    if (!entry.isFile())
        throw new Error(`Expected a regular file: ${file}`);
    return contentHash(readFileSync(file));
}
const publicationFolder = ({ root, id }) => join(root, `.agentkit-dream-${id}`);
const backupFile = (publication, path) => join(publicationFolder(publication), contentHash(path) + ".previous");
function stageFolder(publication) {
    const folder = publicationFolder(publication);
    if (!stat(folder))
        mkdirSync(folder, { mode: 0o700 });
    if (!stat(folder)?.isDirectory())
        throw new Error("Expected a real vault publication directory.");
    return folder;
}
function cleanPublication(publication) {
    const folder = publicationFolder(publication);
    if (!stat(folder))
        return;
    if (!stat(folder)?.isDirectory() || readdirSync(folder).length > 0) {
        throw new Error(`Review and move the remaining vault recovery files in ${folder} before finishing.`);
    }
    rmdirSync(folder);
}
function recoverBackup(backup, live, change) {
    if (hash(backup) === change.before)
        return;
    if (!stat(live))
        linkSync(backup, live);
    if (hash(backup) === hash(live))
        unlinkSync(backup);
    throw new Error(`Vault file changed during the dream: ${change.path}`);
}
function applyFile(publication, work, change, saved) {
    const live = vaultFile(publication.root, change.path, change.after !== undefined);
    const name = contentHash(change.path);
    const folder = stageFolder(publication);
    const backup = backupFile(publication, change.path);
    const staged = join(folder, name + ".next");
    try {
        if (stat(backup))
            recoverBackup(backup, live, change);
        if (hash(live) !== change.after) {
            if (!stat(backup) && hash(live) !== change.before) {
                throw new Error(`Vault file changed during the dream: ${change.path}`);
            }
            if (change.after !== undefined) {
                rmSync(staged, { force: true });
                copyFileSync(join(work, change.path), staged, constants.COPYFILE_EXCL);
                if (hash(staged) !== change.after)
                    throw new Error(`Dream output changed during publication: ${change.path}`);
            }
            if (!stat(backup) && stat(live)) {
                renameSync(live, backup);
                recoverBackup(backup, live, change);
            }
            if (change.after !== undefined)
                linkSync(staged, live);
        }
        if (stat(backup))
            recoverBackup(backup, live, change);
        saved();
        if (stat(backup))
            unlinkSync(backup);
    }
    catch (error) {
        if (stat(backup) && !stat(live)) {
            linkSync(backup, live);
            unlinkSync(backup);
        }
        throw error;
    }
    finally {
        rmSync(staged, { force: true });
    }
}
function appendLog(publication, baseline, work) {
    const baseFile = join(baseline, LOG);
    const previous = stat(baseFile) ? readFileSync(baseFile, "utf8") : "";
    const updated = readFileSync(join(work, LOG), "utf8");
    if (!updated.startsWith(previous))
        throw new Error("Dream can only append to 90 System/log.md.");
    const suffix = updated.slice(previous.length);
    const marker = `<!-- agentkit dream ${publication.id} -->`;
    const live = vaultFile(publication.root, LOG, true);
    const flags = constants.O_APPEND | constants.O_CREAT | constants.O_RDWR | (constants.O_NOFOLLOW | 0); // undefined on Windows, where `| 0` leaves 0
    const fd = openSync(live, flags);
    try {
        const current = readFileSync(fd, "utf8");
        if (!current.includes(marker)) {
            const separator = !current || current.endsWith("\n\n") ? "" : current.endsWith("\n") ? "\n" : "\n\n";
            appendFileSync(fd, `${separator}${suffix.replace(/^\s*\n/, "").trimEnd()}\n${marker}\n`);
        }
        const opened = fstatSync(fd);
        const latest = stat(live);
        // shortcut: only a rename between the open and the stat can replace the log, and a test cannot time that.
        /* node:coverage ignore next 3 */
        if (!latest || latest.dev !== opened.dev || latest.ino !== opened.ino) {
            throw new Error("The vault log was replaced during the dream. Rerun finish to append to the current log.");
        }
    }
    finally {
        closeSync(fd);
    }
}
function approvalGroups(publication, work, consumed) {
    const declaration = join(work, ".agentkit-dream-approvals.json");
    const groups = publication.groups.filter(([approval]) => consumed.some(({ path }) => path === approval));
    const recorded = new Set(groups.map(([approval]) => approval));
    if (stat(declaration)) {
        if (!stat(declaration)?.isFile())
            throw new Error("Expected a regular dream approval record.");
        const declared = JSON.parse(readFileSync(declaration, "utf8"));
        if (!declared || typeof declared !== "object" || Array.isArray(declared)) {
            throw new Error("Expected an object mapping approved proposals to their changed paths.");
        }
        for (const { path } of consumed) {
            if (recorded.has(path) || !Object.hasOwn(declared, path))
                continue;
            const related = declared[path];
            if (!Array.isArray(related) || !related.every(safeVaultPath) || related.includes(LOG)) {
                throw new Error(`Invalid related paths for approved proposal: ${path}`);
            }
            groups.push([path, ...related]);
            recorded.add(path);
        }
    }
    if (consumed.some(({ path }) => !recorded.has(path)))
        return [];
    const merged = [];
    for (const group of groups) {
        const paths = new Set(group);
        for (let index = merged.length - 1; index >= 0; index--) {
            const other = merged[index];
            if (![...other].some((path) => paths.has(path)))
                continue;
            for (const path of other)
                paths.add(path);
            merged.splice(index, 1);
        }
        merged.push(paths);
    }
    return merged.map((group) => [...group]);
}
export function publish(publication, baseline, work, save) {
    const before = files(baseline);
    const after = files(work);
    const completed = new Set(publication.completed);
    for (const path of completed) {
        const backup = backupFile(publication, path);
        if (stat(backup)) {
            if (hash(backup) !== before.get(path))
                throw new Error(`Review the vault recovery file ${backup}.`);
            unlinkSync(backup);
        }
        const staged = join(publicationFolder(publication), contentHash(path) + ".next");
        if (stat(staged))
            unlinkSync(staged);
    }
    const changes = new Map();
    for (const path of new Set([...before.keys(), ...after.keys()])) {
        if (!completed.has(path) && before.get(path) !== after.get(path)) {
            changes.set(path, { path, before: before.get(path), after: after.get(path) });
        }
    }
    const mark = (path) => {
        publication.completed.push(path);
        save();
    };
    const failed = [];
    const logChanged = changes.delete(LOG);
    const consumed = [...changes.values()].filter(({ path, after: value }) => value === undefined && isApproved(baseline, path));
    const groups = approvalGroups(publication, work, consumed);
    // A proposal without a record may affect any of the changed files.
    const allGroups = consumed.length && !groups.length ? [[...changes.keys()]] : groups;
    const grouped = new Set(allGroups.flat());
    for (const path of changes.keys())
        if (!grouped.has(path))
            allGroups.push([path]);
    for (const group of allGroups) {
        const pending = group.flatMap((path) => changes.get(path) ?? []);
        const ordered = pending.sort((left, right) => Number(left.after === undefined) - Number(right.after === undefined) ||
            Number(isApproved(baseline, left.path)) - Number(isApproved(baseline, right.path)));
        try {
            for (const change of ordered) {
                const observed = hash(vaultFile(publication.root, change.path));
                const backedUp = stat(backupFile(publication, change.path)) !== undefined;
                const consumesApproval = change.after === undefined && isApproved(baseline, change.path);
                if (!backedUp && observed !== change.before && (observed !== change.after || consumesApproval)) {
                    throw new Error(`Vault file changed during the dream: ${change.path}`);
                }
            }
            for (const change of ordered)
                applyFile(publication, work, change, () => mark(change.path));
        }
        catch (error) {
            failed.push(String(error));
        }
    }
    if (failed.length)
        throw new Error(failed.join("\n"));
    if (logChanged) {
        appendLog(publication, baseline, work);
        mark(LOG);
    }
    cleanPublication(publication);
}
