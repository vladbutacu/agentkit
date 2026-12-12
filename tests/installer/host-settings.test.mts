import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { test } from "node:test";
import { parse } from "smol-toml";
import { readJson } from "../../src/installer/files.mts";
import { isRecord } from "../../hooks/runtime/value.mts";
import { assertSuccess, installerFixture, put, putJson, skill, snapshot } from "./installer-fixture.mts";

const allTools = "claude,codex,crew,cursor,freehand,kilo,kiro-cli,kiro-ide,opencode,pi,vibe";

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
    join(kit.config, "opencode"), join(kit.home, ".kiro"), join(kit.home, ".vibe"), join(kit.home, ".freehand"), join(kit.home, ".pi", "agent")]
    .map((host) => join(host, "skills", "example", "SKILL.md"));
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
  assert.equal(existsSync(join(kit.claude, "skills", "vault", "SKILL.md")), true);
  assert.equal(existsSync(join(kit.codex, "skills", "vault", "SKILL.md")), false);
  assert.equal(existsSync(join(kit.home, ".freehand", "skills", "vault", "SKILL.md")), false);
  assert.equal(existsSync(retiredNotes), false);
  assert.equal(existsSync(updateMarker), true);
  assert.deepEqual(readJson(updateMarker), { offered: "v0" });
  assert.equal(readFileSync(localNotes, "utf8"), "Local notes\n");
  assert.equal(readFileSync(codexConfig, "utf8"), 'approval_policy = "on-request"\n');
  assert.deepEqual(readJson(claudeSettings).permissions, { deny: ["Bash(git push *)"] });
  assert.deepEqual(readJson(claudeSettings).skillOverrides, { mine: "off" });
  assert.deepEqual(readJson(crewConfig).skills, { extra_paths: ["/outside/skills", join(kit.repo, "skills")] });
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
    vibe: join(kit.home, ".vibe", "agents", "blind-reviewer.toml"),
  };
  const scout = (path: string) => join(dirname(path), `scout${extname(path)}`);
  const researcher = (path: string) => join(dirname(path), `web-researcher${extname(path)}`);
  const files = Object.values(hostPaths);
  const vibeScout = scout(hostPaths.vibe);
  put(vibeScout, "# agentkit: generated from agents/scout.md; install replaces this file\n");
  put(researcher(hostPaths.vibe), "# agentkit: generated from agents/web-researcher.md; install replaces this file\n");
  put(join(agents, "blind-reviewer.md"), '---\nname: blind-reviewer\ndescription: Reviews artifacts "blind"\ntools: Read, Glob, Grep\nreadonly: true\n---\nJudge the artifact.\n');
  put(retired, "---\nname: scout\ndescription: Finds evidence\ntools: Read, Glob, Grep\nreadonly: true\n---\nReport the evidence.\n");
  put(join(agents, "web-researcher.md"), readFileSync(new URL("../../agents/web-researcher.md", import.meta.url), "utf8"));
  putJson(join(kit.config, "opencode", "opencode.json"), { plugin: [] });
  const flags = ["--tools", allTools, "--plugins", "none", "--delivery", "links"];
  assertSuccess(kit.invoke(...flags));
  for (const path of files) {
    const text = readFileSync(path, "utf8");
    assert.match(text, /Judge the artifact/);
    assert.doesNotMatch(text, /^model\s*[:=]/m);
    if (path === hostPaths.vibe) {
      assert.equal(existsSync(vibeScout), false);
      assert.equal(existsSync(researcher(path)), false);
    } else {
      assert.match(readFileSync(scout(path), "utf8"), /Report the evidence/);
      assert.equal(existsSync(researcher(path)), true);
    }
  }
  const codex = parse(readFileSync(hostPaths.codex, "utf8"));
  assert.equal(codex.name, "blind-reviewer");
  assert.equal(codex.description, 'Reviews artifacts "blind"');
  assert.ok(isRecord(codex.features));
  assert.equal(codex.features.shell_tool, false);
  assert.match(readFileSync(hostPaths.claude, "utf8"), /tools: Read, Glob, Grep/);
  assert.match(readFileSync(hostPaths.cursor, "utf8"), /readonly: true/);
  assert.match(readFileSync(hostPaths.kiro, "utf8"), /tools: \["read","glob","grep"\]/);
  for (const path of [hostPaths.opencode, hostPaths.kilo]) {
    assert.match(readFileSync(path, "utf8"), /mode: subagent\npermission:\n  edit: deny\n  bash: deny/);
    assert.doesNotMatch(readFileSync(path, "utf8"), /permissions:\n|"\*": deny/);
  }
  assert.match(readFileSync(scout(hostPaths.opencode), "utf8"), /permission:\n  "\*": deny\n  read: allow\n  glob: allow\n  grep: allow/);
  assert.match(readFileSync(scout(hostPaths.kilo), "utf8"), /"\*": deny\n  read: allow\n  glob: allow\n  grep: allow/);
  assert.match(readFileSync(researcher(hostPaths.opencode), "utf8"), /permission:\n  "\*": deny\n  websearch: allow\n  webfetch: allow/);
  assert.match(readFileSync(researcher(hostPaths.kilo), "utf8"), /"\*": deny\n  websearch: allow\n  webfetch: allow/);
  const codexResearcher = parse(readFileSync(researcher(hostPaths.codex), "utf8"));
  assert.ok(isRecord(codexResearcher.features));
  assert.equal(codexResearcher.features.shell_tool, false);
  assert.equal(codexResearcher.features.apps, false);
  assert.equal(codexResearcher.features.plugins, false);
  assert.equal(codexResearcher.features.memories, false);
  const vibe = parse(readFileSync(hostPaths.vibe, "utf8"));
  assert.equal(vibe.agent_type, "subagent");
  assert.equal(vibe.description, 'Reviews artifacts "blind"');
  assert.equal(vibe.instructions, "Judge the artifact.\n");
  assert.deepEqual(vibe.enabled_tools, ["read_file", "grep", "skill"]);
  assert.equal(vibe.active_model, undefined);

  put(vibeScout, "# Personal scout\nThe marker agentkit: generated from agents/scout.md appears here as an example.\n");
  put(researcher(hostPaths.vibe), "# Personal web researcher\n");
  rmSync(retired);
  put(hostPaths.opencode, "my own reviewer\n");
  assertSuccess(kit.invoke(...flags));
  assert.ok(files.filter((path) => path !== hostPaths.vibe).every((path) => !existsSync(scout(path))));
  assert.ok(files.filter((path) => path !== hostPaths.vibe).every((path) => existsSync(researcher(path))));
  assert.equal(readFileSync(vibeScout, "utf8"), "# Personal scout\nThe marker agentkit: generated from agents/scout.md appears here as an example.\n");
  assert.equal(readFileSync(hostPaths.opencode, "utf8"), "my own reviewer\n");
  assertSuccess(kit.invoke("--uninstall"));
  assert.ok(files.filter((path) => path !== hostPaths.opencode).every((path) => !existsSync(path)));
  assert.ok(files.filter((path) => path !== hostPaths.opencode && path !== hostPaths.vibe)
    .every((path) => !existsSync(researcher(path))));
  assert.equal(readFileSync(vibeScout, "utf8"), "# Personal scout\nThe marker agentkit: generated from agents/scout.md appears here as an example.\n");
  assert.equal(readFileSync(researcher(hostPaths.vibe), "utf8"), "# Personal web researcher\n");
  assert.equal(readFileSync(hostPaths.opencode, "utf8"), "my own reviewer\n");
});

test("Vibe receives the copied global rules and keeps personal AGENTS.md content", (t) => {
  const kit = installerFixture(t);
  const source = join(kit.repo, "instructions", "global.md");
  const agents = join(kit.home, ".vibe", "AGENTS.md");
  put(agents, "My Vibe instructions.\n");
  put(source, "# Shared instructions\n\nWear the vest.\n");
  const flags = ["--tools", "vibe", "--plugins", "none", "--delivery", "links"];

  assertSuccess(kit.invoke(...flags, "--instructions", "append"));
  const first = readFileSync(agents, "utf8");
  assert.match(first, /My Vibe instructions\./);
  assert.match(first, /Wear the vest\./);
  assert.match(first, /agentkit:begin/);
  assert.equal(first.match(/Wear the vest\./g)?.length, 1);

  put(source, "# Shared instructions\n\nBring the map.\n");
  assertSuccess(kit.invoke(...flags));
  const second = readFileSync(agents, "utf8");
  assert.match(second, /My Vibe instructions\./);
  assert.match(second, /Bring the map\./);
  assert.doesNotMatch(second, /Wear the vest\./);

  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(agents, "utf8"), "My Vibe instructions.\n");
  assert.equal(existsSync(join(kit.home, ".vibe", "skills", "example", "SKILL.md")), false);
  assert.equal(existsSync(join(kit.home, ".vibe", "agents", "blind-reviewer.toml")), false);
});

test("installer fixtures preserve a caller's Vibe profile during install and uninstall", (t) => {
  const outer = installerFixture(t);
  const external = join(outer.home, "personal profile");
  put(join(external, "AGENTS.md"), "My own rules\n");
  const original = snapshot(external);
  const prior = process.env.VIBE_HOME;
  process.env.VIBE_HOME = external;
  try {
    const kit = installerFixture(t);
    assertSuccess(kit.invoke("--tools", "vibe", "--plugins", "none", "--delivery", "links", "--instructions", "append"));
    assert.deepEqual(snapshot(external), original);
    assert.ok(existsSync(join(kit.home, ".vibe", "skills", "example")));
    assertSuccess(kit.invoke("--uninstall"));
    assert.deepEqual(snapshot(external), original);
  } finally {
    if (prior === undefined) delete process.env.VIBE_HOME;
    else process.env.VIBE_HOME = prior;
  }
});

test("Vibe resolves its profile relative to the invocation directory or user home", (t) => {
  const kit = installerFixture(t);
  const local = join(kit.home, ".vibe");
  const absolute = join(kit.home, "absolute profile");
  const personal = join(kit.repo, "AGENTS.md");
  put(personal, "Project rules\n");
  for (const [value, expected] of [
    [undefined, local], ["", local], ["~", kit.home], ["~/custom profile", join(kit.home, "custom profile")],
    ["relative profile", join(kit.repo, "relative profile")], [absolute, absolute],
  ] as const) {
    const env = { ...kit.env };
    if (value === undefined) delete env.VIBE_HOME;
    else env.VIBE_HOME = value;
    const run = (...args: string[]) => spawnSync(process.execPath, [join(kit.repo, "hooks", "runtime", "install.mjs"), ...args],
      { cwd: kit.repo, env, encoding: "utf8" });
    assertSuccess(run("--tools", "vibe", "--plugins", "none", "--instructions", "append", "--delivery", "links"));
    assert.match(readFileSync(join(expected, "AGENTS.md"), "utf8"), /Shared instructions/);
    assert.equal(readFileSync(personal, "utf8"), "Project rules\n");
    assertSuccess(run("--uninstall"));
    assert.equal(existsSync(join(expected, "skills", "example")), false);
  }
});

test("Freehand refreshes linked skills and global rules without changing personal files", (t) => {
  const kit = installerFixture(t);
  const profile = join(kit.root, "custom Freehand");
  kit.env.FREEHAND_HOME = profile;
  const rules = join(profile, "AGENTS.md");
  const example = join(profile, "skills", "example");
  put(rules, "Personal rules\n");
  put(join(profile, "settings.json"), "{}\n");
  skill(join(profile, "skills", "personal"), "personal");
  const before = snapshot(profile);
  const flags = ["--tools", "freehand", "--plugins", "none", "--instructions", "append"];
  assertSuccess(kit.invoke(...flags, "--dry-run"));
  assert.deepEqual(snapshot(profile), before);
  assertSuccess(kit.invoke(...flags));
  assert.ok(lstatSync(example).isSymbolicLink());
  assert.match(readFileSync(rules, "utf8"), /Shared instructions/);
  assert.deepEqual(readdirSync(profile).sort(), ["AGENTS.md", "config.json", "settings.json", "skills"]);
  assert.equal(existsSync(join(kit.home, ".freehand")), false);
  put(join(kit.repo, "instructions", "global.md"), "Updated rules\n");
  assertSuccess(kit.invoke(...flags));
  const updated = readFileSync(rules, "utf8");
  assert.match(updated, /Personal rules/);
  assert.match(updated, /Updated rules/);
  assert.doesNotMatch(updated, /Shared instructions/);
  assert.equal(updated.match(/agentkit:begin/g)?.length, 1);
  assertSuccess(kit.invoke("--uninstall"));
  assert.deepEqual(snapshot(profile), before);
});

test("Freehand leaves a conflicting personal skill in the default profile intact", (t) => {
  const kit = installerFixture(t);
  delete kit.env.FREEHAND_HOME;
  const example = join(kit.home, ".freehand", "skills", "example", "SKILL.md");
  put(example, "My skill\n");
  const result = kit.invoke("--tools", "freehand", "--plugins", "none");
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Refusing to replace existing content/);
  assert.equal(readFileSync(example, "utf8"), "My skill\n");
});

test("a subset install preserves an existing legacy Vault owner outside the selected tools", (t) => {
  const kit = installerFixture(t);
  skill(join(kit.repo, "features", "obsidian", "vault"), "vault");
  const flags = ["--plugins", "obsidian", "--dream", "none", "--delivery", "links"];
  assertSuccess(kit.invoke("--tools", "claude", ...flags));
  const profiles = join(kit.state, "vault-profiles.json");
  rmSync(profiles);
  assertSuccess(kit.invoke("--tools", "codex", ...flags));
  assert.equal(existsSync(join(kit.claude, "skills", "vault", "SKILL.md")), true);
  assert.equal(existsSync(join(kit.codex, "skills", "vault", "SKILL.md")), false);
  assert.deepEqual(readJson(profiles).tools, { codex: false, claude: true });
});

test("Pi receives linked skills, global rules and subagents without changing personal files", (t) => {
  const kit = installerFixture(t);
  const profile = join(kit.root, "custom Pi");
  kit.env.PI_CODING_AGENT_DIR = profile;
  put(join(kit.repo, "agents", "scout.md"), "---\nname: scout\ndescription: Reads for the caller\ntools: Read, Glob, Grep\nreadonly: true\n---\n\nScout body.\n");
  put(join(kit.repo, "agents", "implementer.md"), "---\nname: implementer\ndescription: Implements a ticket\ntools: Read, Edit, Bash\n---\n\nImplementer body.\n");
  const rules = join(profile, "AGENTS.md");
  const personalAgent = join(profile, "agents", "implementer.md");
  put(rules, "Personal rules\n");
  put(join(profile, "settings.json"), "{}\n");
  put(personalAgent, "---\nname: implementer\ndescription: Mine\n---\n\nMy implementer.\n");
  skill(join(profile, "skills", "personal"), "personal");
  const before = snapshot(profile);
  const flags = ["--tools", "pi", "--plugins", "none", "--instructions", "append"];
  assertSuccess(kit.invoke(...flags, "--dry-run"));
  assert.deepEqual(snapshot(profile), before);
  const installed = kit.invoke(...flags);
  assertSuccess(installed);
  assert.match(installed.stdout, /PENDING: .*implementer\.md is an agent you wrote/);
  assert.ok(lstatSync(join(profile, "skills", "example")).isSymbolicLink());
  assert.match(readFileSync(rules, "utf8"), /Personal rules[\s\S]*Shared instructions/);
  const scout = readFileSync(join(profile, "agents", "scout.md"), "utf8");
  assert.match(scout, /^---\nname: scout\ndescription: "Reads for the caller"\ntools: read, find, ls, grep\n/);
  assert.match(scout, /acceptanceRole: read-only\n---\n\n<!-- agentkit: generated from agents\/scout\.md/);
  assert.equal(readFileSync(personalAgent, "utf8"), "---\nname: implementer\ndescription: Mine\n---\n\nMy implementer.\n");
  assert.equal(existsSync(join(kit.home, ".pi")), false);
  assert.match(readFileSync(join(profile, "extensions", "agentkit.mjs"), "utf8"),
    /^\/\/ agentkit: generated Pi extension[^\n]*\nexport \{ default \} from "file:[^"]*\/hooks\/pi\/extension\.mjs";\n$/);
  assertSuccess(kit.invoke(...flags));
  assert.equal(readFileSync(rules, "utf8").match(/agentkit:begin/g)?.length, 1);
  assertSuccess(kit.invoke("--uninstall"));
  assert.deepEqual(snapshot(profile), before);
});

test("Pi loads Agentkit as a native package and falls back to links without the CLI", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const profile = join(kit.root, "native Pi");
  kit.env.PI_CODING_AGENT_DIR = profile;
  putJson(join(kit.repo, "package.json"), { name: "agentkit", pi: { skills: ["./skills"] } });
  put(join(kit.repo, "agents", "scout.md"), "---\nname: scout\ndescription: Reads for the caller\ntools: Read\nreadonly: true\n---\n\nScout body.\n");
  const settings = join(profile, "settings.json");
  putJson(settings, { packages: ["npm:pi-subagents@0.90.0"] });
  const bin = join(kit.root, "pi-bin");
  const calls = join(kit.root, "pi-calls.log");
  put(join(bin, "pi"), `#!${process.execPath}
const fs = require("node:fs");
const [action, source] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, action + " " + source + "\\n");
const file = require("node:path").join(process.env.PI_CODING_AGENT_DIR, "settings.json");
const data = JSON.parse(fs.readFileSync(file, "utf8"));
data.packages = action === "install" ? [...data.packages, source] : data.packages.filter((entry) => entry !== source);
fs.writeFileSync(file, JSON.stringify(data));
`);
  chmodSync(join(bin, "pi"), 0o755);
  const path = kit.env.PATH ?? "";
  kit.env.PATH = `${bin}:${path}`;
  const flags = ["--tools", "pi", "--plugins", "none", "--delivery", "native", "--instructions", "append"];
  const root = realpathSync(kit.repo);
  const first = kit.invoke(...flags);
  assertSuccess(first);
  assertSuccess(kit.invoke(...flags));
  assert.equal(readFileSync(calls, "utf8"), `install ${root}\n`);
  assert.deepEqual(readJson(settings).packages, ["npm:pi-subagents@0.90.0", root]);
  assert.deepEqual(readJson(join(kit.state, "delivery.json")).resolved, { pi: "plugin" });
  assert.equal(existsSync(join(profile, "skills", "example")), false);
  assert.equal(existsSync(join(profile, "agents", "scout.md")), false);
  assert.equal(existsSync(join(profile, "extensions", "agentkit.mjs")), false);
  assert.match(readFileSync(join(profile, "AGENTS.md"), "utf8"), /Shared instructions/);
  assertSuccess(kit.invoke("--uninstall"));
  assert.equal(readFileSync(calls, "utf8"), `install ${root}\nremove ${root}\n`);
  assert.deepEqual(readJson(settings).packages, ["npm:pi-subagents@0.90.0"]);

  kit.env.PATH = path.split(":").filter((entry) => !existsSync(join(entry, "pi"))).join(":");
  const fallback = kit.invoke(...flags);
  assertSuccess(fallback);
  assert.match(fallback.stdout, /put the pi CLI on PATH/);
  assert.deepEqual(readJson(join(kit.state, "delivery.json")).resolved, { pi: "links" });
  assert.ok(lstatSync(join(profile, "skills", "example")).isSymbolicLink());
  assert.ok(existsSync(join(profile, "agents", "scout.md")));
});
