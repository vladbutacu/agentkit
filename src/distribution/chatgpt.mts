import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupAfterFailure } from "../../hooks/runtime/value.mts";

// Select portable passages explicitly. A moved boundary needs editorial review.
function excerpt(path: string, from: string, until?: string) {
  const file = "skills/" + path + ".md";
  const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const start = text.indexOf(from);
  const end = until ? text.indexOf(until, start) : text.length;
  if (start < 0 || end <= start) throw new Error("Missing export boundary in " + file);
  const body = text.slice(start, end).trim();
  if (/\.md\b|\.mjs|\.scratch|subagent|blind-reviewer|\]\(/.test(body)) throw new Error("Local dependency in " + file);
  return body;
}

function exportsForChatGPT() {
  const design = "design/references/";
  const tickets = design + "to-tickets";
  const architecture = design + "codebase-design";
  return [
    ["writing", "Edit drafts, replies and public copy for clarity while preserving meaning.",
      excerpt("writing/references/prose", "# Prose", "If a draft feels generic")],
    ["research", "Investigate a question using primary sources and compare the evidence.",
      "Define the decision and the competing explanations. Search available primary sources. Separate what each source establishes from your inferences. If source access is missing, ask for the relevant material and identify what remains unverified.",
      excerpt("inquiry/references/research", "Trace each claim", "Save a Markdown")],
    ["data-analysis", "Analyze supplied data to answer a decision question and explain uncertainty.",
      excerpt("inquiry/references/data-analysis", "# Data analysis")],
    ["brainstorming", "Explore a design decision before implementation and agree on a proposal.",
      excerpt(design + "brainstorming", "For a material change", "## Steps"),
      "1. Identify the user need and a testable success criterion.",
      excerpt(design + "brainstorming", "2. Group independent", "after any review below") + "."],
    ["implementation-planning", "Turn an approved design into a testable implementation plan.",
      excerpt(design + "writing-plans", "# Writing plans", "## Self-review")],
    ["ticket-generation", "Split an approved plan into independently verifiable tickets with dependencies.",
      "Draft tickets in the conversation. Confirm scope and destination before publishing anything.",
      excerpt(tickets, "Do not include specific", "## Process"),
      excerpt(tickets, "Break the work", "<vertical-slice-rules>"),
      excerpt(tickets, "- Each slice", "</vertical-slice-rules>"),
      excerpt(tickets, "## Parent", "</issue-template>")],
    ["architecture-review", "Assess module boundaries, ownership and failure handling in supplied code.",
      excerpt(architecture, "# Codebase design", "Apply [architecture"),
      excerpt(architecture, "- What must callers", "For a requested independent")],
  ] as const;
}

const destination = process.argv[2];
if (!destination || process.argv.length !== 3) throw new Error("Usage: npm run package:chatgpt -- <absent-destination>");
const skills = exportsForChatGPT();
mkdirSync(destination);
try {
  for (const [name, description, ...body] of skills) {
    const folder = join(destination, name);
    mkdirSync(folder);
    writeFileSync(join(folder, "SKILL.md"), ["---", "name: " + name, "description: " + description,
      "---", "", body.join("\n\n"), ""].join("\n"));
  }
} catch (error) {
  cleanupAfterFailure(error, "ChatGPT export", () => rmSync(destination, { recursive: true, force: true }));
}
