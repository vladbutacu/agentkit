import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { agentkitMarketplaceOwnership, checkout, enabledNativePlugins, installDesloppify, reconcileNativePlugin } from "../../src/installer/dependencies.mts";
import { InstallerFiles, readJson } from "../../src/installer/files.mts";
import type { InstallPaths } from "../../src/installer/paths.mts";

const posix = process.platform === "win32" ? { skip: "needs shell-script command line tools" } : {};
const legacy = "https://github.com/VladButacu/agentkit.git";

// A fake `claude` and `codex` that log every call and can fail or change files on request, driven by a JSON plan.
const fakeCli = `
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const [tool, ...args] = process.argv.slice(2);
const plan = JSON.parse(readFileSync(process.env.AGENTKIT_FAKE_PLAN, "utf8"));
const line = [tool, ...args].join(" ");
appendFileSync(plan.log, line + "\\n");
if ((plan.fail ?? []).some((text) => line.includes(text))) { console.error("simulated failure"); process.exit(1); }
for (const effect of plan.effects ?? []) {
  if (!line.includes(effect.when)) continue;
  if (effect.remove) rmSync(effect.file, { force: true });
  else { mkdirSync(dirname(effect.file), { recursive: true }); writeFileSync(effect.file, effect.text); }
}
`;

type Plan = { fail?: string[]; effects?: { when: string; file: string; text?: string; remove?: boolean }[] };

function environment(t: TestContext, options: { cli?: boolean; dryRun?: boolean } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "agentkit updates dependencies ")));
  const saved = { PATH: process.env.PATH, PLAN: process.env.AGENTKIT_FAKE_PLAN, GIT: process.env.GIT_CONFIG_GLOBAL, NOSYS: process.env.GIT_CONFIG_NOSYSTEM };
  t.after(() => {
    const restore = (name: string, value: string | undefined) => { if (value === undefined) delete process.env[name]; else process.env[name] = value; };
    restore("PATH", saved.PATH);
    restore("AGENTKIT_FAKE_PLAN", saved.PLAN);
    restore("GIT_CONFIG_GLOBAL", saved.GIT);
    restore("GIT_CONFIG_NOSYSTEM", saved.NOSYS);
    rmSync(root, { recursive: true, force: true });
  });
  const home = join(root, "home");
  const config = join(home, "config");
  const state = join(home, "state", "agentkit");
  const data = join(home, "data", "agentkit");
  const repo = join(home, "agentkit");
  const tools = { claude: join(home, ".claude"), codex: join(home, ".codex"), crew: join(home, ".kiro", "crew"), cursor: join(home, ".cursor"),
    kilo: join(home, ".kilo"), "kiro-ide": join(home, ".kiro"), "kiro-cli": join(home, ".kiro"), opencode: join(config, "opencode"),
    freehand: join(home, "freehand"), vibe: join(home, "vibe"), pi: join(home, "pi") };
  mkdirSync(repo, { recursive: true });
  mkdirSync(state, { recursive: true });
  for (const tool of [tools.claude, tools.codex]) mkdirSync(tool, { recursive: true });
  const paths: InstallPaths = { repo, home, config, state, data, tools };
  const writer = new InstallerFiles(home, repo, state, data, options.dryRun === true);
  const log = join(root, "cli.log");
  const planFile = join(root, "plan.json");
  const bin = join(root, "bin");
  mkdirSync(bin);
  const plan = (value: Plan) => writeFileSync(planFile, JSON.stringify({ log, ...value }));
  plan({});
  process.env.AGENTKIT_FAKE_PLAN = planFile;
  process.env.GIT_CONFIG_GLOBAL = join(root, "gitconfig");
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  if (options.cli !== false && process.platform !== "win32") {
    writeFileSync(join(root, "fake-cli.mjs"), fakeCli);
    for (const name of ["claude", "codex"]) {
      writeFileSync(join(bin, name), `#!/bin/sh\nexec "${process.execPath}" "${join(root, "fake-cli.mjs")}" ${name} "$@"\n`);
      chmodSync(join(bin, name), 0o755);
    }
  }
  process.env.PATH = [bin, ...(options.cli === false ? [] : []), saved.PATH ?? ""].join(delimiter);
  const calls = () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
  return { root, home, paths, writer, plan, calls, repo, state, data, tools, bin, log };
}

const claudeSettings = (kit: ReturnType<typeof environment>) => join(kit.tools.claude, "settings.json");
const codexConfig = (kit: ReturnType<typeof environment>) => join(kit.tools.codex, "config.toml");
const put = (file: string, text: string) => { mkdirSync(join(file, ".."), { recursive: true }); writeFileSync(file, text); };
const json = (value: unknown) => JSON.stringify(value);
const install = (policy: "install" | "managed-refresh" | "preserve-disabled" = "install", extra: Record<string, unknown> = {}) =>
  ({ name: "agentkit", repository: "", policy, ...extra }) as Parameters<typeof reconcileNativePlugin>[3];

function silence(t: TestContext): string[] {
  const lines: string[] = [];
  t.mock.method(console, "log", (text: string) => { lines.push(text); });
  return lines;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function vendor(kit: ReturnType<typeof environment>) {
  const origin = join(kit.root, "vendor-origin");
  mkdirSync(origin);
  git(origin, "init", "-q", "-b", "main");
  writeFileSync(join(origin, "file.txt"), "one\n");
  git(origin, "add", "-A");
  git(origin, "commit", "-q", "-m", "one");
  const url = "https://dependencies.invalid/vendor/example.git";
  writeFileSync(process.env.GIT_CONFIG_GLOBAL!, `[url "${origin}"]\n\tinsteadOf = ${url}\n`);
  return { origin, url, head: () => git(origin, "rev-parse", "HEAD") };
}

const request = (kit: ReturnType<typeof environment>, url: string, extra: Record<string, unknown> = {}) => ({
  name: "example", repository: url, ref: "main", target: join(kit.data, "example"), replaceStaleCache: false, receiptKey: "example", ...extra,
}) as Parameters<typeof checkout>[1];

test("dependency checkouts need an https URL and never write through a symlink", posix, (t) => {
  const kit = environment(t);
  const { url } = vendor(kit);
  assert.throws(() => checkout(kit.writer, request(kit, "http://example.invalid/x.git")), /Expected an https repository URL for example/);
  mkdirSync(join(kit.root, "elsewhere"));
  mkdirSync(join(kit.data), { recursive: true });
  symlinkSync(join(kit.root, "elsewhere"), join(kit.data, "example"));
  assert.throws(() => checkout(kit.writer, request(kit, url)), /Refusing a symlinked dependency checkout/);
});

test("a folder without Git is replaced only when it is a stale cache", posix, (t) => {
  const dry = environment(t, { dryRun: true });
  put(join(dry.data, "example", "leftover.txt"), "x");
  const lines = silence(t);
  assert.equal(checkout(dry.writer, request(dry, "https://dependencies.invalid/vendor/example.git", { replaceStaleCache: true })), join(dry.data, "example"));
  assert.equal(existsSync(join(dry.data, "example", "leftover.txt")), true);
  // Each environment owns the process-wide Git configuration, so the real one is created last.
  const kit = environment(t);
  const { url, head } = vendor(kit);
  const target = join(kit.data, "example");
  put(join(target, "leftover.txt"), "x");
  assert.throws(() => checkout(kit.writer, request(kit, url)), /Refusing to replace existing folder without a Git checkout/);
  assert.equal(checkout(kit.writer, request(kit, url, { replaceStaleCache: true })), target);
  assert.equal(existsSync(join(target, "leftover.txt")), false);
  assert.equal(git(target, "rev-parse", "HEAD"), head());
  assert.equal(lines.filter((line) => line.startsWith("Replace stale cache")).length, 2);
});

test("an existing checkout from another origin or with local edits is left alone", posix, (t) => {
  const kit = environment(t);
  const { url } = vendor(kit);
  silence(t);
  const target = checkout(kit.writer, request(kit, url));
  assert.throws(() => checkout(kit.writer, request(kit, "https://dependencies.invalid/other.git")), /Checkout origin differs from manifest/);
  writeFileSync(join(target, "file.txt"), "edited\n");
  assert.throws(() => checkout(kit.writer, request(kit, url)), /Local dependency edits must be resolved first/);
  assert.equal(readFileSync(join(target, "file.txt"), "utf8"), "edited\n");
});

test("a new checkout fetches the pinned ref, records its commit and a rerun updates in place", posix, (t) => {
  const kit = environment(t);
  const { url, origin, head } = vendor(kit);
  const lines = silence(t);
  const target = checkout(kit.writer, request(kit, url));
  assert.equal(readFileSync(join(target, "file.txt"), "utf8"), "one\n");
  assert.deepEqual(readJson(join(kit.state, "checkouts.json")), { example: { ref: "main", sha: head() } });
  writeFileSync(join(origin, "file.txt"), "two\n");
  git(origin, "commit", "-q", "-am", "two");
  checkout(kit.writer, request(kit, url));
  assert.equal(readFileSync(join(target, "file.txt"), "utf8"), "two\n");
  assert.equal((readJson(join(kit.state, "checkouts.json")).example as { sha: string }).sha, head());
  assert.ok(lines.some((line) => line.startsWith("Fetch example from")));
  assert.ok(lines.some((line) => line.startsWith("Update example from")));
});

test("dry runs describe fetching and updating without touching anything", posix, (t) => {
  const kit = environment(t, { dryRun: true });
  const { url } = vendor(kit);
  const lines = silence(t);
  const target = join(kit.data, "example");
  assert.equal(checkout(kit.writer, request(kit, url)), target);
  assert.equal(existsSync(target), false);
  const real = environment(t);
  const other = vendor(real);
  checkout(real.writer, request(real, other.url));
  const dryExisting = new InstallerFiles(real.home, real.repo, real.state, real.data, true);
  writeFileSync(join(real.data, "example", "file.txt"), "kept\n");
  git(join(real.data, "example"), "update-index", "--assume-unchanged", "file.txt");
  assert.equal(checkout(dryExisting, request(real, other.url)), join(real.data, "example"));
  assert.ok(lines.some((line) => line.startsWith("Fetch example")));
  assert.ok(lines.some((line) => line.startsWith("Update example")));
});

test("settings of native hosts are read only inside their own folder", posix, (t) => {
  const kit = environment(t);
  assert.equal(enabledNativePlugins(kit.writer, kit.paths, "claude", "agentkit"), undefined);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": true, "other@market": true, "agentkit@fork": false } }));
  assert.deepEqual(enabledNativePlugins(kit.writer, kit.paths, "claude", "agentkit"), ["agentkit@agentkit"]);
  put(claudeSettings(kit), json({ enabledPlugins: "broken" }));
  assert.deepEqual(enabledNativePlugins(kit.writer, kit.paths, "claude", "agentkit"), []);
  put(codexConfig(kit), '[plugins]\nweird = true\n');
  assert.deepEqual(enabledNativePlugins(kit.writer, kit.paths, "codex", "agentkit"), []);
  put(codexConfig(kit), '[plugins."agentkit@agentkit"]\nenabled = true\n[plugins."agentkit@fork"]\nenabled = false\n[plugins."agentkit@odd"]\nenabled = "yes"\n[plugins.plain]\n');
  assert.deepEqual(enabledNativePlugins(kit.writer, kit.paths, "codex", "agentkit"), ["agentkit@agentkit"]);
  const linked = { ...kit.paths, tools: { ...kit.paths.tools, claude: join(kit.root, "far", ".claude") } };
  mkdirSync(linked.tools.claude, { recursive: true });
  symlinkSync(claudeSettings(kit), join(linked.tools.claude, "settings.json"));
  assert.throws(() => enabledNativePlugins(kit.writer, linked, "claude", "agentkit"), /symlinked native configuration/);
});

test("marketplace ownership is judged from the host's own configuration", posix, (t) => {
  const kit = environment(t);
  const ownership = (tool: "claude" | "codex") => agentkitMarketplaceOwnership(kit.writer, kit.paths, tool);
  // Nothing configured.
  assert.equal(ownership("claude"), "unconfigured");
  assert.equal(ownership("codex"), "unconfigured");
  // A cached marketplace named agentkit that is not in settings belongs to someone else.
  put(join(kit.tools.claude, "plugins", "known_marketplaces.json"), json({ agentkit: {} }));
  assert.equal(ownership("claude"), "foreign");
  rmSync(join(kit.tools.claude, "plugins", "known_marketplaces.json"));
  // A directory source that points at this installation is owned; elsewhere it is foreign.
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: kit.repo } } } }));
  assert.equal(ownership("claude"), "owned");
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: "relative" } } } }));
  assert.equal(ownership("claude"), "foreign");
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: join(kit.root, "other") } } } }));
  assert.equal(ownership("claude"), "foreign");
  // Git sources are owned when they are the official repository without a pin.
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "git", url: legacy } } } }));
  assert.equal(ownership("claude"), "owned");
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "git", url: legacy, ref: "v1" } } } }));
  assert.equal(ownership("claude"), "foreign");
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "git", url: "https://example.invalid/fork.git" } } } }));
  assert.equal(ownership("claude"), "foreign");
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: "text" } } }));
  assert.equal(ownership("claude"), "foreign");
  // Codex keeps the source in the entry itself.
  put(codexConfig(kit), `[marketplaces.agentkit]\nsource_type = "local"\nsource = "${kit.repo}"\n`);
  assert.equal(ownership("codex"), "owned");
  put(codexConfig(kit), `[marketplaces.agentkit]\nsource_type = "git"\nsource = "${legacy}"\n`);
  assert.equal(ownership("codex"), "owned");
  put(codexConfig(kit), `[marketplaces.agentkit]\nsource_type = "git"\nsource = "${legacy}"\nsparse_paths = ["x"]\n`);
  assert.equal(ownership("codex"), "foreign");
  put(codexConfig(kit), '[marketplaces.agentkit]\nsource_type = "git"\nsource = 5\n');
  assert.equal(ownership("codex"), "foreign");
});

test("a pending Codex marketplace migration counts as owned only for this installation and a known source", posix, (t) => {
  const kit = environment(t);
  const record = join(kit.state, "codex-marketplace-migration.json");
  put(record, json({ repo: kit.repo, remote: legacy }));
  assert.equal(agentkitMarketplaceOwnership(kit.writer, kit.paths, "codex"), "owned");
  put(record, json({ repo: kit.repo, remote: "https://example.invalid/fork.git" }));
  assert.equal(agentkitMarketplaceOwnership(kit.writer, kit.paths, "codex"), "unconfigured");
  put(record, json({ repo: join(kit.root, "other"), remote: legacy }));
  assert.equal(agentkitMarketplaceOwnership(kit.writer, kit.paths, "codex"), "unconfigured");
  put(record, json({ repo: kit.repo, remote: 5 }));
  assert.equal(agentkitMarketplaceOwnership(kit.writer, kit.paths, "codex"), "unconfigured");
  // The installation's own Git origin also counts as a known source.
  git(kit.repo, "init", "-q");
  git(kit.repo, "remote", "add", "origin", "https://example.invalid/mirror.git");
  put(record, json({ repo: kit.repo, remote: "https://example.invalid/mirror.git" }));
  assert.equal(agentkitMarketplaceOwnership(kit.writer, kit.paths, "codex"), "owned");
});

test("a disabled plugin stays disabled unless the person asked for an install", posix, (t) => {
  const kit = environment(t);
  const lines = silence(t);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": false } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("preserve-disabled", { repository: kit.repo })), true);
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })), true);
  assert.deepEqual(kit.calls(), []);
  assert.equal(lines.filter((line) => line === "Keep native claude plugin agentkit@agentkit disabled").length, 2);
});

test("several enabled copies of one plugin need a person's decision", posix, (t) => {
  const kit = environment(t);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@one": true, "agentkit@two": true } }));
  assert.throws(() => reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), /Multiple enabled agentkit plugins in claude/);
});

test("a marketplace that someone else named agentkit is left alone", posix, (t) => {
  const kit = environment(t);
  const lines = silence(t);
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "git", url: "https://example.invalid/fork.git" } } } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), false);
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "git", url: "https://example.invalid/fork.git" } } },
    enabledPlugins: { "agentkit@agentkit": true } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), true);
  assert.equal(lines.filter((line) => line.includes("Keep the existing claude marketplace named agentkit")).length, 2);
  assert.deepEqual(kit.calls(), []);
});

test("a plugin managed through another marketplace is not touched", posix, (t) => {
  const kit = environment(t);
  const lines = silence(t);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@fork": true } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), true);
  // The same marketplace, but not owned, and either pinned or not asked to refresh.
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": true }, extraKnownMarketplaces: {} }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), true);
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })), true);
  assert.equal(lines.filter((line) => /marketplace owns updates/.test(line)).length, 3);
  assert.deepEqual(kit.calls(), []);
});

test("without the host CLI, an installed plugin is kept and a missing one falls back to skills", posix, (t) => {
  const kit = environment(t, { cli: false });
  const lines = silence(t);
  process.env.PATH = join(kit.root, "empty");
  mkdirSync(join(kit.root, "empty"));
  const other = { name: "helper", repository: "https://example.invalid/helper.git", policy: "install" as const };
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", other), false);
  assert.ok(lines.some((line) => line.startsWith("PENDING: claude CLI unavailable; installing helper as skills only")));
  put(claudeSettings(kit), json({ enabledPlugins: { "helper@helper": true } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", { ...other, policy: "managed-refresh", marketplace: "helper" }), false);
  put(claudeSettings(kit), json({ enabledPlugins: { "helper@helper": true } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", other), true);
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "git", url: legacy } } }, enabledPlugins: { "agentkit@agentkit": true } }));
  assert.throws(() => reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })),
    /Restore the host CLI to finish moving the Agentkit marketplace/);
});

test("a fresh install adds the marketplace and the plugin, then asks for a new session", posix, (t) => {
  const kit = environment(t);
  const lines = silence(t);
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), true);
  assert.deepEqual(kit.calls(), [`claude plugin marketplace add ${kit.repo}`, "claude plugin install agentkit@agentkit"]);
  assert.ok(lines.some((line) => line.startsWith("PENDING: review native hook trust")));
  rmSync(kit.tools.codex, { recursive: true });
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "codex", install("install", { repository: kit.repo })), true);
  assert.equal(existsSync(kit.tools.codex), true);
  assert.deepEqual(kit.calls().slice(2), [`codex plugin marketplace add ${kit.repo}`, "codex plugin add agentkit@agentkit"]);
});

test("a fresh install that the host rejects falls back to skills", posix, (t) => {
  const kit = environment(t);
  const lines = silence(t);
  kit.plan({ fail: ["plugin install"] });
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), false);
  assert.ok(lines.some((line) => /PENDING: native claude install failed \(.*\); using skills fallback/.test(line)));
  kit.plan({ fail: ["marketplace add"] });
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), false);
});

test("dry runs only say what they would do", posix, (t) => {
  const kit = environment(t, { dryRun: true });
  const lines = silence(t);
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), true);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": true }, extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: kit.repo } } } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })), true);
  assert.deepEqual(kit.calls(), []);
  assert.ok(lines.some((line) => line.startsWith("Install native claude plugin agentkit@agentkit from")));
  assert.ok(lines.some((line) => line.startsWith("Refresh native claude plugin agentkit@agentkit")));
});

test("an owned plugin is refreshed through the host's own update commands", posix, (t) => {
  const kit = environment(t);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": true },
    extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: kit.repo } } } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })), true);
  assert.deepEqual(kit.calls(), ["claude plugin update agentkit@agentkit --scope user"]);
  // Owned marketplace but plugin not yet enabled: install again.
  put(claudeSettings(kit), json({ extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: kit.repo } } } }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("install", { repository: kit.repo })), true);
  assert.equal(kit.calls().at(-1), "claude plugin install agentkit@agentkit");
});

test("a non-pinned plugin from an unconfigured marketplace updates its marketplace first", posix, (t) => {
  const kit = environment(t);
  put(claudeSettings(kit), json({ enabledPlugins: { "helper@helper": true } }));
  const helper = { name: "helper", repository: "https://example.invalid/helper.git", policy: "managed-refresh" as const };
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", helper), true);
  assert.deepEqual(kit.calls(), ["claude plugin marketplace update helper", "claude plugin update helper@helper --scope user"]);
});

test("Codex refreshes git marketplaces through upgrade and leaves local ones alone", posix, (t) => {
  const kit = environment(t);
  const helper = { name: "helper", repository: "https://example.invalid/helper.git", policy: "managed-refresh" as const };
  put(codexConfig(kit), '[plugins."helper@helper"]\nenabled = true\n[marketplaces.helper]\nsource_type = "git"\nsource = "https://example.invalid/helper.git"\n');
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "codex", helper), true);
  assert.deepEqual(kit.calls(), ["codex plugin marketplace upgrade helper", "codex plugin add helper@helper"]);
  put(codexConfig(kit), '[plugins."helper@helper"]\nenabled = true\n[marketplaces.helper]\nsource_type = "local"\nsource = "/elsewhere"\n');
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "codex", helper), true);
  assert.deepEqual(kit.calls().slice(2), ["codex plugin add helper@helper"]);
  put(codexConfig(kit), '[plugins."helper@helper"]\nenabled = true\n[marketplaces.helper.source]\nsource_type = "git"\n');
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "codex", helper), true);
  put(codexConfig(kit), '[plugins."helper@helper"]\nenabled = true\n');
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "codex", helper), true);
});

test("Claude's legacy git marketplace is repointed at this installation and keeps its saved settings", posix, (t) => {
  const kit = environment(t);
  const entry = { source: { source: "git", url: legacy }, autoUpdate: true };
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": true }, extraKnownMarketplaces: { agentkit: entry } }));
  kit.plan({ effects: [{ when: "marketplace add", file: claudeSettings(kit), text: json({ enabledPlugins: { "agentkit@agentkit": true },
    extraKnownMarketplaces: { agentkit: { source: { source: "directory", path: kit.repo } } } }) }] });
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })), true);
  assert.deepEqual(readJson(claudeSettings(kit)).extraKnownMarketplaces, { agentkit: { source: { source: "directory", path: kit.repo }, autoUpdate: true } });
  assert.deepEqual(kit.calls(), [`claude plugin marketplace add ${kit.repo} --scope user`, "claude plugin update agentkit@agentkit --scope user"]);
});

test("Claude repointing without an earlier or resulting entry leaves the host's settings as they are", posix, (t) => {
  const kit = environment(t);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": true }, extraKnownMarketplaces: { agentkit: { source: { source: "git", url: legacy } } } }));
  kit.plan({ effects: [{ when: "marketplace add", file: claudeSettings(kit), text: json({ enabledPlugins: { "agentkit@agentkit": true } }) }] });
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })), true);
  assert.deepEqual(readJson(claudeSettings(kit)), { enabledPlugins: { "agentkit@agentkit": true } });
});

test("Codex's legacy marketplace is replaced and its migration record removed", posix, (t) => {
  const kit = environment(t);
  const marker = join(kit.state, "codex-marketplace-migration.json");
  put(codexConfig(kit), `[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "git"\nsource = "${legacy}"\n`);
  kit.plan({ effects: [{ when: "marketplace remove", file: codexConfig(kit), text: '[plugins."agentkit@agentkit"]\nenabled = true\n' }] });
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "codex", install("managed-refresh", { repository: kit.repo })), true);
  assert.deepEqual(kit.calls(), ["codex plugin marketplace remove agentkit", `codex plugin marketplace add ${kit.repo}`, "codex plugin add agentkit@agentkit"]);
  assert.equal(existsSync(marker), false);
});

test("a Codex marketplace migration that fails restores the previous source", posix, (t) => {
  const kit = environment(t);
  const marker = join(kit.state, "codex-marketplace-migration.json");
  put(codexConfig(kit), `[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "git"\nsource = "${legacy}"\n`);
  kit.plan({ fail: [`marketplace add ${kit.repo}`], effects: [{ when: "marketplace remove", file: codexConfig(kit), text: '[plugins."agentkit@agentkit"]\nenabled = true\n' }] });
  assert.throws(() => reconcileNativePlugin(kit.writer, kit.paths, "codex", install("managed-refresh", { repository: kit.repo })),
    /Could not register the pinned Codex marketplace \(.*\); the previous marketplace state was restored/);
  assert.equal(kit.calls().at(-1), `codex plugin marketplace add ${legacy}`);
  assert.equal(existsSync(marker), false);
  // If the marketplace entry is still there after the failure it is not added again.
  const again = environment(t);
  put(codexConfig(again), `[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "git"\nsource = "${legacy}"\n`);
  again.plan({ fail: [`marketplace add ${again.repo}`] });
  assert.throws(() => reconcileNativePlugin(again.writer, again.paths, "codex", install("managed-refresh", { repository: again.repo })), /previous marketplace state was restored/);
  assert.equal(again.calls().filter((line) => line.includes(legacy)).length, 0);
});

test("a Codex marketplace migration whose recovery also fails reports both failures", posix, (t) => {
  const kit = environment(t);
  put(codexConfig(kit), `[plugins."agentkit@agentkit"]\nenabled = true\n[marketplaces.agentkit]\nsource_type = "git"\nsource = "${legacy}"\n`);
  kit.plan({ fail: ["marketplace add"], effects: [{ when: "marketplace remove", file: codexConfig(kit), text: '[plugins."agentkit@agentkit"]\nenabled = true\n' }] });
  assert.throws(() => reconcileNativePlugin(kit.writer, kit.paths, "codex", install("managed-refresh", { repository: kit.repo })),
    (error: unknown) => error instanceof Error && /recovery failed while trying to restore its previous source/.test(error.message)
      && error.cause instanceof AggregateError);
});

test("a Codex marketplace known only from a pending migration is repointed without a settings file", posix, (t) => {
  const kit = environment(t);
  put(join(kit.state, "codex-marketplace-migration.json"), json({ repo: kit.repo, remote: legacy }));
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "codex", install("managed-refresh", { repository: kit.repo })), true);
  assert.deepEqual(kit.calls(), [`codex plugin marketplace add ${kit.repo}`, "codex plugin add agentkit@agentkit"]);
  assert.equal(existsSync(join(kit.state, "codex-marketplace-migration.json")), false);
  // A failed registration puts the legacy source back when the host no longer has any entry.
  put(join(kit.state, "codex-marketplace-migration.json"), json({ repo: kit.repo, remote: legacy }));
  kit.plan({ fail: [`marketplace add ${kit.repo}`] });
  assert.throws(() => reconcileNativePlugin(kit.writer, kit.paths, "codex", install("managed-refresh", { repository: kit.repo })), /previous marketplace state was restored/);
  assert.equal(kit.calls().at(-1), `codex plugin marketplace add ${legacy}`);
});

test("Claude repointing tolerates the host removing its settings file", posix, (t) => {
  const kit = environment(t);
  put(claudeSettings(kit), json({ enabledPlugins: { "agentkit@agentkit": true }, extraKnownMarketplaces: { agentkit: { source: { source: "git", url: legacy } } } }));
  kit.plan({ effects: [{ when: "marketplace add", file: claudeSettings(kit), remove: true }] });
  assert.equal(reconcileNativePlugin(kit.writer, kit.paths, "claude", install("managed-refresh", { repository: kit.repo })), true);
  assert.equal(existsSync(claudeSettings(kit)), false);
});

// A fake Python that can create a virtual environment holding fake desloppify and python programs.
function desloppifyKit(t: TestContext, options: { version?: string; windows?: boolean; dryRun?: boolean; python?: boolean } = {}) {
  const kit = environment(t, { cli: false, dryRun: options.dryRun });
  const bin = join(kit.root, "python-bin");
  mkdirSync(bin);
  const scripts = options.windows ? "Scripts" : "bin";
  const suffix = options.windows ? ".exe" : "";
  const python = `#!/bin/sh
PATH=/usr/bin:/bin
echo "$@" >> "${kit.log}"
if [ "$1" = "--version" ]; then echo "Python ${options.version ?? "3.12.1"}"; exit 0; fi
if [ "$1" = "-m" ] && [ "$2" = "venv" ]; then
  mkdir -p "$3/${scripts}"
  printf 'home = x\n' > "$3/pyvenv.cfg"
  for name in python${suffix} desloppify${suffix}; do
    printf '#!/bin/sh\necho "%s $@" >> "${kit.log}"\nexit 0\n' "$name" > "$3/${scripts}/$name"
    chmod +x "$3/${scripts}/$name"
  done
fi
exit 0
`;
  if (options.python !== false) {
    for (const name of options.windows ? ["python3.EXE"] : ["python3"]) {
      writeFileSync(join(bin, name), python);
      chmodSync(join(bin, name), 0o755);
    }
  }
  process.env.PATH = bin;
  const environmentDir = join(kit.data, "desloppify");
  return { ...kit, environmentDir, scripts, suffix, link: join(kit.home, ".local", "bin", "desloppify") };
}

test("managed Desloppify is installed into its own environment and linked into the user bin", posix, (t) => {
  const kit = desloppifyKit(t);
  const lines = silence(t);
  put(join(kit.state, "checkouts.json"), json({ desloppify: { ref: "pin", sha: "a".repeat(40) } }));
  installDesloppify(kit.writer, "/source/desloppify", "pin");
  assert.equal(existsSync(join(kit.environmentDir, "bin", "desloppify")), true);
  assert.equal(realpathSync(kit.link), realpathSync(join(kit.environmentDir, "bin", "desloppify")));
  assert.deepEqual(readJson(join(kit.state, "desloppify-install.json")), { ref: "pin", sha: "a".repeat(40) });
  assert.ok(lines.some((line) => line.startsWith("Install isolated Desloppify CLI from pin at /source/desloppify")));
  assert.ok(kit.calls().some((line) => line.startsWith("-m pip install --upgrade /source/desloppify[full]") || line.includes("pip install")));
  // The same pin again only repairs a missing link.
  rmSync(kit.link);
  installDesloppify(kit.writer, "/source/desloppify", "pin");
  assert.ok(lines.some((line) => line === "Keep managed Desloppify CLI at pin"));
  assert.equal(realpathSync(kit.link), realpathSync(join(kit.environmentDir, "bin", "desloppify")));
});

test("a Desloppify the person installed elsewhere is kept", posix, (t) => {
  const kit = desloppifyKit(t);
  const lines = silence(t);
  const own = join(kit.root, "own-bin");
  mkdirSync(own);
  writeFileSync(join(own, "desloppify"), "#!/bin/sh\n");
  chmodSync(join(own, "desloppify"), 0o755);
  process.env.PATH = [process.env.PATH, own].join(delimiter);
  installDesloppify(kit.writer, "/source", "pin");
  assert.deepEqual(lines, ["Keep installed Desloppify CLI; upstream owns its version"]);
  assert.equal(existsSync(kit.environmentDir), false);
});

test("an existing file at the Desloppify link location is never replaced", posix, (t) => {
  const kit = desloppifyKit(t);
  put(kit.link, "not executable\n");
  assert.throws(() => installDesloppify(kit.writer, "/source", "pin"), /Refusing to replace existing executable/);
  assert.equal(readFileSync(kit.link, "utf8"), "not executable\n");
});

test("a dry run announces the Desloppify install and changes nothing", posix, (t) => {
  const kit = desloppifyKit(t, { dryRun: true });
  const lines = silence(t);
  installDesloppify(kit.writer, "/source", "pin");
  assert.equal(lines.length, 1);
  assert.equal(existsSync(kit.environmentDir), false);
});

test("a half-made Desloppify environment is rebuilt and Python 3.11 is required", posix, (t) => {
  const kit = desloppifyKit(t, { version: "3.10.4" });
  put(join(kit.environmentDir, "leftover.txt"), "x");
  assert.throws(() => installDesloppify(kit.writer, "/source", "pin"), /requires Python 3\.11 or newer/);
  assert.equal(existsSync(join(kit.environmentDir, "leftover.txt")), false);
  const none = desloppifyKit(t, { python: false });
  assert.throws(() => installDesloppify(none.writer, "/source", "pin"), /requires Python 3\.11 or newer/);
});

test("on Windows the managed Desloppify lives in Scripts and PATH must be extended by hand", posix, (t) => {
  const kit = desloppifyKit(t, { windows: true });
  const lines = silence(t);
  const original = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...original, value: "win32" });
  try { installDesloppify(kit.writer, "/source", "pin"); }
  finally { Object.defineProperty(process, "platform", original); }
  assert.equal(existsSync(join(kit.environmentDir, "Scripts", "desloppify.exe")), true);
  assert.ok(lines.some((line) => line.startsWith("PENDING: add ") && line.endsWith("to PATH to run desloppify")));
  assert.equal(existsSync(kit.link), false);
});
