import { autoinvoke, checkOpenAI, frontmatter } from "./skill-metadata.mts";
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { manifestFields } from "../../src/installer/choices.mts";
import { readJson, readText, type JsonObject } from "../../src/installer/files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const pluginManifests = [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json"];
const allowedSkillKeys = new Set(["name", "description", "metadata", "license", "allowed-tools", "disable-model-invocation"]);
const allowedAgentKeys = new Set(["name", "description", "tools", "readonly"]);
const readOnly = new Set(["Read", "Glob", "Grep"]);
test("automatic invocation preserves explicit false and rejects ambiguous metadata", () => {
  const sample = (value: string) => autoinvoke(`---\nmetadata:\n  opencode/autoinvoke: ${value}\n---`);
  assert.equal(sample('"true"'), true);
  assert.equal(sample("'false'"), false);
  assert.equal(autoinvoke("---\nname: demo\n---"), undefined);
  for (const invalid of ["true", "1", "'maybe'", ""]) assert.throws(() => sample(invalid), /portable/);
});

function skillRoots(): string[] {
  return [join(root, "skills"), join(root, "features", "obsidian")].flatMap((folder) =>
    readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const skill = join(folder, entry.name);
      return entry.isDirectory() && existsSync(join(skill, "SKILL.md")) ? [skill] : [];
    }));
}

function object(value: unknown, name: string): JsonObject {
  assert.ok(isRecord(value), `${name} must be an object`);
  return value;
}

function marketplace(path: string): { data: JsonObject; plugins: JsonObject[] } {
  const data = readJson(join(root, path));
  assert.ok(data.name, `${path} must have a name`);
  assert.ok(Array.isArray(data.plugins) && data.plugins.length > 0, `${path} must list its plugins`);
  return { data, plugins: data.plugins.map((value: unknown) => object(value, path)) };
}

test("reads folded and literal frontmatter scalars", () => {
  const fields = frontmatter("---\nname: demo\ndescription: >-\n  Use when work repeats.\n  Skip single reads.\nnotes: |\n  One\n  Two\n---\n", "demo");
  assert.equal(fields.get("name"), "demo");
  assert.equal(fields.get("description"), "Use when work repeats. Skip single reads.");
  assert.equal(fields.get("notes"), "One\nTwo");
});

test("native plugin manifest versions and skill paths match the release", () => {
  const version = readJson(join(root, ".release-please-manifest.json"))["."];
  assert.ok(typeof version === "string" && version);
  for (const name of pluginManifests) {
    const plugin = readJson(join(root, name));
    assert.equal(plugin.name, "agentkit", name);
    assert.equal(plugin.version, version, name);
    assert.ok(typeof plugin.skills === "string" && statSync(join(root, plugin.skills)).isDirectory(), name);
  }
});

test("Claude and Codex marketplaces describe their plugin sources", () => {
  const claude = marketplace(".claude-plugin/marketplace.json");
  assert.ok(object(claude.data.owner, "Claude marketplace owner").name);
  for (const plugin of claude.plugins) {
    for (const field of ["name", "source", "description"]) assert.ok(plugin[field], `Claude marketplace entry misses ${field}`);
  }
  const codex = marketplace(".agents/plugins/marketplace.json");
  assert.ok(object(codex.data.interface, "Codex marketplace interface").displayName);
  for (const { name, source } of codex.plugins) {
    assert.ok(name, "Codex marketplace entry misses name");
    assert.ok(isRecord(source) ? source.source || source.url : source, `${name} misses a plugin source`);
  }
});

test("the Codex plugin supplies its own name and description for the desktop catalog", () => {
  const plugin = readJson(join(root, ".codex-plugin/plugin.json"));
  const presentation = object(plugin.interface, "Codex plugin interface");
  assert.equal(presentation.displayName, "Agentkit");
  assert.equal(presentation.websiteURL, "https://github.com/VladButacu/agentkit");
  assert.ok(typeof presentation.shortDescription === "string" && presentation.shortDescription.trim());
});

test("the Codex Setup action invokes the packaged Repo Ops setup workflow", () => {
  const plugin = readJson(join(root, ".codex-plugin/plugin.json"));
  const extensions = object(plugin.extensions, "Codex plugin extensions");
  const openai = object(extensions["com.openai"], "OpenAI plugin extension");
  assert.equal(openai.onboardingSkill, "./skills/repo-ops/SKILL.md");
  assert.ok(readText(join(root, "skills/repo-ops/SKILL.md")).includes("`references/install-agentkit.md`"));
  assert.ok(statSync(join(root, "skills/repo-ops/references/install-agentkit.md")).isFile());
});

test("skill frontmatter uses supported keys and stays within host limits", () => {
  const skills = skillRoots();
  assert.ok(skills.length >= 5);
  for (const skill of skills) {
    const name = basename(skill);
    const text = readText(join(skill, "SKILL.md"));
    const fields = frontmatter(text, name);
    assert.equal(fields.get("name"), name);
    assert.match(name, /^[a-z][a-z0-9-]*$/);
    for (const key of fields.keys()) assert.ok(allowedSkillKeys.has(key), `${name}: unexpected ${key}`);
    assert.ok(fields.get("description"), `${name}: description is required`);
    assert.ok((text.match(/\n/g)?.length ?? 0) <= 500, name);
  }
});

test("audit skill preserves Ponytail's natural language triggers", () => {
  const audit = readText(join(root, "skills/audit/SKILL.md"));
  const description = frontmatter(audit, "audit").get("description") ?? "";
  for (const trigger of ["audit this codebase", "review the whole repo", "find bloat", "what can I delete"]) {
    assert.ok(description.includes(trigger), trigger);
  }
});

test("each skill router lists exactly its Markdown references and no nested skills", () => {
  for (const skill of skillRoots()) {
    const name = basename(skill);
    const text = readText(join(skill, "SKILL.md"));
    const refs = join(skill, "references");
    assert.ok((frontmatter(text, name).get("description")?.length ?? Infinity) <= 300, name);
    assert.match(text, /^## Routing Table/m, name);
    const files = readdirSync(refs, { recursive: true, withFileTypes: true });
    assert.ok(files.every((file) => file.name !== "SKILL.md"), `${name}: references contain a nested SKILL.md`);
    const leaves = readdirSync(refs).filter((file) => file.endsWith(".md")).map((file) => `references/${file}`);
    const routed = [...text.matchAll(/`(references\/[^`]+\.md)`/g)].map((match) => match[1]);
    assert.deepEqual(new Set(routed), new Set(leaves), name);
  }
});

test("skills use the same automatic invocation policy across hosts", () => {
  for (const skill of skillRoots()) {
    const name = basename(skill);
    const text = readText(join(skill, "SKILL.md"));
    const policy = join(skill, "agents", "openai.yaml");
    const manual = frontmatter(text, name).get("disable-model-invocation") === "true";
    checkOpenAI(existsSync(policy) ? readText(policy) : undefined, name, manual);
    assert.equal(autoinvoke(text), manual ? undefined : true, name);
  }
});

test("agent frontmatter uses host-neutral keys and read-only reviewers", () => {
  const folder = join(root, "agents");
  const files = readdirSync(folder).filter((file) => file.endsWith(".md"));
  assert.ok(files.length);
  for (const file of files) {
    const name = basename(file, ".md");
    const fields = frontmatter(readText(join(folder, file)), name);
    assert.equal(fields.get("name"), name);
    assert.match(name, /^[a-z][a-z0-9-]*$/);
    const tools = fields.get("tools");
    assert.ok(tools && fields.get("description"), `${name}: tools and description are required`);
    for (const key of fields.keys()) assert.ok(allowedAgentKeys.has(key), `${name}: unexpected ${key}`);
    const onlyReads = tools.split(",").every((tool) => readOnly.has(tool.trim()));
    assert.equal(fields.get("readonly") === "true", onlyReads || name === "web-researcher", name);
    if (name.endsWith("-reviewer")) assert.ok(onlyReads, name);
  }
});

test("the plugin schema and the installer accept the same plugin fields", () => {
  const schema = readJson(join(root, "hooks", "runtime", "plugins", "manifest.schema.json"));
  const plugin = object(object(schema.$defs, "$defs").plugin, "$defs.plugin");
  assert.deepEqual(new Set(Object.keys(object(plugin.properties, "$defs.plugin.properties"))), manifestFields);
});

test("Codex metadata cannot reverse the shared invocation policy", () => {
  checkOpenAI(undefined, "audit", false);
  assert.throws(() => checkOpenAI(undefined, "repo-ops", true));
  assert.throws(() => checkOpenAI("policy:\n  allow_implicit_invocation: true", "repo-ops", true));
  assert.throws(() => checkOpenAI("policy:\n  allow_implicit_invocation: false", "audit", false));
  assert.throws(() => checkOpenAI("interface:\n  display_name: false", "audit", false));
});
