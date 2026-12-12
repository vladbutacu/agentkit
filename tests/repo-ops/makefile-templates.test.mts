import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, delimiter, join } from "node:path";
import { test } from "node:test";
import { gitlabOnly, renderFixture, repoOps, withFolder } from "./generator-fixture.mts";

const templates = new URL("templates/makefile-generator/", repoOps);
const names = readdirSync(templates).sort().map((file) => basename(file, ".mk"));
const venvTemplates = ["python-service", "python-library", "python-service-db", "mcp-server"];
const hosts = [
  { name: "gitlab", label: "GitLab", token: "GITLAB_TOKEN" },
  { name: "github", label: "GitHub", token: "GITHUB_TOKEN" },
  { name: "bitbucket", label: "Bitbucket", token: "BITBUCKET_TOKEN" },
];

function makefile(name: string, folder: string, host = "gitlab"): string {
  const output = renderFixture("makefile", name, join(folder, "Makefile"), host);
  return readFileSync(output, "utf8").replace(/\r\n/g, "\n");
}

function targets(text: string): string[] {
  return [...text.matchAll(/^[A-Za-z][A-Za-z0-9_-]*:(?!=)/gm)].map(([rule]) => rule.slice(0, -1));
}

function make(folder: string, args: string[], env = process.env) {
  const result = spawnSync("make", args, { cwd: folder, env, encoding: "utf8" });
  if (result.error) throw result.error;
  return result;
}

test("every rendered Makefile target dry-runs", () => {
  for (const name of names) withFolder((folder) => {
    const text = makefile(name, folder);
    writeFileSync(join(folder, "uv.lock"), "");
    const all = targets(text);
    // One make process dry-runs every target; only a failure is retried per target to name it.
    if (make(folder, ["-n", "-f", "Makefile", ...all]).status === 0) return;
    for (const target of all) {
      const result = make(folder, ["-n", "-f", "Makefile", target]);
      assert.equal(result.status, 0, `${name}/${target}: ${result.stderr}`);
    }
    assert.fail(`${name}: dry-running all targets together failed`);
  });
});

test("every phony name is a defined target", () => {
  for (const name of names) withFolder((folder) => {
    const text = makefile(name, folder);
    const phony = /^\.PHONY:((?:.*\\\n)*.*)/m.exec(text)?.[1];
    assert.ok(phony, `${name} has no .PHONY targets`);
    const defined = new Set(targets(text));
    for (const target of phony.replaceAll("\\\n", " ").trim().split(/\s+/)) {
      assert.ok(defined.has(target), `${name}: .PHONY target ${target} is undefined`);
    }
  });
});

test("the virtual environment is overridable in each Python template", () => {
  for (const name of names) {
    const source = readFileSync(new URL(`${name}.mk`, templates), "utf8");
    assert.ok(!source.includes("/app/.venv"), name);
    assert.ok(!source.includes("ifeq ($(CI)"), name);
    if (venvTemplates.includes(name)) assert.ok(source.includes("VENV ?= .venv"), name);
  }
});

test("the Git auth check fails without the selected host token and passes with it", () => {
  for (const host of hosts) withFolder((folder) => {
    makefile("mcp-server", folder, host.name);
    const env = { ...process.env };
    delete env[host.token];
    const args = ["-s", "-f", "Makefile", "check-git-auth"];
    const missing = make(folder, args, env);
    assert.notEqual(missing.status, 0, host.name);
    assert.ok((missing.stdout + missing.stderr).includes(host.token), host.name);
    assert.ok(missing.stdout.includes(host.label), host.name);
    const supplied = make(folder, args, { ...env, [host.token]: "x" });
    assert.equal(supplied.status, 0, `${host.name}: ${supplied.stderr}`);
  });
});

test("Docker build waits for Git auth and passes the selected token as a secret", () => {
  for (const host of hosts) withFolder((folder) => {
    const text = makefile("mcp-server", folder, host.name);
    assert.ok(text.includes("docker-build: check-git-auth"), host.name);
    const result = make(folder, ["-n", "-f", "Makefile", "docker-build"]);
    assert.equal(result.status, 0, `${host.name}: ${result.stderr}`);
    assert.ok(result.stdout.includes(`--secret id=git_token,env=${host.token}`), host.name);
  });
});

test("development installation and dependency updates require index auth", () => withFolder((folder) => {
  const text = makefile("mcp-server", folder);
  assert.ok(text.includes("dev-install: check-index-auth"));
  assert.ok(text.includes("update-deps: check-index-auth"));
  assert.ok(!text.includes("check-gitlab-auth"));
}));

test("GitHub and Bitbucket Makefiles omit GitLab values", () => {
  for (const { name: host } of hosts) {
    if (host === "gitlab") continue;
    for (const name of names) withFolder((folder) => {
      const text = makefile(name, folder, host);
      for (const value of gitlabOnly) assert.ok(!text.includes(value), `${host}/${name}: ${value}`);
    });
  }
});

function frontendTest(scripts: Record<string, string>, npmStatus: number) {
  return withFolder((folder) => {
    makefile("electron-frontend", folder);
    writeFileSync(join(folder, "package.json"), JSON.stringify({ scripts }));
    const bin = join(folder, "fake-bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "npm"), `#!/bin/sh\nexit ${npmStatus}\n`, { mode: 0o755 });
    const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` };
    return make(folder, ["-s", "-f", "Makefile", "test"], env);
  });
}

test("the frontend Makefile test target reports npm failures", () => {
  assert.notEqual(frontendTest({ test: "exit 1" }, 1).status, 0);
  const passing = frontendTest({ test: "true" }, 0);
  assert.equal(passing.status, 0, passing.stdout + passing.stderr);
  const skipped = frontendTest({ build: "true" }, 1);
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.match(skipped.stdout, /No test script/);
});
