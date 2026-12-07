import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { ARCHIVE, CATEGORIES, INBOX, NOTES, clean, expandHome, isProperty, localDate, locate, matchingFiles, properties } from "./vault.mjs";
const STALE_DAYS = 180;
const REVIEW_DAYS = 30;
const DAY = 86_400_000;
const PATH_SPAN = /`(~\/[^\x60\s]+|\/[^\x60\s/]+\/[^\x60\s]+)`/g;
const LINK = /\[\[([^\]|#]+)/g;
const posix = (root, path) => relative(root, path).split(sep).join("/");
const stem = (path) => basename(path, ".md");
function day(value) {
    const iso = /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        const parsed = Date.parse(iso);
        if (Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === iso && !iso.startsWith("0000"))
            return parsed;
    }
    const [, year, week, weekday = "1"] = /^(\d{4})-?W(\d{2})(?:-?(\d))?$/.exec(value) ?? [];
    if (year && year !== "0000" && week && Number(week) >= 1 && Number(week) <= 53 && /^[1-7]$/.test(weekday)) {
        const firstThursday = new Date(`${year}-01-04T00:00:00Z`);
        const weekend = (firstThursday.getUTCDay() + 6) % 7;
        const monday = firstThursday.getTime() + ((Number(week) - 1) * 7 - weekend) * DAY;
        return new Date(monday + 3 * DAY).getUTCFullYear() === Number(year) ? monday + (Number(weekday) - 1) * DAY : undefined;
    }
}
function missingPaths(text) {
    const missing = new Set();
    for (const [, path] of text.matchAll(PATH_SPAN)) {
        if (path && (path.startsWith("~/") || path.endsWith("/") || basename(path).includes(".")) &&
            !existsSync(expandHome(path)))
            missing.add(path);
    }
    return [...missing];
}
export function candidates(root, today = new Date(), days = STALE_DAYS) {
    const paths = [NOTES, INBOX, CATEGORIES].flatMap((folder) => matchingFiles(join(root, folder), "**/*.md"));
    const home = join(root, "Home.md");
    if (statSync(home, { throwIfNoEntry: false })?.isFile())
        paths.push(home);
    const links = paths.map((path) => [path, new Set(Array.from(readFileSync(path, "utf8").matchAll(LINK), ([, name]) => name?.trim()))]);
    const midnight = Date.parse(localDate(today));
    const found = [];
    for (const path of matchingFiles(join(root, NOTES), "**/*.md").sort()) {
        const meta = properties(path);
        const dates = ["updated", "created", "reviewed"].map((key) => day(meta[key]?.join(" ") ?? ""))
            .filter((value) => value !== undefined);
        const age = (midnight - (dates.length ? Math.max(...dates) : Date.parse(localDate(statSync(path).mtime)))) / DAY;
        const gone = missingPaths(readFileSync(path, "utf8"));
        if (age < days && !gone.length)
            continue;
        const reviewed = day(meta.reviewed?.join(" ") ?? "");
        if (gone.length && reviewed !== undefined && (midnight - reviewed) / DAY < REVIEW_DAYS)
            continue;
        found.push({ note: stem(path), path: posix(root, path), age_days: age,
            orphan: !links.some(([other, names]) => path !== other && names.has(stem(path))), missing_paths: gone });
    }
    return found.sort((left, right) => Number(!left.missing_paths.length) - Number(!right.missing_paths.length)
        || right.age_days - left.age_days || (left.note < right.note ? -1 : Number(left.note > right.note)));
}
export function archive(root, note, today, reason) {
    const target = join(root, ARCHIVE, basename(note));
    const added = [`archived: ${localDate(today)}`];
    if (reason.trim())
        added.push(`archived_reason: "${clean(reason).replaceAll('"', "'")}"`);
    const original = readFileSync(note, "utf8").replaceAll(/\r\n?/g, "\n");
    const end = original.indexOf("\n---", 3);
    const text = original.startsWith("---\n") && end >= 0
        ? `${original.slice(0, end)}\n${added.join("\n")}${original.slice(end)}`
        : `---\n${added.join("\n")}\n---\n${original}`;
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text, { encoding: "utf8", flag: "wx" });
    unlinkSync(note);
    return target;
}
export function applyApproved(root, protectedPaths = new Set(), recorded) {
    const touched = new Set();
    for (const proposal of matchingFiles(join(root, INBOX), "*.md").sort()) {
        const meta = properties(proposal);
        if (!isProperty(meta, "approved", "true") || !isProperty(meta, "kind", "proposal") ||
            !isProperty(meta, "action", "archive"))
            continue;
        const target = `${meta.target?.join(" ") ?? ""}.md`;
        const matches = matchingFiles(join(root, NOTES), "**/*.md").filter((note) => basename(note) === target);
        const note = matches[0];
        if (matches.length !== 1 || note === undefined || protectedPaths.has(posix(root, note)))
            continue;
        let moved;
        try {
            moved = archive(root, note, new Date(), meta.description?.join(" ") ?? "");
        }
        catch (error) {
            if (error instanceof Error && "code" in error && error.code === "EEXIST")
                continue;
            throw error;
        }
        unlinkSync(proposal);
        const paths = [proposal, note, moved].map((path) => posix(root, path));
        for (const path of paths)
            touched.add(path);
        recorded?.(paths);
    }
    return touched;
}
function main() {
    const usage = "usage: vault-prune.mjs candidates [--days N]";
    let positionals;
    let values;
    try {
        ({ positionals, values } = parseArgs({ allowPositionals: true,
            options: { days: { type: "string", default: String(STALE_DAYS) }, help: { type: "boolean", short: "h" } } }));
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        return 2;
    }
    const days = values.days ?? String(STALE_DAYS);
    if (values.help) {
        console.log(usage);
        return 0;
    }
    if (positionals.length !== 1 || positionals[0] !== "candidates" ||
        !/^[+-]?\d+$/.test(days) || !Number.isSafeInteger(Number(days))) {
        console.error(usage);
        return 2;
    }
    const root = locate();
    if (!root) {
        console.error("No knowledge vault found.");
        return 1;
    }
    console.log(JSON.stringify(candidates(root, new Date(), Number(days)), null, 2));
    return 0;
}
if (import.meta.main) {
    try {
        process.exitCode = main();
    }
    catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    }
}
