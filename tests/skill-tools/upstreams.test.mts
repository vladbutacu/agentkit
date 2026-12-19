import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const entry = fileURLToPath(new URL("../../skills/frontend/scripts/upstreams/upstreams.mts", import.meta.url));

test("the shipped upstream lock names unique exact commits and records attribution", () => {
  const { skills } = JSON.parse(readFileSync(new URL("../../skills/frontend/upstream.lock.json", import.meta.url), "utf8"));
  const notices = readFileSync(new URL("../../THIRD-PARTY-NOTICES.md", import.meta.url), "utf8");
  assert.ok(skills.length);
  assert.equal(new Set(skills.map((item: {id: string}) => item.id)).size, skills.length);
  for (const item of skills) {
    assert.match(item.commit, /^[0-9a-f]{40}$/);
    assert.ok(item.source_path);
    assert.ok(notices.includes(item.repository));
    assert.ok(notices.includes(item.commit));
  }
});

test("ensure fetches an exact commit and verify detects missing, unknown and modified skills", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agentkit-upstreams-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const source = join(root, "source");
  mkdirSync(join(source, "skills", "fixture"), { recursive: true });
  const skill = "Exact upstream fixture.\n";
  writeFileSync(join(source, "skills", "fixture", "SKILL.md"), skill);
  git("init", "-q", source);
  git("-C", source, "add", ".");
  git("-C", source, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
    "-c", "commit.gpgsign=false", "commit", "-qm", "fixture");
  const commit = git("-C", source, "rev-parse", "HEAD");
  mkdirSync(join(root, "remotes", "test"), { recursive: true });
  git("clone", "-q", "--bare", source, join(root, "remotes", "test", "repo.git"));

  const router = join(root, "router");
  const tool = join(router, "scripts", "upstreams", "upstreams.mjs");
  mkdirSync(join(router, "scripts", "upstreams"), { recursive: true });
  copyFileSync(new URL("../../dist/skills/frontend/scripts/upstreams/upstreams.mjs", import.meta.url), tool); // the generated bundle is what a skill install copies
  writeFileSync(join(router, "upstream.lock.json"), JSON.stringify({ skills: [
    { id: "fixture", repository: "test/repo", commit, source_path: "skills/fixture" },
  ] }));
  const env = { ...process.env, GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.${pathToFileURL(join(root, "remotes")).href}/.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/", GIT_TERMINAL_PROMPT: "0" };
  const run = (...args: string[]) => spawnSync(process.execPath,
    [tool, "--data-dir", join(root, "cache"), ...args], { encoding: "utf8", env, timeout: 5000 });
  const missing = run("verify");
  assert.equal(missing.status, 1);
  assert.equal(missing.stdout.trim(), "fixture\tmissing");
  const unknown = run("path", "unknown");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown specialist skill/);
  assert.equal(run("--unknown-option").status, 2);
  const found = run("path", "fixture");
  assert.equal(found.status, 0, found.stderr);
  assert.equal(readFileSync(join(found.stdout.trim(), "SKILL.md"), "utf8").replaceAll("\r\n", "\n"), skill);
  assert.equal(run("verify").stdout.trim(), "fixture\tok");
  writeFileSync(join(found.stdout.trim(), "SKILL.md"), "Local change\n");
  assert.equal(run("verify").stdout.trim(), "fixture\tmodified");
  writeFileSync(join(router, "upstream.lock.json"), "{");
  const malformed = run("path", "fixture");
  assert.equal(malformed.status, 1);
  assert.match(malformed.stderr, /upstreams:/);
});
