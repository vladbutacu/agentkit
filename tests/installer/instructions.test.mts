import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { test } from "node:test";
import { block, renderInstructions, stripInstructions } from "../../src/installer/instructions.mts";

const entry = new URL("../../dist/hooks/runtime/install.mjs", import.meta.url);
const pinnedNode = new URL("../../.node-version", import.meta.url);

function fixture(t: { after(callback: () => void): void }, externalNativeRoots = false) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit instruction tests "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "home");
  const repo = join(home, "fake repo");
  const codex = join(externalNativeRoots ? root : home, ".codex");
  const claude = join(externalNativeRoots ? root : home, ".claude");
  const state = join(home, "state");
  const agents = join(home, "custom kiro agents");
  const current = join(repo, "instructions", "global.md");
  const former = join(repo, "AGENTS.md");
  const installer = join(repo, "hooks", "runtime", "install.mjs");
  const put = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, "utf8");
  };
  for (const directory of [codex, claude, dirname(installer)]) mkdirSync(directory, { recursive: true });
  copyFileSync(entry, installer);
  copyFileSync(new URL("../../dist/hooks/runtime/process.mjs", import.meta.url), join(repo, "hooks", "runtime", "process.mjs"));
  copyFileSync(pinnedNode, join(repo, ".node-version"));
  put(join(repo, "hooks", "runtime", "plugins", "manifest.json"), "{}");
  put(join(repo, "skills", "example", "SKILL.md"), "---\nname: example\ndescription: An example\n---\n");
  put(current, "Personal instructions\n");
  put(former, "Rules for working on agentkit itself\n");
  const env = {
    ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: codex, CLAUDE_CONFIG_DIR: claude,
    XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data"), XDG_STATE_HOME: state,
    FREEHAND_HOME: join(home, ".freehand"), PI_CODING_AGENT_DIR: join(home, ".pi", "agent"), VIBE_HOME: join(home, ".vibe"), KIRO_AGENT_CONFIG_DIR: agents,
  };
  const invoke = (args: string[]) => spawnSync(process.execPath, [installer, ...args], { env, encoding: "utf8" });
  const install = (tools: string, ...extra: string[]) => invoke(["--tools", tools, "--plugins", "none", "--delivery", "links", ...extra]);
  const uninstall = () => invoke(["--uninstall"]);
  return { home, root, codex, claude, state, agents, current, former, install, uninstall, put };
}

function portable(path: string): string {
  return path.replaceAll("\\", "/");
}

function worked(result: ReturnType<ReturnType<typeof fixture>["install"]>): void {
  assert.equal(result.status, 0, result.error?.message || result.stderr + result.stdout);
}

test("instructions can replace an owned block and leave the surrounding user text intact", () => {
  const source = "/agentkit/instructions/global.md";
  const former = block(source, "Old rules");
  const before = `Personal preface\n\n${former}\nPersonal appendix\n`;
  assert.equal(renderInstructions(before, source, "New rules", "keep"),
    `Personal preface\n\n${block(source, "New rules")}\nPersonal appendix\n`);
  assert.equal(stripInstructions(before), "Personal preface\n\nPersonal appendix\n");
  assert.equal(renderInstructions("Foreign\n", source, "New rules", "keep"), undefined);
  assert.equal(renderInstructions("Foreign\n", source, "New rules", "append"), `Foreign\n\n${block(source, "New rules")}`);
});

test("the installer points Claude at the global rules and refreshes Codex's copy", (t) => {
  const { codex, claude, current, install, put } = fixture(t);
  worked(install("codex,claude"));
  const pointer = "@" + portable(current).replaceAll(" ", "\\ ");
  assert.equal(readFileSync(join(claude, "CLAUDE.md"), "utf8"), block(current, pointer));
  assert.equal(readFileSync(join(codex, "AGENTS.md"), "utf8"), block(current, "Personal instructions"));
  put(current, "Revised instructions\n");
  worked(install("codex,claude"));
  assert.equal(readFileSync(join(codex, "AGENTS.md"), "utf8"), block(current, "Revised instructions"));
});

test("configured Claude and Codex roots outside home receive backed up updates", (t) => {
  const { home, codex, claude, current, install, uninstall, put, state } = fixture(t, true);
  assert.equal(codex.startsWith(home), false);
  assert.equal(claude.startsWith(home), false);
  worked(install("codex,claude", "--instructions", "append"));
  put(join(claude, "settings.json"), JSON.stringify({ skillOverrides: { personal: "off" } }));
  put(current, "Revised instructions\n");
  worked(install("codex,claude", "--instructions", "append"));
  const backups = join(state, "agentkit", "backups");
  const files = readdirSync(backups, { recursive: true, encoding: "utf8" });
  assert.ok(files.some((file) => file.endsWith("AGENTS.md") && readFileSync(join(backups, file), "utf8").includes("Personal instructions")));
  assert.ok(files.some((file) => file.endsWith("settings.json") && readFileSync(join(backups, file), "utf8").includes("personal")));
  worked(uninstall());
  assert.equal(existsSync(join(codex, "AGENTS.md")), false);
  assert.equal(existsSync(join(claude, "CLAUDE.md")), false);
});

test("Claude settings and Codex hooks symlinks are rejected without changing their targets", (t) => {
  const claudeKit = fixture(t, true);
  const claudeTarget = join(claudeKit.root, "personal-claude-settings.json");
  claudeKit.put(claudeTarget, JSON.stringify({ permissions: { allow: ["Keep"] } }));
  symlinkSync(claudeTarget, join(claudeKit.claude, "settings.json"));
  const claudeInstall = claudeKit.install("claude");
  assert.notEqual(claudeInstall.status, 0);
  assert.match(claudeInstall.stderr, /symlinked native configuration/);
  assert.equal(readFileSync(claudeTarget, "utf8"), JSON.stringify({ permissions: { allow: ["Keep"] } }));
  const claudeUninstall = claudeKit.uninstall();
  assert.notEqual(claudeUninstall.status, 0);
  assert.equal(readFileSync(claudeTarget, "utf8"), JSON.stringify({ permissions: { allow: ["Keep"] } }));

  const codexKit = fixture(t, true);
  const codexTarget = join(codexKit.root, "personal-codex-hooks.json");
  codexKit.put(codexTarget, JSON.stringify({ hooks: { SessionStart: ["keep"] } }));
  symlinkSync(codexTarget, join(codexKit.codex, "hooks.json"));
  const codexInstall = codexKit.install("codex");
  assert.notEqual(codexInstall.status, 0);
  assert.match(codexInstall.stderr, /symlinked native configuration/);
  assert.equal(readFileSync(codexTarget, "utf8"), JSON.stringify({ hooks: { SessionStart: ["keep"] } }));
});

test("the Kiro agent loads global instructions and uninstalls from its custom directory", (t) => {
  const { agents, current, former, install, uninstall, put } = fixture(t);
  const agent = join(agents, "agentkit.json");
  const mine = join(agents, "mine.json");
  put(agent, JSON.stringify({ name: "agentkit", resources: [`file://${portable(former)}`, "file://mine.md"], tools: ["*"] }));
  put(mine, "{}");
  worked(install("kiro-cli"));
  assert.deepEqual(JSON.parse(readFileSync(agent, "utf8")).resources, [`file://${portable(current)}`, "file://mine.md"]);
  worked(uninstall());
  assert.equal(existsSync(agent), false);
  assert.equal(readFileSync(mine, "utf8"), "{}");
});

test("foreign instructions require a decision before changing host configuration", (t) => {
  const { home, state, codex, install, put } = fixture(t);
  const mine = join(codex, "AGENTS.md");
  put(mine, "My Codex rules\n");
  const snapshot = () => readdirSync(home, { recursive: true, encoding: "utf8" }).sort().flatMap((path) => {
    const fullPath = join(home, path);
    if (fullPath === state || fullPath.startsWith(state + sep)) return [];
    const stat = lstatSync(fullPath);
    const value = stat.isSymbolicLink() ? readlinkSync(fullPath) : stat.isFile() ? readFileSync(fullPath) : null;
    return [[path, value]];
  });
  const before = snapshot();
  const result = install("codex");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /--instructions/);
  assert.deepEqual(snapshot(), before);
  assert.equal(readFileSync(mine, "utf8"), "My Codex rules\n");
});

test("install can keep, append or replace foreign instructions with a backup", (t) => {
  const { codex, current, install, uninstall, put, state } = fixture(t);
  const path = join(codex, "AGENTS.md");
  const personal = "My Codex rules\n";
  const owned = block(current, "Personal instructions");
  put(path, personal);
  worked(install("codex", "--instructions", "keep"));
  assert.equal(readFileSync(path, "utf8"), personal);
  worked(install("codex", "--instructions", "append"));
  assert.equal(readFileSync(path, "utf8"), `${personal}\n${owned}`);
  worked(uninstall());
  assert.equal(readFileSync(path, "utf8"), personal);
  worked(install("codex", "--instructions", "replace"));
  assert.equal(readFileSync(path, "utf8"), owned);
  const backupRoot = join(state, "agentkit", "backups");
  const backups = readdirSync(backupRoot, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("AGENTS.md"));
  assert.ok(backups.some((backup) => readFileSync(join(backupRoot, backup), "utf8") === personal));
  worked(uninstall());
  assert.equal(existsSync(path), false);
});

test("the installer replaces its legacy instruction symlinks with owned blocks", (t) => {
  const { codex, current, former, install } = fixture(t);
  const path = join(codex, "AGENTS.md");
  try {
    symlinkSync(former, path, "file");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
    t.skip("file symlinks require privileges on this machine");
    return;
  }
  worked(install("codex"));
  assert.equal(lstatSync(path).isSymbolicLink(), false);
  assert.equal(readFileSync(path, "utf8"), block(current, "Personal instructions"));
});
