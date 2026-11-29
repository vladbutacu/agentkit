import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { isLink, readText, type InstallerFiles } from "./files.mjs";
import { type Delivery } from "./delivery.mjs";
import { type InstallPaths, type Tool } from "./paths.mjs";
import type { CodexSubagentPreferences } from "./subagent-preferences.mjs";

type Agent = { name: string; description: string; tools: string[]; body: string };
const marker = "agentkit: generated from agents/";
const readTools = new Set(["Read", "Glob", "Grep"]);

export function parseAgent(path: string): Agent {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(readText(path));
  if (!match?.[1] || match[2] === undefined) throw new Error(`Invalid agent frontmatter: ${path}`);
  const field = (name: string) => match[1]?.match(new RegExp(`^${name}: (.+)$`, "m"))?.[1]?.trim();
  const name = field("name");
  const description = field("description");
  if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || !description) throw new Error(`Invalid agent name or description: ${path}`);
  const tools = (field("tools") ?? "").split(",").map((tool) => tool.trim()).filter(Boolean);
  return { name, description, tools, body: `${match[2].trim()}\n` };
}

export function renderAgent(tool: Tool, agent: Agent, codexPreferences: CodexSubagentPreferences = {}): string {
  const { name, description, tools, body } = agent;
  const readOnly = tools.length > 0 && tools.every((name) => readTools.has(name));
  const note = `${marker}${name}.md; install replaces this file`;
  const described = [`name: ${name}`, `description: ${JSON.stringify(description)}`];
  if (tool === "codex") {
    return [
      `# ${note}`, `name = ${JSON.stringify(name)}`, `description = ${JSON.stringify(description)}`,
      ...(codexPreferences.model ? [`model = ${JSON.stringify(codexPreferences.model)}`] : []),
      ...(codexPreferences.reasoningEffort ? [`model_reasoning_effort = ${JSON.stringify(codexPreferences.reasoningEffort)}`] : []),
      `developer_instructions = ${JSON.stringify(body)}`,
      ...(readOnly ? ["", "[features]", "shell_tool = false"] : []), "",
    ].join("\n");
  }
  const head = tool === "claude" ? [...described, ...(tools.length ? [`tools: ${tools.join(", ")}`] : [])]
    : tool === "cursor" ? [...described, ...(readOnly ? ["readonly: true"] : [])]
    : tool === "kiro-cli" || tool === "kiro-ide"
      ? [...described, ...(tools.length ? [`tools: ${JSON.stringify(tools.map((name) => name.toLowerCase()))}`] : [])]
      : [`description: ${JSON.stringify(description)}`, "mode: subagent", ...(readOnly ? ["permission:", "  edit: deny", "  bash: deny"] : [])];
  return `---\n${head.join("\n")}\n---\n\n<!-- ${note} -->\n\n${body}`;
}

export function kiroAgentFile(paths: InstallPaths): string {
  return join(process.env.KIRO_AGENT_CONFIG_DIR ?? join(paths.tools["kiro-cli"], "agents"), "agentkit.json");
}

function directories(paths: InstallPaths): Partial<Record<Tool, string>> {
  return {
    claude: join(paths.claude, "agents"), codex: join(paths.codex, "agents"),
    cursor: join(paths.tools.cursor, "agents"), "kiro-cli": dirname(kiroAgentFile(paths)),
    "kiro-ide": dirname(kiroAgentFile(paths)), opencode: join(paths.config, "opencode", "agents"),
    kilo: join(paths.config, "kilo", "agents"),
  };
}

function owned(path: string): boolean {
  return !isLink(path) && (statSync(path, { throwIfNoEntry: false })?.isFile() ?? false) && readText(path).includes(marker);
}

export function syncAgents(
  writer: InstallerFiles, paths: InstallPaths, selected: ReadonlySet<Tool>,
  modes: Partial<Record<Tool, Delivery>>, uninstall = false, codexPreferences: CodexSubagentPreferences = {},
): void {
  const places = directories(paths);
  const root = join(paths.repo, "agents");
  const agents = uninstall || !existsSync(root) ? [] : readdirSync(root).sort()
    .filter((name) => name.endsWith(".md")).map((name) => parseAgent(join(root, name)));
  const wanted = new Map<string, string>();
  const scans = new Map<string, string>();
  for (const tool of (uninstall ? Object.keys(places) as Tool[] : [...selected].sort())) {
    const folder = places[tool];
    if (!folder) continue;
    const suffix = tool === "codex" ? ".toml" : ".md";
    scans.set(folder, suffix);
    if ((tool === "claude" || tool === "cursor") && modes[tool] === "plugin") continue;
    for (const agent of agents) wanted.set(join(folder, agent.name + suffix), renderAgent(tool, agent,
      tool === "codex" ? codexPreferences : {}));
  }
  for (const [folder, suffix] of scans) {
    if (!existsSync(folder)) continue;
    for (const file of readdirSync(folder).filter((name) => name.endsWith(suffix)).sort()) {
      const path = join(folder, file);
      if (!wanted.has(path) && owned(path)) writer.removeFile(path);
    }
  }
  for (const [path, text] of wanted) {
    if ((existsSync(path) || isLink(path)) && !owned(path)) {
      console.log(`PENDING: ${path} is an agent you wrote; agentkit leaves it alone`);
    } else writer.writeText(path, text);
  }
}
