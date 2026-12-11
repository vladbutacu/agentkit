import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isLink, readText, type InstallerFiles } from "./files.mts";
import { type Delivery } from "./delivery.mts";
import { type InstallPaths, type Tool } from "./paths.mts";
import type { CodexSubagentPreferencesInput } from "./subagent-preferences.mts";

type Agent = { name: string; description: string; tools: string[]; readonly: boolean; body: string };
const marker = "agentkit: generated from agents/";
const readTools = new Set(["Read", "Glob", "Grep"]);
const piToolNames: Record<string, string[]> = {
  Read: ["read"], Glob: ["find", "ls"], Grep: ["grep"], Edit: ["edit"], Write: ["write"], Bash: ["bash"],
  WebSearch: ["web_search"], WebFetch: ["fetch_content"],
};

export function parseAgent(path: string): Agent {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readText(path));
  if (!match?.[1] || match[2] === undefined) throw new Error(`Invalid agent frontmatter: ${path}`);
  const field = (name: string) => match[1]?.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1]?.trim();
  const name = field("name");
  const description = field("description");
  if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || !description) throw new Error(`Invalid agent name or description: ${path}`);
  const tools = (field("tools") ?? "").split(",").map((tool) => tool.trim()).filter(Boolean);
  return { name, description, tools, readonly: field("readonly") === "true", body: `${match[2].trim()}\n` };
}

export function renderAgent(tool: Tool, agent: Agent, codexPreferences: CodexSubagentPreferencesInput = {}): string {
  const { name, description, tools, body } = agent;
  const readOnly = agent.readonly || (tools.length > 0 && tools.every((name) => readTools.has(name)));
  const note = `${marker}${name}.md; install replaces this file`;
  if (tool === "vibe") {
    return [
      `# ${note}`, `agent_type = "subagent"`, `description = ${JSON.stringify(description)}`,
      `instructions = ${JSON.stringify(body)}`,
      ...(readOnly ? [`enabled_tools = ["read_file", "grep", "skill"]`] : []), "",
    ].join("\n");
  }
  const described = [`name: ${name}`, `description: ${JSON.stringify(description)}`];
  if (tool === "pi") {
    // pi-subagents treats `tools` as a strict allowlist; the web tools come from pi-web-access, which only
    // background children load, so the web researcher defaults to a background run.
    const piTools = [...new Set(tools.flatMap((name) => piToolNames[name] ?? [name.toLowerCase()]))];
    const head = [
      ...described, ...(piTools.length ? [`tools: ${piTools.join(", ")}`] : []),
      "systemPromptMode: replace", "inheritProjectContext: true", "inheritSkills: false",
      `acceptanceRole: ${readOnly ? "read-only" : "writer"}`,
      ...(tools.some((name) => name === "WebSearch" || name === "WebFetch") ? ["async: true"] : []),
    ];
    return `---\n${head.join("\n")}\n---\n\n<!-- ${note} -->\n\n${body}`;
  }
  if (tool === "codex") {
    return [
      `# ${note}`, `name = ${JSON.stringify(name)}`, `description = ${JSON.stringify(description)}`,
      ...(codexPreferences.model ? [`model = ${JSON.stringify(codexPreferences.model)}`] : []),
      ...(codexPreferences.reasoningEffort ? [`model_reasoning_effort = ${JSON.stringify(codexPreferences.reasoningEffort)}`] : []),
      `developer_instructions = ${JSON.stringify(body)}`,
      ...(name === "web-researcher" ? ["", "[features]", "shell_tool = false", "apps = false", "plugins = false", "memories = false"]
        : readOnly && name !== "scout" ? ["", "[features]", "shell_tool = false"] : []), "",
    ].join("\n");
  }
  const head = tool === "claude" ? [...described, ...(tools.length ? [`tools: ${tools.join(", ")}`] : [])]
    : tool === "cursor" ? [...described, ...(readOnly ? ["readonly: true"] : [])]
    : tool === "kiro-cli" || tool === "kiro-ide"
      ? [...described, ...(tools.length ? [`tools: ${JSON.stringify([...new Set(tools.map((name) => name === "WebSearch" || name === "WebFetch" ? "web" : name.toLowerCase()))])}`] : [])]
      : (tool === "opencode" || tool === "kilo") && ["scout", "web-researcher"].includes(name) ? [
        `description: ${JSON.stringify(description)}`, "mode: subagent", "permission:",
        '  "*": deny', ...tools.map((name) => `  ${name.toLowerCase()}: allow`),
      ]
      : [`description: ${JSON.stringify(description)}`, "mode: subagent", ...(readOnly ? ["permission:", "  edit: deny", "  bash: deny"] : [])];
  return `---\n${head.join("\n")}\n---\n\n<!-- ${note} -->\n\n${body}`;
}

export function kiroAgentRoot(paths: InstallPaths): string {
  return process.env.KIRO_AGENT_CONFIG_DIR ?? paths.tools["kiro-cli"];
}

export function kiroAgentFile(paths: InstallPaths): string {
  const folder = process.env.KIRO_AGENT_CONFIG_DIR ?? join(paths.tools["kiro-cli"], "agents");
  return join(folder, "agentkit.json");
}

type AgentDirectory = { path: string; root: string };

function directories(paths: InstallPaths): Partial<Record<Tool, AgentDirectory>> {
  const kiro = dirname(kiroAgentFile(paths));
  const opencode = join(paths.config, "opencode");
  const kilo = join(paths.config, "kilo");
  return {
    claude: { path: join(paths.tools.claude, "agents"), root: paths.tools.claude },
    codex: { path: join(paths.tools.codex, "agents"), root: paths.tools.codex },
    cursor: { path: join(paths.tools.cursor, "agents"), root: paths.tools.cursor },
    "kiro-cli": { path: kiro, root: kiroAgentRoot(paths) }, "kiro-ide": { path: kiro, root: kiroAgentRoot(paths) },
    opencode: { path: join(opencode, "agents"), root: opencode },
    kilo: { path: join(kilo, "agents"), root: kilo },
    vibe: { path: join(paths.tools.vibe, "agents"), root: paths.tools.vibe },
    pi: { path: join(paths.tools.pi, "agents"), root: paths.tools.pi },
  };
}

function owned(path: string): boolean {
  return !isLink(path) && (statSync(path, { throwIfNoEntry: false })?.isFile() ?? false) && readText(path).includes(marker);
}

function ownedVibeAgent(path: string): boolean {
  if (isLink(path) || !statSync(path, { throwIfNoEntry: false })?.isFile()) return false;
  return readText(path).startsWith(`# ${marker}${basename(path, ".toml")}.md; install replaces this file\n`);
}

export function removeToolAgents(writer: InstallerFiles, paths: InstallPaths, tool: Tool): void {
  const destination = directories(paths)[tool];
  if (!destination || tool === "kiro-cli" || tool === "kiro-ide" || !existsSync(destination.path)) return;
  writer.validateNativePath(destination.path, destination.root);
  const suffix = tool === "codex" || tool === "vibe" ? ".toml" : ".md";
  for (const file of readdirSync(destination.path).filter((name) => name.endsWith(suffix)).sort()) {
    const path = join(destination.path, file);
    writer.validateNativeParent(path, destination.root);
    if (tool === "vibe" ? ownedVibeAgent(path) : owned(path)) writer.removeFile(path, destination.root);
  }
}

export function syncAgents(
  writer: InstallerFiles, paths: InstallPaths, selected: ReadonlySet<Tool>,
  modes: Partial<Record<Tool, Delivery>>, uninstall = false, codexPreferences: CodexSubagentPreferencesInput = {},
): void {
  const places = directories(paths);
  const root = join(paths.repo, "agents");
  const agents = uninstall || !existsSync(root) ? [] : readdirSync(root).sort()
    .filter((name) => name.endsWith(".md")).map((name) => parseAgent(join(root, name)));
  const wanted = new Map<string, { text: string; root: string }>();
  const scans = new Map<string, { suffix: string; root: string }>();
  for (const tool of (uninstall ? Object.keys(places) as Tool[] : [...selected].sort())) {
    const destination = places[tool];
    if (!destination) continue;
    const { path: folder } = destination;
    const suffix = tool === "codex" || tool === "vibe" ? ".toml" : ".md";
    scans.set(folder, { suffix, root: destination.root });
    if ((tool === "claude" || tool === "cursor" || tool === "pi") && modes[tool] === "plugin") continue;
    for (const agent of agents) {
      if (tool === "vibe" && ["scout", "web-researcher"].includes(agent.name)) continue;
      wanted.set(join(folder, agent.name + suffix), {
        text: renderAgent(tool, agent, tool === "codex" ? codexPreferences : {}), root: destination.root,
      });
    }
  }
  for (const [folder, { suffix, root }] of scans) {
    if (folder === root) writer.validateNativeParent(join(folder, ".agentkit-root-boundary"), root);
    else writer.validateNativePath(folder, root);
    if (!existsSync(folder)) continue;
    for (const file of readdirSync(folder).filter((name) => name.endsWith(suffix)).sort()) {
      const path = join(folder, file);
      writer.validateNativeParent(path, root);
      const isOwned = root === paths.tools.vibe ? ownedVibeAgent(path) : owned(path);
      if (!wanted.has(path) && isOwned) writer.removeFile(path, root);
    }
  }
  for (const [path, { text, root }] of wanted) {
    writer.validateNativeParent(path, root);
    if ((existsSync(path) || isLink(path)) && !owned(path)) {
      console.log(`PENDING: ${path} is an agent you wrote; agentkit leaves it alone`);
    } else {
      writer.writeText(path, text, root);
    }
  }
}
