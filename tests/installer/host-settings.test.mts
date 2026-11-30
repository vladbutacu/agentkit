import assert from "node:assert/strict";
import { existsSync, lstatSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { test } from "node:test";
import { parse } from "smol-toml";
import { readJson } from "../../src/installer/files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { assertSuccess, installerFixture, put, putJson, skill, snapshot } from "./installer-fixture.mts";

const allTools = "claude,codex,crew,cursor,kilo,kiro-cli,kiro-ide,opencode";

test("OpenCode and Kiro Crew receive the current prose rule and retain their own instructions", (t) => {
  const kit = installerFixture(t);
  const source = join(kit.repo, "instructions", "global.md");
  const openCode = join(kit.config, "opencode", "AGENTS.md");
  const openCodeConfig = join(kit.config, "opencode", "opencode.json");
  const openCodeRule = join(kit.config, "opencode", "agentkit-prose.md");
  const crewRule = join(kit.home, ".kiro", "steering", "agentkit-prose.md");
  const crewPersonal = join(kit.home, ".kiro", "steering", "personal.md");
  const original = "My OpenCode instructions.\n";
  put(openCode, original);
  put(crewPersonal, "My Crew instructions.\n");
  putJson(openCodeConfig, { plugin: [], instructions: ["/my/rules.md"] });
  put(source, "# Shared instructions\n\nOther rules.\n\n## Prose\n\nRead the prose reference.\n");
  const flags = ["--tools", "opencode,crew", "--plugins", "none", "--delivery", "links"];

  assertSuccess(kit.invoke(...flags, "--instructions", "keep"));
  assert.equal(readFileSync(openCode, "utf8"), original);
  assert.match(readFileSync(crewRule, "utf8"), /Read the prose reference\./);
  assert.doesNotMatch(readFileSync(crewRule, "utf8"), /Other rules/);
  assert.deepEqual(readJson(openCodeConfig).instructions, ["/my/rules.md", openCodeRule]);
  assert.match(readFileSync(openCodeRule, "utf8"), /Read the prose reference\./);
  assert.doesNotMatch(readFileSync(openCodeRule, "utf8"), /Other rules/);
  put(source, "# Shared instructions\n\n## Prose\n\nApply the updated prose reference.\n");
  assertSuccess(kit.invoke(...flags));
  for (const path of [openCodeRule, crewRule]) {
    const contents = readFileSync(path, "utf8");
    assert.equal(contents.match(/Apply the updated prose reference\./g)?.length, 1);
    assert.doesNotMatch(contents, /Read the prose reference\./);
  }

  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(openCode, "utf8"), original);
  assert.equal(existsSync(openCodeRule), false);
  assert.deepEqual(readJson(openCodeConfig).instructions, ["/my/rules.md"]);
  assert.equal(existsSync(crewRule), false);
  assert.equal(readFileSync(crewPersonal, "utf8"), "My Crew instructions.\n");
});

test("Kiro Crew keeps an unmanaged steering file with the same name", (t) => {
  const kit = installerFixture(t);
  const crewRule = join(kit.home, ".kiro", "steering", "agentkit-prose.md");
  const original = "My Crew instructions.\n";
  put(crewRule, original);
  put(join(kit.repo, "instructions", "global.md"), "# Shared instructions\n\n## Prose\n\nRead the prose reference.\n");

  const installed = kit.invoke("--tools", "crew", "--plugins", "none", "--delivery", "links");
  assertSuccess(installed);
  assert.match(installed.stdout, /PENDING: Keeping unmanaged instructions at /);
  assert.equal(readFileSync(crewRule, "utf8"), original);
  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(crewRule, "utf8"), original);
});

test("either Kiro host installs global prose steering without Kiro Crew", (t) => {
  for (const tool of ["kiro-cli", "kiro-ide"]) {
    const kit = installerFixture(t);
    const rule = join(kit.home, ".kiro", "steering", "agentkit-prose.md");
    put(join(kit.repo, "instructions", "global.md"), "# Shared instructions\n\n## Prose\n\nRead the prose reference.\n");
    assertSuccess(kit.invoke("--tools", tool, "--plugins", "none", "--delivery", "links"));
    assert.match(readFileSync(rule, "utf8"), /Read the prose reference\./);
  }
});

test("a custom KIRO_HOME receives and updates its own prose steering and writing skill", (t) => {
  const kit = installerFixture(t);
  const profile = join(kit.root, "custom Kiro profile");
  kit.env.KIRO_HOME = profile;
  const rule = join(profile, "steering", "agentkit-prose.md");
  const personal = join(profile, "steering", "personal.md");
  const reference = join(profile, "skills", "writing", "references", "prose.md");
  const source = join(kit.repo, "instructions", "global.md");
  skill(join(kit.repo, "skills", "writing"), "writing");
  put(join(kit.repo, "skills", "writing", "references", "prose.md"), "Writing workflow.\n");
  put(personal, "My steering.\n");
  put(source, "## Prose\n\nRead the prose reference.\n");
  const flags = ["--tools", "kiro-cli", "--plugins", "none", "--delivery", "links"];

  assertSuccess(kit.invoke(...flags));
  assert.match(readFileSync(rule, "utf8"), /Read the prose reference\./);
  assert.equal(readFileSync(reference, "utf8"), "Writing workflow.\n");
  assert.equal(existsSync(join(kit.home, ".kiro", "steering", "agentkit-prose.md")), false);

  put(source, "## Prose\n\nApply the new prose reference.\n");
  assertSuccess(kit.invoke(...flags));
  assert.match(readFileSync(rule, "utf8"), /Apply the new prose reference\./);
  assert.doesNotMatch(readFileSync(rule, "utf8"), /Read the prose reference\./);

  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(existsSync(rule), false);
  assert.equal(existsSync(reference), false);
  assert.equal(readFileSync(personal, "utf8"), "My steering.\n");
});

test("OpenCode preserves the Claude fallback and cleans up the prose rule after its config is deleted", (t) => {
  const kit = installerFixture(t);
  const config = join(kit.config, "opencode", "opencode.json");
  const rule = join(kit.config, "opencode", "agentkit-prose.md");
  const claude = join(kit.claude, "CLAUDE.md");
  put(claude, "My Claude instructions.\n");
  putJson(config, { plugin: [] });
  put(join(kit.repo, "instructions", "global.md"), "# Shared instructions\n\n## Prose\n\nRead the prose reference.\n");
  assertSuccess(kit.invoke("--tools", "opencode", "--plugins", "none", "--delivery", "links"));
  assert.equal(existsSync(join(kit.config, "opencode", "AGENTS.md")), false);
  assert.deepEqual(readJson(config).instructions, [rule]);

  rmSync(config);
  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(claude, "utf8"), "My Claude instructions.\n");
  assert.equal(existsSync(rule), false);
  assert.equal(existsSync(config), false);
});

test("all hosts can be installed twice and uninstalled while retaining foreign configuration", (t) => {
  const kit = installerFixture(t);
  const foreignHook = { hooks: [{ type: "command", command: "echo mine" }] };
  const claudeSettings = join(kit.claude, "settings.json");
  const codexConfig = join(kit.codex, "config.toml");
  const codexHooks = join(kit.codex, "hooks.json");
  const crewConfig = join(kit.home, ".kiro", "crew", "config.json");
  const opencodeConfig = join(kit.config, "opencode", "opencode.json");
  const localNotes = join(kit.config, "agentkit", "AGENTS.local.md");
  const retiredNotes = join(kit.repo, "AGENTS.local.md");
  const updateMarker = join(kit.state, "update-check.json");
  const personalSkill = join(kit.home, ".agents", "skills", "personal");
  const hostSkills = [kit.codex, kit.claude, join(kit.home, ".cursor"), join(kit.home, ".kilo"),
    join(kit.config, "opencode"), join(kit.home, ".kiro")].map((host) => join(host, "skills", "example", "SKILL.md"));
  const vault = join(kit.repo, "features", "obsidian");
  skill(join(vault, "vault"), "vault");
  skill(personalSkill, "personal");
  put(retiredNotes, "Local notes\n");
  putJson(updateMarker, { offered: "v0" });
  put(codexConfig, 'approval_policy = "on-request"\n');
  putJson(codexHooks, { hooks: { SessionStart: [foreignHook] } });
  putJson(claudeSettings, { permissions: { deny: ["Bash(git push *)"] }, hooks: { SessionStart: [foreignHook] }, skillOverrides: { example: "off", mine: "off" } });
  putJson(crewConfig, { skills: { extra_paths: ["/outside/skills"] }, profile: "mine" });
  putJson(opencodeConfig, { plugins: ["package-for-me"], permissions: [{ effect: "deny" }] });

  const flags = ["--tools", allTools, "--plugins", "obsidian", "--dream", "none", "--delivery", "links"];
  const before = snapshot(kit.home);
  assertSuccess(kit.invoke(...flags, "--dry-run"));
  assert.deepEqual(snapshot(kit.home), before);
  assert.equal(existsSync(retiredNotes), true);

  assertSuccess(kit.invoke(...flags));
  for (const skillFile of hostSkills) assert.equal(existsSync(skillFile), true, skillFile);
  assert.equal(existsSync(join(kit.codex, "skills", "vault", "SKILL.md")), true);
  assert.equal(existsSync(retiredNotes), false);
  assert.equal(existsSync(updateMarker), true);
  assert.deepEqual(readJson(updateMarker), { offered: "v0" });
  assert.equal(readFileSync(localNotes, "utf8"), "Local notes\n");
  assert.equal(readFileSync(codexConfig, "utf8"), 'approval_policy = "on-request"\n');
  assert.deepEqual(readJson(claudeSettings).permissions, { deny: ["Bash(git push *)"] });
  assert.deepEqual(readJson(claudeSettings).skillOverrides, { mine: "off" });
  assert.deepEqual(readJson(crewConfig).skills, { extra_paths: ["/outside/skills", join(kit.repo, "skills"), vault] });
  assert.deepEqual(readJson(opencodeConfig).plugins, ["package-for-me", join(kit.repo, "hooks", "opencode")]);
  const codex = readJson(codexHooks);
  assert.ok(isRecord(codex.hooks) && Array.isArray(codex.hooks.SessionStart));
  assert.deepEqual(codex.hooks.SessionStart[0], foreignHook);
  const installed = snapshot(kit.home);
  assertSuccess(kit.invoke(...flags));
  assert.deepEqual(snapshot(kit.home), installed);
  assertSuccess(kit.invoke("--uninstall", "--dry-run"));
  assert.deepEqual(snapshot(kit.home), installed);

  const grouped = codex.hooks.SessionStart.flatMap((group: unknown) => isRecord(group) && Array.isArray(group.hooks) ? group.hooks : []);
  assert.ok(grouped.length > foreignHook.hooks.length);
  putJson(codexHooks, { hooks: { SessionStart: [{ hooks: grouped }] } });
  assertSuccess(kit.invoke("--uninstall"));
  for (const skillFile of hostSkills) assert.equal(existsSync(skillFile), false, skillFile);
  assert.equal(existsSync(join(personalSkill, "SKILL.md")), true);
  assert.equal(readFileSync(localNotes, "utf8"), "Local notes\n");
  assert.deepEqual(readJson(codexHooks), { hooks: { SessionStart: [foreignHook] } });
  assert.deepEqual(readJson(claudeSettings).hooks, { SessionStart: [foreignHook] });
  assert.deepEqual(readJson(crewConfig), { skills: { extra_paths: ["/outside/skills"] }, profile: "mine" });
  assert.deepEqual(readJson(opencodeConfig), { plugins: ["package-for-me"], permissions: [{ effect: "deny" }] });
});

test("OpenCode configuration with a competing companion requires an explicit edit", (t) => {
  const kit = installerFixture(t);
  const root = join(kit.config, "opencode");
  const config = join(root, "opencode.json");
  const companion = join(root, "opencode.jsonc");
  put(config, '{"plugin":["one"]}\n');
  put(companion, '{"plugin":["two"]}\n');
  const result = kit.invoke("--tools", "opencode", "--plugins", "none", "--delivery", "links");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /OpenCode JSONC needs a reviewed structural edit/);
  assert.equal(readFileSync(config, "utf8"), '{"plugin":["one"]}\n');
  assert.equal(readFileSync(companion, "utf8"), '{"plugin":["two"]}\n');
});

test("OpenCode updates external XDG configuration and backs up changed bytes", (t) => {
  const kit = installerFixture(t);
  const external = join(kit.root, "external config");
  kit.env.XDG_CONFIG_HOME = external;
  kit.env.PATH = "";
  const root = join(external, "opencode");
  const config = join(root, "opencode.json");
  const prose = join(root, "agentkit-prose.md");
  const source = join(kit.repo, "instructions", "global.md");
  put(source, "## Prose\n\nUse the first rule.\n");
  putJson(config, { plugins: [] });
  const flags = ["--tools", "opencode", "--plugins", "none", "--delivery", "links"];

  assertSuccess(kit.invoke(...flags));
  const originalProse = readFileSync(prose, "utf8");
  putJson(config, { plugins: [join(kit.data, "plugins", "stale")], instructions: [prose] });
  const originalConfig = readFileSync(config, "utf8");
  put(source, "## Prose\n\nUse the updated rule.\n");
  assertSuccess(kit.invoke(...flags));

  assert.deepEqual(readJson(config), { plugins: [join(kit.repo, "hooks", "opencode")], instructions: [prose] });
  assert.match(readFileSync(prose, "utf8"), /Use the updated rule/);
  const backups = join(kit.state, "backups");
  const contents = readdirSync(backups, { recursive: true, encoding: "utf8" })
    .filter((path) => lstatSync(join(backups, path)).isFile())
    .map((path) => readFileSync(join(backups, path), "utf8"));
  assert.ok(contents.includes(originalConfig));
  assert.ok(contents.includes(originalProse));
});

test("the installer renders read-only reviewers for each host and retracts only its own agents", (t) => {
  const kit = installerFixture(t);
  const agents = join(kit.repo, "agents");
  const retired = join(agents, "scout.md");
  const hostPaths = {
    claude: join(kit.claude, "agents", "blind-reviewer.md"),
    codex: join(kit.codex, "agents", "blind-reviewer.toml"),
    cursor: join(kit.home, ".cursor", "agents", "blind-reviewer.md"),
    kiro: join(kit.home, ".kiro", "agents", "blind-reviewer.md"),
    opencode: join(kit.config, "opencode", "agents", "blind-reviewer.md"),
    kilo: join(kit.config, "kilo", "agents", "blind-reviewer.md"),
  };
  const scout = (path: string) => join(dirname(path), `scout${extname(path)}`);
  const files = Object.values(hostPaths);
  put(join(agents, "blind-reviewer.md"), '---\nname: blind-reviewer\ndescription: Reviews artifacts "blind"\ntools: Read, Glob, Grep\nreadonly: true\n---\nJudge the artifact.\n');
  put(retired, "---\nname: scout\ndescription: Finds evidence\ntools: Read, Glob, Grep\nreadonly: true\n---\nReport the evidence.\n");
  putJson(join(kit.config, "opencode", "opencode.json"), { plugin: [] });
  const flags = ["--tools", allTools, "--plugins", "none", "--delivery", "links"];
  assertSuccess(kit.invoke(...flags));
  for (const path of files) {
    const text = readFileSync(path, "utf8");
    assert.match(text, /Judge the artifact/);
    assert.doesNotMatch(text, /^model\s*[:=]/m);
    assert.match(readFileSync(scout(path), "utf8"), /Report the evidence/);
  }
  const codex = parse(readFileSync(hostPaths.codex, "utf8"));
  assert.equal(codex.name, "blind-reviewer");
  assert.equal(codex.description, 'Reviews artifacts "blind"');
  assert.ok(isRecord(codex.features));
  assert.equal(codex.features.shell_tool, false);
  assert.match(readFileSync(hostPaths.claude, "utf8"), /tools: Read, Glob, Grep/);
  assert.match(readFileSync(hostPaths.cursor, "utf8"), /readonly: true/);
  assert.match(readFileSync(hostPaths.kiro, "utf8"), /tools: \["read","glob","grep"\]/);
  for (const path of [hostPaths.opencode, hostPaths.kilo]) assert.match(readFileSync(path, "utf8"), /mode: subagent\npermission:\n  edit: deny\n  bash: deny/);

  rmSync(retired);
  put(hostPaths.opencode, "my own reviewer\n");
  assertSuccess(kit.invoke(...flags));
  assert.ok(files.every((path) => !existsSync(scout(path))));
  assert.equal(readFileSync(hostPaths.opencode, "utf8"), "my own reviewer\n");
  assertSuccess(kit.invoke("--uninstall"));
  assert.ok(files.filter((path) => path !== hostPaths.opencode).every((path) => !existsSync(path)));
  assert.equal(readFileSync(hostPaths.opencode, "utf8"), "my own reviewer\n");
});
