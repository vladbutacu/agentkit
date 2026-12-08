import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { InstallerFiles, readJson } from "../../src/installer/files.mts";
import { agentkitMarketplaceOwnership, checkout, installDesloppify } from "../../src/installer/dependencies.mts";
import { installPaths } from "../../src/installer/paths.mts";
import { assertSuccess, installerFixture, put, putJson, skill } from "./installer-fixture.mts";

const repository = "https://agentkit.invalid/vendor/example.git";
const desloppifyRef = "3a7735d531a96b6a226bfbdc9fd662b14195f857";

test("marketplace ownership preserves a failed Git config lookup", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  kit.init(kit.repo);
  kit.git(kit.repo, "remote", "add", "origin", "https://example.invalid/custom-agentkit.git");
  const config = join(kit.claude, "settings.json");
  putJson(config, { extraKnownMarketplaces: {
    agentkit: { source: { source: "git", url: "https://example.invalid/custom-agentkit.git" } },
  } });
  const systemGitResult = spawnSync("which", ["git"], { encoding: "utf8" });
  assert.equal(systemGitResult.status, 0, systemGitResult.stderr);
  const systemGit = systemGitResult.stdout.trim();
  const gitShim = join(kit.root, "git");
  put(gitShim, `#!/bin/sh
if [ "$3" = "config" ] && [ "$4" = "--get" ] && [ "$5" = "remote.origin.url" ]; then
  echo 'simulated Git config failure' >&2
  exit 7
fi
exec "$AGENTKIT_TEST_SYSTEM_GIT" "$@"
`);
  chmodSync(gitShim, 0o755);
  const previousPath = process.env.PATH;
  const previousGit = process.env.AGENTKIT_TEST_SYSTEM_GIT;
  process.env.PATH = [kit.root, dirname(systemGit)].join(delimiter);
  process.env.AGENTKIT_TEST_SYSTEM_GIT = systemGit;
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    if (previousGit === undefined) delete process.env.AGENTKIT_TEST_SYSTEM_GIT;
    else process.env.AGENTKIT_TEST_SYSTEM_GIT = previousGit;
  });
  const paths = {
    ...installPaths(kit.repo), home: kit.home, config: kit.config, state: kit.state, data: kit.data,
    tools: { ...installPaths(kit.repo).tools, claude: kit.claude, codex: kit.codex },
  };
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);

  assert.throws(() => agentkitMarketplaceOwnership(writer, paths, "claude"),
    /Could not read Git origin.*simulated Git config failure/);
  assert.match(readFileSync(config, "utf8"), /custom-agentkit\.git/);
});

test("managed Desloppify selects a Python 3.11 interpreter before creating its environment", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const bin = join(kit.root, "python-bin");
  mkdirSync(bin);
  const createPython = (name: string, version: string) => put(join(bin, name), `#!/bin/sh
if [ "$1" = "--version" ]; then echo "Python ${version}"; exit 0; fi
if [ "$1" = "-m" ] && [ "$2" = "venv" ]; then
  mkdir -p "$3/bin"
  printf '#!/bin/sh\\nexit 0\\n' > "$3/bin/python"
  printf '#!/bin/sh\\nexit 0\\n' > "$3/bin/desloppify"
  chmod +x "$3/bin/python" "$3/bin/desloppify"
fi
`);
  createPython("python3", "3.10.13");
  createPython("python", "3.11.8");
  chmodSync(join(bin, "python3"), 0o755);
  chmodSync(join(bin, "python"), 0o755);
  const previousPath = process.env.PATH;
  process.env.PATH = [bin, "/bin", "/usr/bin"].join(delimiter);
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
  });
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  installDesloppify(writer, join(kit.data, "plugins", "desloppify"), "fixture");
  assert.ok(existsSync(join(kit.data, "desloppify", "bin", "desloppify")));
});

test("the managed Desloppify install uses its immutable manifest revision", (t) => {
  const kit = installerFixture(t);
  kit.env.PATH = "";
  putJson(kit.manifest, { desloppify: {
    repository: "https://github.com/peteromallet/desloppify.git", ref: desloppifyRef, cli: true,
  } });
  const result = kit.invoke("--dry-run", "--tools", "codex", "--plugins", "desloppify", "--delivery", "links");
  assertSuccess(result);
  assert.match(result.stdout, new RegExp(`Install isolated Desloppify CLI from ${desloppifyRef}`));
  assert.match(result.stdout, /https:\/\/github\.com\/peteromallet\/desloppify\.git/);
});

test("Desloppify installed in the user bin survives an update with a restricted PATH", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const external = join(kit.root, "external", "desloppify");
  const localBin = join(kit.home, ".local", "bin");
  const link = join(localBin, "desloppify");
  put(external, "#!/bin/sh\nexit 0\n");
  chmodSync(external, 0o755);
  mkdirSync(localBin, { recursive: true });
  symlinkSync(external, link);
  const previousPath = process.env.PATH;
  process.env.PATH = "/usr/bin:/bin";
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
  });
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);
  installDesloppify(writer, join(kit.data, "plugins", "desloppify"));
  assert.equal(realpathSync(link), realpathSync(external));
  assert.equal(existsSync(join(kit.data, "desloppify")), false);
});

test("a managed Desloppify PATH link refreshes from the current manifest checkout", { skip: process.platform === "win32" }, (t) => {
  const kit = installerFixture(t);
  const environment = join(kit.data, "desloppify");
  const scripts = join(environment, "bin");
  const command = join(scripts, "desloppify");
  const python = join(scripts, "python");
  const localBin = join(kit.home, ".local", "bin");
  const source = join(kit.data, "plugins", "desloppify");
  const log = join(kit.root, "managed-cli.log");
  mkdirSync(scripts, { recursive: true });
  mkdirSync(localBin, { recursive: true });
  put(join(environment, "pyvenv.cfg"), "home = python\n");
  put(command, "#!/bin/sh\nprintf 'cli:%s\\n' \"$*\" >> \"$AGENTKIT_TEST_DESLOPPIFY_LOG\"\n");
  put(python, "#!/bin/sh\nprintf 'python:%s\\n' \"$*\" >> \"$AGENTKIT_TEST_DESLOPPIFY_LOG\"\n");
  chmodSync(command, 0o755);
  chmodSync(python, 0o755);
  symlinkSync(command, join(localBin, "desloppify"));
  const previousPath = process.env.PATH;
  const previousLog = process.env.AGENTKIT_TEST_DESLOPPIFY_LOG;
  process.env.PATH = localBin;
  process.env.AGENTKIT_TEST_DESLOPPIFY_LOG = log;
  t.after(() => {
    if (previousPath === undefined) delete process.env.PATH;
    else process.env.PATH = previousPath;
    if (previousLog === undefined) delete process.env.AGENTKIT_TEST_DESLOPPIFY_LOG;
    else process.env.AGENTKIT_TEST_DESLOPPIFY_LOG = previousLog;
  });
  putJson(join(kit.state, "checkouts.json"), { desloppify: { ref: "manifest-pin-one", sha: "commit-one" } });
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);

  installDesloppify(writer, source, "manifest-pin-one");
  const initial = `python:-m pip install --upgrade ${source}[full]\ncli:--version\n`;
  assert.equal(readFileSync(log, "utf8"), initial);
  assert.deepEqual(readJson(join(kit.state, "desloppify-install.json")), { ref: "manifest-pin-one", sha: "commit-one" });

  installDesloppify(writer, source, "manifest-pin-one");
  assert.equal(readFileSync(log, "utf8"), initial);
  unlinkSync(join(localBin, "desloppify"));
  installDesloppify(writer, source, "manifest-pin-one");
  assert.equal(realpathSync(join(localBin, "desloppify")), realpathSync(command));
  assert.equal(readFileSync(log, "utf8"), initial);

  putJson(join(kit.state, "checkouts.json"), { desloppify: { ref: "manifest-pin-two", sha: "commit-two" } });
  installDesloppify(writer, source, "manifest-pin-two");

  assert.equal(readFileSync(log, "utf8"), initial + `python:-m pip install --upgrade ${source}[full]\ncli:--version\n`);
  assert.deepEqual(readJson(join(kit.state, "desloppify-install.json")), { ref: "manifest-pin-two", sha: "commit-two" });
});

test("a dependency checkout uses the manifest pin, rereads it and records the resolved commit", (t) => {
  const kit = installerFixture(t);
  const upstream = join(kit.root, "vendor");
  kit.init(upstream);
  skill(join(upstream, "skills", "vendor"), "vendor");
  put(join(upstream, "version.txt"), "one\n");
  const first = kit.commit(upstream, "First version");
  kit.git(upstream, "tag", "v1");
  put(join(upstream, "version.txt"), "two\n");
  const second = kit.commit(upstream, "Second version");
  kit.git(upstream, "tag", "v2");
  kit.mirror(upstream, repository);
  const request = ["--tools", "kiro-cli", "--plugins", "example", "--delivery", "links"];
  const cache = join(kit.data, "plugins", "example");
  const record = join(kit.state, "checkouts.json");
  const linked = join(kit.home, ".kiro", "skills", "vendor");

  putJson(kit.manifest, { example: { repository, skills: "skills", ref: "v1" } });
  assertSuccess(kit.invoke(...request));
  assert.equal(readFileSync(join(cache, "version.txt"), "utf8"), "one\n");
  assert.deepEqual(readJson(record).example, { ref: "v1", sha: first });
  assert.equal(realpathSync(linked), realpathSync(join(cache, "skills", "vendor")));

  putJson(kit.manifest, { example: { repository, skills: "skills", ref: "v2" } });
  assertSuccess(kit.invoke(...request));
  assert.equal(readFileSync(join(cache, "version.txt"), "utf8"), "two\n");
  assert.deepEqual(readJson(record).example, { ref: "v2", sha: second });

  put(join(upstream, "version.txt"), "three\n");
  const latest = kit.commit(upstream, "Latest version");
  putJson(kit.manifest, { example: { repository, skills: "skills" } });
  assertSuccess(kit.invoke(...request));
  assert.equal(readFileSync(join(cache, "version.txt"), "utf8"), "three\n");
  assert.deepEqual(readJson(record).example, { ref: "HEAD", sha: latest });
  assertSuccess(kit.invoke("--tools", "kiro-cli", "--plugins", "none", "--delivery", "links"));
  assert.equal(existsSync(linked), false);
  assert.equal(existsSync(cache), true);
});

test("plugin preparation reuses skill maps and preserves ordered Crew roots", (t) => {
  const kit = installerFixture(t);
  const firstRepository = "https://agentkit.invalid/vendor/first.git";
  const secondRepository = "https://agentkit.invalid/vendor/second.git";
  const first = join(kit.root, "first-plugin");
  const second = join(kit.root, "second-plugin");
  kit.init(first);
  kit.init(second);
  skill(join(first, "skills", "first-skill"), "first-skill");
  skill(join(second, "skills", "second-skill"), "second-skill");
  kit.commit(first, "First plugin");
  kit.commit(second, "Second plugin");
  kit.mirror(first, firstRepository);
  kit.mirror(second, secondRepository);

  putJson(kit.manifest, {
    first: { repository: firstRepository, skills: "skills" },
    second: { repository: secondRepository, skills: "skills" },
  });

  assertSuccess(kit.invoke("--tools", "crew,kiro-cli", "--plugins", "obsidian,first,second", "--dream", "none", "--delivery", "links"));
  const crew = readJson(join(kit.home, ".kiro", "crew", "config.json"));
  assert.ok(crew.skills && typeof crew.skills === "object" && !Array.isArray(crew.skills));
  const feature = join(kit.repo, "features", "obsidian");
  assert.deepEqual((crew.skills as { extra_paths: string[] }).extra_paths, [
    join(kit.repo, "skills"), join(kit.data, "plugins", "first", "skills"),
    join(kit.data, "plugins", "second", "skills"), feature,
  ]);
  assert.equal(realpathSync(join(kit.home, ".kiro", "skills", "first-skill")),
    realpathSync(join(kit.data, "plugins", "first", "skills", "first-skill")));
  assert.equal(realpathSync(join(kit.home, ".kiro", "skills", "second-skill")),
    realpathSync(join(kit.data, "plugins", "second", "skills", "second-skill")));
});

test("dependency refresh refuses local edits or an unrelated origin", (t) => {
  const kit = installerFixture(t);
  const cache = join(kit.data, "plugins", "example");
  kit.init(cache);
  const edited = join(cache, "user.txt");
  put(edited, "original\n");
  kit.commit(cache, "Local cache");
  kit.git(cache, "remote", "add", "origin", repository);
  putJson(kit.manifest, { example: { repository, skills: "skills" } });
  const args = ["--tools", "codex", "--plugins", "example", "--delivery", "links"];
  put(edited, "edited\n");
  const dirty = kit.invoke(...args);
  assert.notEqual(dirty.status, 0);
  assert.match(dirty.stderr, /Local dependency edits must be resolved first/);
  assert.equal(readFileSync(edited, "utf8"), "edited\n");
  kit.git(cache, "restore", "user.txt");
  kit.git(cache, "remote", "set-url", "origin", "https://agentkit.invalid/another.git");
  const foreign = kit.invoke(...args);
  assert.notEqual(foreign.status, 0);
  assert.match(foreign.stderr, /Checkout origin differs from manifest/);
  assert.equal(readFileSync(edited, "utf8"), "original\n");
  assert.equal(existsSync(join(kit.state, "checkouts.json")), false);
});

test("dependency checkout reports both rename and temporary cleanup failures", (t) => {
  const kit = installerFixture(t);
  const origin = join(kit.root, "checkout origin");
  kit.init(origin);
  put(join(origin, "version.txt"), "one\n");
  const ref = kit.commit(origin, "fixture release");
  kit.mirror(origin, repository);
  const previousGitEnvironment = new Map(["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL", "GIT_TERMINAL_PROMPT"]
    .map((key) => [key, process.env[key]]));
  process.env.GIT_CONFIG_GLOBAL = kit.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.GIT_ALLOW_PROTOCOL = "file";
  process.env.GIT_TERMINAL_PROMPT = "0";
  t.after(() => {
    for (const [key, value] of previousGitEnvironment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const target = join(kit.data, "plugins", "example");
  const originalRename = fs.renameSync;
  const originalRemove = fs.rmSync;
  fs.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (String(from).includes(".agentkit-checkout-") && String(from).endsWith("source") && String(to) === target) {
      throw new Error("checkout publication failed");
    }
    return originalRename(from, to);
  }) as typeof fs.renameSync;
  fs.rmSync = ((path: fs.PathLike, options?: fs.RmOptions) => {
    if (String(path).includes(".agentkit-checkout-")) throw new Error("checkout cleanup failed");
    return originalRemove(path, options);
  }) as typeof fs.rmSync;
  syncBuiltinESMExports();
  t.after(() => {
    fs.renameSync = originalRename;
    fs.rmSync = originalRemove;
    syncBuiltinESMExports();
  });
  const writer = new InstallerFiles(kit.home, kit.repo, kit.state, kit.data);

  assert.throws(() => checkout(writer, {
    name: "example", repository, ref, target, replaceStaleCache: false, receiptKey: "example",
  }), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors.map((nested) => nested instanceof Error ? nested.message : nested), [
      "checkout publication failed", "checkout cleanup failed",
    ]);
    return true;
  });
  assert.equal(existsSync(target), false);
});
