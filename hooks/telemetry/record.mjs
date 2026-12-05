import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { stdin } from "node:process";
import { fileURLToPath } from "node:url";
import { isRecord } from "../runtime/value.mjs";
import { isDashboardCommand } from "./commands.mjs";
import { recordCodexActivation, writeEvents } from "./store.mjs";
import { skillNames } from "./contracts.mjs";
const skills = new Set(skillNames);
const commands = new Set(["engineering-mode", "telemetry", "dashboard"]);
const subagents = new Set(["blind-reviewer", "implementer", "scout", "web-researcher"]);
const root = fileURLToPath(new URL("../../", import.meta.url));
const tools = new Map([
    ["bash", "shell"], ["powershell", "shell"], ["shell", "shell"], ["exec_command", "shell"],
    ["read", "read"], ["read_file", "read"], ["get_file_contents", "read"],
    ["write", "write"], ["edit", "write"], ["multiedit", "write"], ["apply_patch", "write"], ["delete", "write"],
    ["glob", "search"], ["grep", "search"], ["rg", "search"], ["codesearch", "search"],
    ["websearch", "network"], ["webfetch", "network"], ["web_search", "network"],
    ["agent", "subagent"], ["task", "subagent"], ["spawn_agent", "subagent"], ["skill", "skill"],
]);
const cursorKinds = new Map([
    ["sessionStart", "SessionStart"], ["sessionEnd", "SessionEnd"], ["beforeSubmitPrompt", "UserPromptSubmit"],
    ["stop", "Stop"], ["postToolUse", "PostToolUse"], ["postToolUseFailure", "PostToolUseFailure"],
    ["subagentStart", "SubagentStart"], ["subagentStop", "SubagentStop"],
]);
function id(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 512 ? value : undefined;
}
function integer(value) {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
function hash(...values) {
    return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
function ownSkillFile(path) {
    if (typeof path !== "string" || !isAbsolute(path) || basename(path) !== "SKILL.md")
        return;
    try {
        const parts = relative(root, realpathSync(path)).split(sep);
        const name = parts[0] === "skills" && parts.length === 3 ? parts[1] : undefined;
        if (name && skills.has(name))
            return name;
        if (parts.join("/") === "features/obsidian/vault/SKILL.md")
            return "vault";
    }
    catch {
        // A host can report a path from a sandbox that has already closed.
        return;
    }
}
function namedSkill(host, value, allowLinked) {
    if (typeof value !== "string")
        return;
    if (value.startsWith("agentkit:")) {
        const name = value.slice("agentkit:".length);
        return skills.has(name) ? name : undefined;
    }
    if (!allowLinked || !skills.has(value))
        return;
    const hostDirectory = host === "claude" ? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")
        : host === "codex" ? process.env.CODEX_HOME ?? join(homedir(), ".codex") : join(homedir(), ".cursor");
    return ownSkillFile(join(hostDirectory, "skills", value, "SKILL.md")) === value ? value : undefined;
}
function slashSelection(host, event) {
    if (typeof event.prompt !== "string")
        return;
    if (host === "codex") {
        const name = /^\$(?<name>(?:agentkit:)?[a-z-]+)(?=$|\s)/.exec(event.prompt)?.groups?.name;
        return namedSkill(host, name, true);
    }
    if (host === "cursor") {
        const name = /^\/([a-z-]+)(?=$|\s)/.exec(event.prompt)?.[1];
        if (name && Array.isArray(event.attachments) && event.attachments.some((attachment) => isRecord(attachment) && ownSkillFile(attachment.file_path) === name))
            return name;
        return namedSkill(host, name, true);
    }
}
function toolCategory(value) {
    if (typeof value !== "string" || !value)
        return;
    const tool = value.toLowerCase();
    if (tool.startsWith("mcp__") || tool.startsWith("mcp:"))
        return "mcp";
    return tools.get(tool) ?? "other";
}
function outcomeOf(host, kind, category, event) {
    if (kind === "PostToolUseFailure")
        return event.is_interrupt === true ? undefined : "failure";
    if (host !== "codex")
        return "success";
    const result = event.tool_response;
    if (!isRecord(result))
        return;
    if (category === "shell" && typeof result.exit_code === "number")
        return result.exit_code === 0 ? "success" : "failure";
    if (category === "mcp" && (typeof result.isError === "boolean" || Array.isArray(result.content))) {
        return result.isError === true ? "failure" : "success";
    }
}
function readPath(event, category) {
    const input = event.tool_input;
    if (!isRecord(input))
        return;
    if (category === "read") {
        const path = input.file_path ?? input.path ?? input.filePath;
        return typeof path === "string" ? path : undefined;
    }
    if (category !== "shell" || typeof input.command !== "string")
        return;
    // Recognize a single read command with a literal path. Shell expressions may do unrelated work.
    const read = /^(?:cat(?: --)?|head(?: -n \d+)?|sed -n '\d+(?:,\d+)?p')\s+(?:'([^']+)'|"([^"$\x60\\]+)"|([A-Za-z0-9_./:\\-]+))\s*$/.exec(input.command);
    const path = read?.[1] ?? read?.[2] ?? read?.[3];
    if (path)
        return isAbsolute(path) || typeof event.cwd !== "string" ? path : resolve(event.cwd, path);
}
function ownReference(path) {
    if (!path || !isAbsolute(path) || !path.endsWith(".md"))
        return;
    try {
        const file = relative(root, realpathSync(path)).split(sep).join("/");
        const match = /^(?:skills\/([a-z-]+)|features\/obsidian\/(vault))\/references\/([\w./-]+)\.md$/.exec(file);
        const skill = match?.[1] ?? match?.[2];
        if (skill && skills.has(skill))
            return `${skill}/${match?.[3]}`;
    }
    catch {
        // The host can report a path from a sandbox that has already closed.
    }
}
function pluginVersion(host) {
    try {
        const directory = { codex: ".codex-plugin", claude: ".claude-plugin", cursor: ".cursor-plugin" };
        const manifest = JSON.parse(readFileSync(join(root, directory[host], "plugin.json"), "utf8"));
        if (isRecord(manifest) && typeof manifest.version === "string" && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(manifest.version))
            return manifest.version;
    }
    catch {
        // Version metadata may be absent from an older package.
    }
}
function subagentOutcome(status) {
    return status === "completed" ? "success" : status === "error" ? "failure" : undefined;
}
function reportedDuration(event) {
    const value = event.duration_ms ?? event.duration;
    return typeof value === "number" ? integer(Math.round(value)) : undefined;
}
function toolActivity(host, kind, event, key) {
    const name = toolCategory(event.tool_name);
    if (!name)
        return [];
    if (kind === "PreToolUse")
        return key ? [{ kind: "tool", phase: "start", name, key }] : [];
    const outcome = outcomeOf(host, kind, name, event);
    const events = [{ kind: "tool", phase: "end", name, key, outcome, durationMs: reportedDuration(event) }];
    if (kind === "PostToolUse" && outcome !== "failure") {
        const nameFromTool = host === "claude" && name === "skill" && isRecord(event.tool_input)
            ? namedSkill(host, event.tool_input.skill, true) : undefined;
        if (nameFromTool)
            events.push({ kind: "skill", phase: "start", name: nameFromTool, key, origin: "agent" });
        const path = readPath(event, name);
        const reference = ownReference(path);
        if (reference) {
            events.push({ kind: "reference-read", name: reference, key });
            const agent = event.agent_type ?? event.subagent_type;
            const slug = typeof agent === "string" ? agent.replace(/^agentkit:/, "") : "";
            if (id(event.agent_id ?? event.subagent_id) || (host === "cursor" && event.subagent_type)) {
                const scope = subagents.has(slug) ? slug : "other";
                events.push({ kind: "subagent-reference", name: `${reference.split("/", 1)[0]}/${scope}`, key });
            }
        }
        if (host !== "claude") {
            const nameFromRead = ownSkillFile(path);
            if (nameFromRead)
                events.push({ kind: "skill-access", name: nameFromRead, key });
        }
    }
    return events;
}
function activities(host, kind, event, session) {
    const operation = (value) => {
        const identifier = id(value);
        return identifier ? hash(session, identifier) : undefined;
    };
    const turn = () => operation(host === "cursor" ? event.generation_id : event.turn_id);
    switch (kind) {
        case "SessionStart":
        case "SessionEnd":
            return [{ kind: "session", phase: kind === "SessionStart" ? "start" : "end" }];
        case "UserPromptSubmit": {
            const key = turn();
            if (host === "codex" && typeof event.prompt === "string" && isDashboardCommand(event.prompt)) {
                return [{ kind: "command", name: "dashboard", key }];
            }
            const result = [{ kind: "turn", phase: "start", key }];
            const name = slashSelection(host, event);
            if (name)
                result.push({ kind: "skill", phase: "start", name, key, origin: "manual" });
            return result;
        }
        case "UserPromptExpansion": {
            if (host !== "claude" || event.expansion_type !== "slash_command" || typeof event.command_name !== "string")
                return [];
            const name = namedSkill(host, event.command_name, event.command_source === "userSettings");
            if (name)
                return [{ kind: "skill", phase: "start", name, origin: "manual" }];
            const command = /^agentkit:([a-z-]+)$/.exec(event.command_name)?.[1];
            return command && commands.has(command) ? [{ kind: "command", name: command }] : [];
        }
        case "Stop":
        case "StopFailure":
        case "Interrupt":
            return [{ kind: "turn", phase: "end", key: turn(),
                    outcome: kind === "StopFailure" || event.status === "error" ? "failure" : undefined, durationMs: reportedDuration(event) }];
        case "PreToolUse":
        case "PostToolUse":
        case "PostToolUseFailure":
            return toolActivity(host, kind, event, operation(event.tool_use_id));
        case "SubagentStart":
        case "SubagentStop": {
            const agent = host === "cursor" ? event.subagent_type : event.agent_type;
            const slug = typeof agent === "string" ? agent.replace(/^agentkit:/, "") : "";
            return [{ kind: "subagent", phase: kind === "SubagentStart" ? "start" : "end",
                    name: subagents.has(slug) ? slug : "other", key: operation(host === "cursor" ? event.subagent_id : event.agent_id),
                    outcome: subagentOutcome(event.status), durationMs: reportedDuration(event) }];
        }
        default:
            return [];
    }
}
export function recordHook(host, payload, { at = Date.now(), stateDirectory } = {}) {
    if (!isRecord(payload) || typeof payload.hook_event_name !== "string")
        return;
    const event = payload.hook_event_name;
    const kind = host === "cursor" ? cursorKinds.get(event) : event;
    if (!kind)
        return;
    const identifier = id(host === "cursor" ? payload.parent_conversation_id ?? payload.conversation_id ?? payload.session_id : payload.session_id);
    if (!identifier)
        return;
    const session = hash(host, identifier);
    const activity = activities(host, kind, payload, session);
    if (kind === "SessionStart" || activity.some(event => event.kind === "skill" || event.kind === "reference-read")) {
        const version = pluginVersion(host);
        if (version)
            activity.push({ kind: "plugin-version", name: version, key: hash(version, String(Math.floor(at / 86_400_000))) });
    }
    writeEvents(activity.map(event => ({ at, host, session, ...event })), stateDirectory);
}
async function main() {
    const host = process.argv[2];
    if (host === "--activate") {
        const [, , , turnKey, name] = process.argv;
        if (!turnKey || !/^[a-f0-9]{64}$/.test(turnKey) || !name || !skills.has(name))
            throw new Error("Expected a Codex turn key and an Agentkit skill name.");
        const path = name === "vault" ? "features/obsidian/vault/SKILL.md" : `skills/${name}/SKILL.md`;
        process.stdout.write(readFileSync(join(root, path), "utf8"));
        const session = id(process.env.CODEX_THREAD_ID);
        if (session) {
            try {
                recordCodexActivation(hash("codex", session), turnKey, name, Date.now(), pluginVersion("codex"));
            }
            catch {
                console.error("Could not record the Codex skill activation.");
            }
        }
        return;
    }
    if (host !== "claude" && host !== "codex" && host !== "cursor")
        return;
    try {
        const at = Date.now();
        let input = "";
        let oversized = false;
        stdin.setEncoding("utf8");
        for await (const chunk of stdin) {
            if (!oversized)
                input += chunk;
            if (input.length > 8 * 1024 * 1024) {
                input = "";
                oversized = true;
            }
        }
        if (oversized)
            return;
        const event = JSON.parse(input);
        recordHook(host, event, { at });
        if (host === "codex" && isRecord(event) && event.hook_event_name === "UserPromptSubmit") {
            const session = id(event.session_id);
            const turn = id(event.turn_id);
            if (session && turn) {
                const key = hash(hash(host, session), turn);
                const script = fileURLToPath(import.meta.url);
                const additionalContext = `When applying an Agentkit skill this turn, load its router with Node script ${JSON.stringify(script)} and arguments --activate ${key} SKILL_NAME. Use ordinary reads for source inspection.`;
                console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext } }));
            }
        }
    }
    catch {
        // Telemetry is observational. Input and storage failures must leave the host in control.
        return;
    }
}
if (import.meta.main)
    await main();
