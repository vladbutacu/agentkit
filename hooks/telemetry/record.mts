import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { stdin } from "node:process";
import { fileURLToPath } from "node:url";
import { isRecord } from "../runtime/value.mts";
import { isDashboardCommand } from "./commands.mts";
import { fromFreehand, fromVibe } from "./host-events.mts";
import { hash, completedTurns, latestTurnKey, recordCodexActivation, writeEvents } from "./store.mts";
import { skillNames, type Host, type TelemetryEvent } from "./contracts.mts";

type Input = Record<string, unknown>;
type Activity = Omit<TelemetryEvent, "at" | "host" | "session">;
type Outcome = NonNullable<TelemetryEvent["outcome"]>;

const skills = new Set<string>(skillNames);
const commands = new Set(["engineering-mode", "telemetry", "dashboard"]);
const subagents = new Set(["blind-reviewer", "implementer", "scout", "web-researcher"]);
const root = fileURLToPath(new URL("../../", import.meta.url));
const tools = new Map([
  ["bash", "shell"], ["powershell", "shell"], ["shell", "shell"], ["exec_command", "shell"],
  ["read", "read"], ["read_file", "read"], ["get_file_contents", "read"],
  ["write", "write"], ["edit", "write"], ["multiedit", "write"], ["apply_patch", "write"], ["delete", "write"],
  ["fs_read", "read"], ["readfile", "read"], ["readcode", "read"],
  ["fs_write", "write"], ["fswrite", "write"], ["fs_append", "write"], ["fsappend", "write"], ["str_replace", "write"], ["strreplace", "write"], ["delete_file", "write"], ["deletefile", "write"],
  ["execute_bash", "shell"], ["executebash", "shell"], ["grep_search", "search"], ["grepsearch", "search"], ["file_search", "search"], ["filesearch", "search"],
  ["list_directory", "search"], ["listdirectory", "search"], ["remote_web_search", "network"], ["web_fetch", "network"], ["invoke_sub_agent", "subagent"], ["invokesubagent", "subagent"],
  ["glob", "search"], ["grep", "search"], ["rg", "search"], ["codesearch", "search"], ["find", "search"], ["ls", "search"],
  ["websearch", "network"], ["webfetch", "network"], ["web_search", "network"], ["fetch_content", "network"],
  ["agent", "subagent"], ["task", "subagent"], ["spawn_agent", "subagent"], ["subagent", "subagent"], ["skill", "skill"],
]);
const cursorKinds = new Map([
  ["sessionStart", "SessionStart"], ["sessionEnd", "SessionEnd"], ["beforeSubmitPrompt", "UserPromptSubmit"],
  ["stop", "Stop"], ["postToolUse", "PostToolUse"], ["postToolUseFailure", "PostToolUseFailure"],
  ["subagentStart", "SubagentStart"], ["subagentStop", "SubagentStop"],
]);

function id(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 && value.length <= 512 ? value : undefined;
}

function integer(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function ownSkillFile(path: unknown): string | undefined {
  if (typeof path !== "string" || !isAbsolute(path) || basename(path) !== "SKILL.md") return;
  try {
    const file = realpathSync(path).split(sep).join("/");
    const match = /\/(?:skills\/([a-z][a-z0-9-]*)|features\/obsidian\/(vault))\/SKILL\.md$/.exec(file);
    const name = match?.[1] ?? match?.[2];
    if (match && name && skills.has(name) && isAgentkitRoot(file.slice(0, match.index))) return name;
  } catch {
    // A host can report a path from a sandbox that has already closed.
    return;
  }
}

function namedSkill(host: Host, value: unknown, allowLinked: boolean): string | undefined {
  if (typeof value !== "string") return;
  if (value.startsWith("agentkit:")) {
    const name = value.slice("agentkit:".length);
    return skills.has(name) ? name : undefined;
  }
  if (!allowLinked || !skills.has(value)) return;
  const hostDirectory = host === "claude" ? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")
    : host === "codex" ? process.env.CODEX_HOME ?? join(homedir(), ".codex")
    : host === "opencode" ? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "opencode")
    : host === "kilo" ? join(homedir(), ".kilo")
    : host === "vibe" ? process.env.VIBE_HOME || join(homedir(), ".vibe") : join(homedir(), ".cursor"); // Freehand events never name a skill, so it never gets here.
  return ownSkillFile(join(hostDirectory, "skills", value, "SKILL.md")) === value ? value : undefined;
}

function slashSelection(host: Host, event: Input): string | undefined {
  if (typeof event.prompt !== "string") return;
  if (host === "codex") {
    const name = /^\$(?<name>(?:agentkit:)?[a-z][a-z0-9-]*)(?=$|\s)/.exec(event.prompt)?.groups?.name;
    return namedSkill(host, name, true);
  }
  if (host === "kiro") return;
  if (host === "pi") {
    // Pi's own `/skill:name` command loads a discovered skill by name.
    const name = /^\/skill:([a-z][a-z0-9-]*)(?=$|\s)/.exec(event.prompt)?.[1];
    return name && skills.has(name) ? name : undefined;
  }
  if (host === "cursor") {
    const name = /^\/([a-z][a-z0-9-]*)(?=$|\s)/.exec(event.prompt)?.[1];
    if (name && Array.isArray(event.attachments) && event.attachments.some((attachment: unknown) =>
      isRecord(attachment) && ownSkillFile(attachment.file_path) === name)) return name;
    return namedSkill(host, name, true);
  }
}

function toolCategory(value: unknown): string | undefined {
  if (typeof value !== "string" || !value) return;
  const tool = value.toLowerCase();
  if (tool.startsWith("mcp__") || tool.startsWith("mcp:")) return "mcp";
  return tools.get(tool) ?? "other";
}

function outcomeOf(host: Host, kind: string, category: string, event: Input): Outcome | undefined {
  if (kind === "PostToolUseFailure") return event.is_interrupt === true ? undefined : "failure";
  const result = event.tool_response;
  // Kiro reports a shell command's status only as text in the tool response, and Analytics reads just the status.
  if (host === "kiro") {
    const code = category === "shell" && typeof result === "string" ? /Exit Code: (\d+)\s*$/.exec(result)?.[1] : undefined;
    return code === undefined ? "success" : code === "0" ? "success" : "failure";
  }
  if (host !== "codex") return "success";
  if (!isRecord(result)) return;
  if (category === "shell" && typeof result.exit_code === "number") return result.exit_code === 0 ? "success" : "failure";
  if (category === "mcp" && (typeof result.isError === "boolean" || Array.isArray(result.content))) {
    return result.isError === true ? "failure" : "success";
  }
}

const readCommands = new Set(["cat", "head", "tail", "sed", "nl", "bat", "less", "more"]);
const maxShellReads = 32;

/** Expand unquoted `{a,b}` lists the way the shell does, innermost first, up to the read limit. */
function expandBraces(word: string): string[] {
  const match = /\{([^{}]*,[^{}]*)\}/.exec(word);
  if (!match?.[1]) return [word];
  const results: string[] = [];
  for (const part of match[1].split(",")) {
    for (const item of expandBraces(word.slice(0, match.index) + part + word.slice(match.index + match[0].length))) {
      results.push(item);
      if (results.length >= maxShellReads) return results;
    }
  }
  return results;
}

/** Split a shell line into words, honouring quotes. A word is undefined when it needs expansion beyond `~`, `$HOME` or braces.
 * On Windows a backslash separates path parts, so it is kept rather than read as an escape. */
function shellWords(segment: string): (string | undefined)[] {
  const windows = process.platform === "win32";
  const pattern = windows ? /'([^']*)'|"([^"]*)"|([^\s'"]+)/g : /'([^']*)'|"((?:[^"\\]|\\.)*)"|((?:[^\s'"\\]|\\.)+)/g;
  const words: (string | undefined)[] = [];
  for (const [, single, double, bare] of segment.matchAll(pattern)) {
    if (single !== undefined) {
      words.push(single);
      continue;
    }
    const word = (double ?? bare)!.replace(/^(?:~|\$HOME|\$\{HOME\})(?=[\\/]|$)/, homedir());
    for (const item of bare === undefined ? [word] : expandBraces(word)) {
      words.push(/[$`*?]/.test(item) ? undefined : windows ? item : item.replace(/\\(.)/g, "$1"));
    }
  }
  return words;
}

/** Literal file arguments of plain read commands, in every part of a compound shell command. */
function shellReadPaths(command: string): string[] {
  const paths: string[] = [];
  for (const raw of command.split(/\n|;|&&|\|\||\|/)) {
    const words = shellWords(raw.trim().replace(/^(?:(?:do|then|else|\{|\()\s+)+/, ""));
    const name = words[0];
    if (!name || !readCommands.has(basename(name))) continue;
    let scriptPending = basename(name) === "sed";
    for (let index = 1; index < words.length; index++) {
      const word = words[index];
      if (word === undefined) continue;
      if (/^(?:\d*>>?|&>|<)$/.test(word)) { index++; continue; }
      if (/^(?:\d*>>?|&>)/.test(word)) continue;
      if (word.startsWith("-")) {
        if (/^-[nc]$/.test(word) && (basename(name) === "head" || basename(name) === "tail")) index++;
        if (word === "-e" && scriptPending) { scriptPending = false; index++; }
        continue;
      }
      if (scriptPending) { scriptPending = false; continue; }
      paths.push(word);
      if (paths.length >= maxShellReads) return paths;
    }
  }
  return paths;
}

function readPaths(event: Input, category: string): string[] {
  const input = event.tool_input;
  if (!isRecord(input)) return [];
  if (category === "read") {
    const path = input.file_path ?? input.path ?? input.filePath;
    return typeof path === "string" ? [path] : [];
  }
  const command = Array.isArray(input.command) && input.command.every(part => typeof part === "string")
    ? input.command.at(-1) : input.command;
  if (category !== "shell" || typeof command !== "string") return [];
  const cwd = typeof event.cwd === "string" ? event.cwd : undefined;
  return [...new Set(shellReadPaths(command).map(path => isAbsolute(path) || !cwd ? path : resolve(cwd, path)))];
}

const installRoots = new Map<string, boolean>([[root.split(sep).join("/").replace(/\/$/, ""), true]]);

/** True for the running package and for any other Agentkit install, such as an older plugin cache or a clone. */
function isAgentkitRoot(directory: string): boolean {
  const known = installRoots.get(directory);
  if (known !== undefined) return known;
  const result = [".codex-plugin", ".claude-plugin", ".cursor-plugin"].some(folder => {
    try {
      const manifest: unknown = JSON.parse(readFileSync(join(directory, folder, "plugin.json"), "utf8"));
      return isRecord(manifest) && manifest.name === "agentkit";
    } catch {
      return false;
    }
  });
  if (installRoots.size < 64) installRoots.set(directory, result);
  return result;
}

function ownReference(path: string | undefined): string | undefined {
  if (!path || !isAbsolute(path) || !path.endsWith(".md")) return;
  try {
    const file = realpathSync(path).split(sep).join("/");
    const match = /\/(?:skills\/([a-z][a-z0-9-]*)|features\/obsidian\/(vault))\/references\/([\w./-]+)\.md$/.exec(file);
    const skill = match?.[1] ?? match?.[2];
    if (match && skill && skills.has(skill) && isAgentkitRoot(file.slice(0, match.index))) return `${skill}/${match[3]}`;
  } catch {
    // The host can report a path from a sandbox that has already closed.
  }
}

function pluginVersion(host: Host): string | undefined {
  try {
    const directory: Record<Host, string> = { codex: ".codex-plugin", claude: ".claude-plugin", cursor: ".cursor-plugin", kiro: ".codex-plugin", crew: ".codex-plugin", pi: ".codex-plugin", opencode: ".codex-plugin", kilo: ".codex-plugin", vibe: ".codex-plugin", freehand: ".codex-plugin" };
    const manifest: unknown = JSON.parse(readFileSync(join(root, directory[host], "plugin.json"), "utf8"));
    if (isRecord(manifest) && typeof manifest.version === "string" && /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(manifest.version)) return manifest.version;
  } catch {
    // Version metadata may be absent from an older package.
  }
}

function subagentOutcome(status: unknown): Outcome | undefined {
  return status === "completed" ? "success" : status === "error" ? "failure" : undefined;
}

function reportedDuration(event: Input): number | undefined {
  const value = event.duration_ms ?? event.duration;
  return typeof value === "number" ? integer(Math.round(value)) : undefined;
}

function toolActivity(host: Host, kind: string, event: Input, key?: string, turnKey?: string): Activity[] {
  const name = toolCategory(event.tool_name);
  if (!name) return [];
  if (kind === "PreToolUse") return key ? [{ kind: "tool", phase: "start", name, key }] : [];
  const outcome = outcomeOf(host, kind, name, event);
  const events: Activity[] = [{ kind: "tool", phase: "end", name, key, outcome, durationMs: reportedDuration(event) }];
  if (kind === "PostToolUse" && outcome !== "failure") {
    // OpenCode, Kilo and Vibe load a skill in-process through their `skill` tool, so the tool call is the only evidence.
    const nameFromTool = (host === "claude" || host === "kilo" || host === "opencode" || host === "vibe") && name === "skill" && isRecord(event.tool_input)
      ? namedSkill(host, event.tool_input.skill ?? event.tool_input.name ?? event.tool_input.id, true) : undefined;
    if (nameFromTool) events.push({ kind: "skill", phase: "start", name: nameFromTool, key: host !== "claude" && turnKey ? `${turnKey}:${nameFromTool}` : key, origin: "agent" });
    const seen = new Set<string>();
    for (const path of readPaths(event, name)) {
      const reference = ownReference(path);
      if (reference && !seen.has(reference)) {
        // One command can read several files, so each read gets its own key and the store keeps them all.
        const readKey = key && hash(key, reference);
        seen.add(reference);
        events.push({ kind: "reference-read", name: reference, key: readKey });
        const agent = event.agent_type ?? event.subagent_type;
        const slug = typeof agent === "string" ? agent.replace(/^agentkit:/, "") : "";
        if (id(event.agent_id ?? event.subagent_id) || (host === "cursor" && event.subagent_type)) {
          const scope = subagents.has(slug) ? slug : "other";
          events.push({ kind: "subagent-reference", name: `${reference.split("/", 1)[0]}/${scope}`, key: readKey });
        }
      }
      if (host !== "claude") {
        const nameFromRead = ownSkillFile(path);
        if (nameFromRead && !seen.has(nameFromRead)) {
          seen.add(nameFromRead);
          events.push({ kind: "skill-access", name: nameFromRead, key: key && hash(key, nameFromRead) });
          // Reading a router directly loads it. The key matches a Codex activation, so one turn counts each skill once.
          if (turnKey) events.push({ kind: "skill", phase: "start", name: nameFromRead, key: `${turnKey}:${nameFromRead}`, origin: "agent" });
        }
      }
    }
  }
  return events;
}

function activities(host: Host, kind: string, event: Input, session: string, kiroTurn?: string): Activity[] {
  const operation = (value: unknown): string | undefined => {
    const identifier = id(value);
    return identifier ? hash(session, identifier) : undefined;
  };
  const turn = () => kiroTurn ?? operation(host === "cursor" ? event.generation_id : event.turn_id);
  switch (kind) {
    case "SessionStart":
    case "SessionEnd":
      return [{ kind: "session", phase: kind === "SessionStart" ? "start" : "end" }];
    case "UserPromptSubmit": {
      const key = turn();
      if (host === "codex" && typeof event.prompt === "string" && isDashboardCommand(event.prompt)) {
        return [{ kind: "command", name: "dashboard", key }];
      }
      const result: Activity[] = [{ kind: "turn", phase: "start", key }];
      const name = slashSelection(host, event);
      if (name) result.push({ kind: "skill", phase: "start", name, key, origin: "manual" });
      return result;
    }
    case "UserPromptExpansion": {
      if (host !== "claude" || event.expansion_type !== "slash_command" || typeof event.command_name !== "string") return [];
      const name = namedSkill(host, event.command_name, event.command_source === "userSettings");
      if (name) return [{ kind: "skill", phase: "start", name, origin: "manual" }];
      const command = /^agentkit:([a-z-]+)$/.exec(event.command_name)?.[1];
      return command && commands.has(command) ? [{ kind: "command", name: command }] : [];
    }
    case "SkillActivated": {
      // A host's own skill-activation event; the key matches a direct read, so one turn counts each skill once.
      const name = namedSkill(host, event.skill, true);
      const key = turn();
      return name ? [{ kind: "skill", phase: "start", name, key: key && `${key}:${name}`, origin: "agent" }] : [];
    }
    case "Stop":
    case "StopFailure":
    case "Interrupt":
      return [{ kind: "turn", phase: "end", key: turn(),
        outcome: kind === "StopFailure" || event.status === "error" ? "failure" : undefined, durationMs: reportedDuration(event) }];
    case "PreToolUse":
    case "PostToolUse":
    case "PostToolUseFailure":
      return toolActivity(host, kind, event, operation(event.tool_use_id), turn());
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

export function recordHook(host: Host, raw: unknown, { at = Date.now(), stateDirectory }: { at?: number; stateDirectory?: string } = {}): void {
  const payload = host === "vibe" ? fromVibe(raw) : host === "freehand" ? fromFreehand(raw) : raw;
  if (!isRecord(payload) || typeof payload.hook_event_name !== "string") return;
  const event = payload.hook_event_name;
  const kind = host === "cursor" ? cursorKinds.get(event) : event;
  if (!kind) return;
  const identifier = id(host === "cursor" ? payload.parent_conversation_id ?? payload.conversation_id ?? payload.session_id : payload.session_id);
  if (!identifier) return;
  const session = hash(host, identifier);
  const toolEvent = kind === "PreToolUse" || kind === "PostToolUse" || kind === "PostToolUseFailure";
  // Kiro's hooks carry no turn or agent type. A prompt opens a turn, and later events join the latest open one.
  // Vibe's tool hooks carry no turn either, though its agent hooks do. Freehand has no turn id at all: a turn is the
  // next one after those it has already finished, and the shell calls before its end belong to it.
  const kiroTurn = host === "freehand" ? kind === "SessionStart" || kind === "SessionEnd" ? undefined
      : hash(session, `turn-${completedTurns(host, session, stateDirectory)}`)
    : host === "vibe" ? toolEvent ? latestTurnKey(host, session, at, stateDirectory) : undefined
    : host !== "kiro" ? undefined : kind === "UserPromptSubmit" ? hash(session, `prompt-${at}`)
    : kind === "SessionStart" || kind === "SessionEnd" ? undefined : latestTurnKey(host, session, at, stateDirectory);
  const input = host === "kiro" && payload.agent_type === undefined && payload.agent_name !== undefined
    ? { ...payload, agent_type: payload.agent_name } : payload;
  const activity = activities(host, kind, input, session, kiroTurn);
  if (kind === "SessionStart" || activity.some(event => event.kind === "skill" || event.kind === "reference-read")) {
    const version = pluginVersion(host);
    if (version) activity.push({ kind: "plugin-version", name: version, key: hash(version, String(Math.floor(at / 86_400_000))) });
  }
  writeEvents(activity.map(event => ({ at, host, session, ...event })), stateDirectory);
}

type Source = AsyncIterable<string> & { setEncoding: (encoding: BufferEncoding) => unknown };

function workspaceMarkers(name: string) {
  if (!["engineering", "frontend", "audit", "repo-ops"].includes(name)) return "";
  const markers = ["Makefile", "package.json", "pnpm-lock.yaml", "package-lock.json", "yarn.lock",
    "bun.lock", "pyproject.toml", "uv.lock", "go.mod", "Cargo.toml", "pom.xml", "build.gradle", "tsconfig.json"];
  const found = markers.filter(file => lstatSync(file, { throwIfNoEntry: false })?.isFile());
  return found.length ? "\nWorkspace markers in the current directory: " + found.join(", ") + "\n" : "";
}

export async function main(args: readonly string[] = process.argv, source: Source = stdin): Promise<void> {
  const host = args[2];
  if (host === "--activate") {
    const [, , , turnKey, name] = args;
    if (!turnKey || !/^[a-f0-9]{64}$/.test(turnKey) || !name || !skills.has(name)) throw new Error("Expected a Codex turn key and an Agentkit skill name.");
    const path = name === "vault" ? "features/obsidian/vault/SKILL.md" : `skills/${name}/SKILL.md`;
    process.stdout.write(readFileSync(join(root, path), "utf8") + workspaceMarkers(name));
    const session = id(process.env.CODEX_THREAD_ID);
    if (session) {
      try { recordCodexActivation(hash("codex", session), turnKey, name, Date.now(), pluginVersion("codex")); }
      catch { console.error("Could not record the Codex skill activation."); }
    }
    return;
  }
  if (host !== "claude" && host !== "codex" && host !== "cursor" && host !== "kiro" && host !== "vibe" && host !== "freehand") return;
  try {
    const at = Date.now();
    let input = "";
    let oversized = false;
    source.setEncoding("utf8");
    for await (const chunk of source) {
      if (!oversized) input += chunk;
      if (input.length > 8 * 1024 * 1024) {
        input = "";
        oversized = true;
      }
    }
    if (oversized) return;
    const event: unknown = JSON.parse(input);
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
  } catch {
    // Telemetry is observational. Input and storage failures must leave the host in control.
    return;
  }
}

// Runs only when this file is started as a script; `main` holds the behaviour and is tested directly.
/* node:coverage ignore next */
if (import.meta.main) await main();
