import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile, spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { test, type TestContext } from "node:test";
import { dashboardServiceDirectory, startServiceTransport } from "../../hooks/telemetry/service-transport.mts";
import { runBootstrap } from "../../packages/agentkit-control/bootstrap.mts";

function fixture(t: TestContext, serviceSource = "// verified fixture\n") {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "agentkit-control-bootstrap-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const home = join(root, "home");
  const source = join(root, "agentkit");
  const repo = join(home, ".agentkit");
  const variant = { immutable: true, digestMatches: true, releaseCommit: "" };
  const requests: string[] = [];
  const activated: string[] = [];
  const put = (path: string, value: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  };
  mkdirSync(home);
  put(join(source, ".agentkit-package"), "agentkit\n");
  put(join(source, ".codex-plugin", "plugin.json"), JSON.stringify({ name: "agentkit", version: "1.2.3" }));
  put(join(source, ".node-version"), "26.13.1\n");
  put(join(source, "hooks", "runtime", "control-service.mjs"), serviceSource);
  put(join(source, "hooks", "telemetry", "dashboard.mjs"), "// verified dashboard fixture\n");
  put(join(source, "Makefile"), "packaged Makefile\n");
  put(join(source, "hooks", "band", "evals-enabled.ts"), "export const showEvals = false\n");
  const archive = join(root, "release.tar.gz");
  const packed = spawnSync("tar", ["-czf", archive, "-C", root, "agentkit"], { encoding: "utf8" });
  assert.equal(packed.status, 0, packed.stderr);
  const bytes = readFileSync(archive);
  const digest = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const fetcher: typeof fetch = async (target) => {
    const url = String(target);
    requests.push(url);
    if (url === "https://github.com/VladButacu/agentkit/releases/download/v1.2.3/agentkit.tar.gz") {
      return new Response(new Uint8Array(bytes));
    }
    if (url === "https://api.github.com/repos/VladButacu/agentkit/commits/v1.2.3") {
      return Response.json({ sha: variant.releaseCommit });
    }
    assert.ok(url === "https://api.github.com/repos/VladButacu/agentkit/releases/latest" ||
      url === "https://api.github.com/repos/VladButacu/agentkit/releases/tags/v1.2.3", url);
    return Response.json({
      tag_name: "v1.2.3", immutable: variant.immutable, draft: false, prerelease: false,
      assets: [{ name: "agentkit.tar.gz", state: "uploaded", digest: variant.digestMatches ? digest : "sha256:" + "0".repeat(64), size: bytes.length }],
    });
  };
  const context = {
    home, fetcher, say: () => undefined, confirm: async () => false,
    activate: async (path: string) => { activated.push(path); },
  };
  return { root, repo, home, source, archive, digest, context, activated, requests, variant, put };
}

test("requires explicit startup consent before writes, downloads or OS registration", async (t) => {
  const kit = fixture(t);
  const prompts: string[] = [];
  await runBootstrap([], { ...kit.context, confirm: async (prompt) => { prompts.push(prompt); return false; } });
  assert.match(prompts[0] ?? "", /Start Agentkit Control at login/);
  assert.match(prompts[0] ?? "", /locally/);
  assert.match(prompts[0] ?? "", /update/);
  assert.equal(existsSync(kit.repo), false);
  assert.deepEqual(kit.requests, []);
  assert.deepEqual(kit.activated, []);
});

test("installs an immutable, checksum-verified archive at its permanent path", async (t) => {
  const kit = fixture(t);
  await runBootstrap(["--start-at-login"], kit.context);
  assert.equal(readFileSync(join(kit.repo, "hooks", "runtime", "control-service.mjs"), "utf8"), "// verified fixture\n");
  assert.deepEqual(kit.activated, [kit.repo]);
  assert.match(kit.requests[0] ?? "", /\/releases\/latest$/);
  await runBootstrap(["--start-at-login"], kit.context);
  assert.deepEqual(kit.activated, [kit.repo, kit.repo]);
  assert.match(kit.requests[2] ?? "", /\/releases\/tags\/v1\.2\.3$/);
});

test("does not execute a modified existing release or overwrite occupied paths", async (t) => {
  const kit = fixture(t);
  kit.put(join(kit.repo, "notes.txt"), "keep this file");
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /occupied|unrelated/i);
  assert.equal(readFileSync(join(kit.repo, "notes.txt"), "utf8"), "keep this file");
  assert.deepEqual(kit.requests, []);
  rmSync(kit.repo, { recursive: true });
  await runBootstrap(["--start-at-login"], kit.context);
  kit.put(join(kit.repo, "hooks", "runtime", "control-service.mjs"), "// modified\n");
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /does not match|modified/i);
  assert.equal(readFileSync(join(kit.repo, "hooks", "runtime", "control-service.mjs"), "utf8"), "// modified\n");
  assert.deepEqual(kit.activated, [kit.repo]);
});

function gitCheckout(t: TestContext, prepare?: (repo: string) => void) {
  const kit = fixture(t);
  cpSync(kit.source, kit.repo, { recursive: true });
  rmSync(join(kit.repo, ".agentkit-package"));
  rmSync(join(kit.repo, "hooks", "band", "evals-enabled.ts"));
  kit.put(join(kit.repo, "Makefile"), "development Makefile\n");
  prepare?.(kit.repo);
  const git = (...args: string[]) => {
    const result = spawnSync("git", ["-C", kit.repo, ...args], { encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git("init", "--quiet", "--initial-branch=main");
  git("config", "core.autocrlf", "false");
  git("remote", "add", "origin", "https://github.com/VladButacu/agentkit.git");
  git("add", ".");
  git("-c", "user.name=Agentkit Test", "-c", "user.email=agentkit@example.test", "-c", "commit.gpgsign=false",
    "-c", `core.hooksPath=${join(kit.root, "no-hooks")}`, "commit", "--quiet", "-m", "Release");
  git("tag", "v1.2.3");
  git("checkout", "--detach", "--quiet", "v1.2.3");
  kit.variant.releaseCommit = git("rev-parse", "HEAD");
  return { ...kit, git };
}

test("reuses a clean detached Git checkout of the official release in place", async (t) => {
  const kit = gitCheckout(t);
  await runBootstrap(["--start-at-login"], kit.context);
  assert.deepEqual(kit.activated, [kit.repo]);
  assert.equal(kit.git("rev-parse", "HEAD"), kit.variant.releaseCommit);
  assert.equal(kit.git("status", "--porcelain"), "");
  assert.equal(existsSync(join(kit.repo, ".agentkit-package")), false);
});

test("rejects development checkouts, locally altered files and unverified Git sources", async (t) => {
  const kit = gitCheckout(t);
  kit.git("checkout", "--quiet", "main");
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /detached/i);
  kit.git("checkout", "--detach", "--quiet", "v1.2.3");
  kit.put(join(kit.repo, "Makefile"), "edited tracked content\n");
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /clean|changed/i);
  kit.git("checkout", "--", "Makefile");
  kit.git("remote", "set-url", "origin", "https://github.com/example/agentkit.git");
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /origin|official/i);
  kit.git("remote", "set-url", "origin", "https://github.com/VladButacu/agentkit.git");
  kit.variant.releaseCommit = "0".repeat(40);
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /commit|official/i);
  assert.deepEqual(kit.activated, []);
});

test("rejects a verified Git tag whose runtime differs from the release archive", async (t) => {
  const kit = gitCheckout(t, repo => writeFileSync(join(repo, "hooks", "runtime", "control-service.mjs"), "// modified runtime\n"));
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /does not match the official release/);
  assert.deepEqual(kit.activated, []);
});

test("rejects unverified and corrupted release assets before publishing anything", async (t) => {
  const kit = fixture(t);
  kit.variant.immutable = false;
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /immutable stable/);
  kit.variant.immutable = true;
  kit.variant.digestMatches = false;
  await assert.rejects(runBootstrap(["--start-at-login"], kit.context), /SHA-256/);
  assert.equal(existsSync(kit.repo), false);
  assert.deepEqual(kit.activated, []);
});

test("the bundled bootstrap hands off to a launcher outside the npm cache", async (t) => {
  const launcherSource = `import { appendFileSync } from "node:fs";
if (process.argv[2] !== "--open") throw new Error("Expected open");
appendFileSync(process.env.AGENTKIT_BOOTSTRAP_TEST_LOG, new URL(import.meta.url).pathname + "\\n");
`;
  const serviceSource = `import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
if (process.argv[2] !== "install") throw new Error("Expected install");
const state = join(process.env.XDG_STATE_HOME, "agentkit", "control-service");
mkdirSync(state, { recursive: true });
writeFileSync(join(state, "launcher.mjs"), ${JSON.stringify(launcherSource)});
`;
  const kit = fixture(t, serviceSource);
  const state = join(kit.root, "state");
  const log = join(kit.root, "launches.txt");
  const env = {
    ...process.env,
    XDG_STATE_HOME: state,
    LOCALAPPDATA: join(kit.root, "local-app-data"),
    AGENTKIT_BOOTSTRAP_TEST_LOG: log,
  };
  const transport = await startServiceTransport({
    stateDirectory: dashboardServiceDirectory(env),
    openDashboard: async () => "http://127.0.0.1:49152/#launch-" + "0".repeat(64),
  });
  t.after(() => transport.close());
  await transport.publish(49152);

  const preload = join(kit.root, "bootstrap-fixture.mjs");
  const release = {
    tag_name: "v1.2.3", immutable: true, draft: false, prerelease: false,
    assets: [{ name: "agentkit.tar.gz", state: "uploaded", digest: kit.digest, size: readFileSync(kit.archive).length }],
  };
  kit.put(preload, `import os from "node:os";
import { syncBuiltinESMExports } from "node:module";
import { readFileSync } from "node:fs";
os.homedir = () => ${JSON.stringify(kit.home)};
syncBuiltinESMExports();
globalThis.fetch = async (target) => {
  const url = String(target);
  if (url === "https://api.github.com/repos/VladButacu/agentkit/releases/latest") {
    return Response.json(${JSON.stringify(release)});
  }
  if (url === "https://github.com/VladButacu/agentkit/releases/download/v1.2.3/agentkit.tar.gz") {
    return new Response(new Uint8Array(readFileSync(${JSON.stringify(kit.archive)})));
  }
  throw new Error("Unexpected request");
};
`);

  const run = promisify(execFile);
  await run(process.execPath, [fileURLToPath(new URL("../../packages/agentkit-control/build.mjs", import.meta.url))]);
  const cache = join(kit.root, "npm-cache");
  mkdirSync(cache);
  const cli = join(cache, "agentkit-control.mjs");
  copyFileSync(new URL("../../packages/agentkit-control/bin/agentkit-control.mjs", import.meta.url), cli);
  await run(process.execPath, ["--import", pathToFileURL(preload).href, cli, "--start-at-login"], { env, timeout: 15_000 });
  const launcher = join(state, "agentkit", "control-service", "launcher.mjs");
  assert.match(readFileSync(log, "utf8"), /control-service\/launcher\.mjs/);
  rmSync(cache, { recursive: true });
  await run(process.execPath, [launcher, "--open"], { env });
  assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 2);
  assert.equal(existsSync(cache), false);
});
