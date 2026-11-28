import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { parse } from "smol-toml";
import { gitlabOnly, renderFixture, repoOps, withFolder } from "./generator-fixture.mts";

const templates = new URL("templates/pyproject-generator/", repoOps);
const names = readdirSync(templates).sort().map((file) => basename(file, ".toml"));
const reference = new URL("references/pyproject-generator.md", repoOps);
const homepage = "https://example.test/acme/tool";
const suffixes = { gitlab: "/-/issues", github: "/issues", bitbucket: "/issues" };
const bugTrackerTemplates = ["mcp-server", "python-library", "python-service", "python-service-db"];

function render(name: string, host = "gitlab", overrides: Record<string, string> = {}): string {
  return withFolder((folder) => readFileSync(renderFixture("pyproject", name, join(folder, "pyproject.toml"), host, overrides), "utf8"));
}

function table(value: unknown, name: string): Record<string, unknown> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `Missing TOML table ${name}`);
  return value as Record<string, unknown>;
}

test("each pyproject template renders valid TOML", () => {
  for (const name of names) {
    const text = render(name);
    assert.doesNotThrow(() => parse(text), name);
  }
});

test("pyproject templates omit author-specific values", () => {
  for (const name of names) {
    const source = readFileSync(new URL(`${name}.toml`, templates), "utf8");
    assert.doesNotMatch(source, /omni-forge|Proprietary/, name);
  }
});

test("the Python library minimum and classifier follow one value", () => {
  const project = table(parse(render("python-library", "gitlab", { PYTHON_VERSION: "3.13" })).project, "project");
  assert.equal(project["requires-python"], ">=3.13");
  assert.ok(Array.isArray(project.classifiers));
  assert.ok(project.classifiers.includes("Programming Language :: Python :: 3.13"));
});

test("the Electron backend takes its supplied Python constraint", () => {
  const constraint = ">=3.12,<3.13";
  const project = table(parse(render("electron-backend", "gitlab", { PYTHON_CONSTRAINT: constraint })).project, "project");
  assert.equal(project["requires-python"], constraint);
});

test("asyncio_mode in every template matches the reference", () => {
  const rule = /`asyncio_mode` is `(\w+)`/.exec(readFileSync(reference, "utf8"))?.[1];
  assert.ok(rule, "the reference has no asyncio_mode rule");
  for (const name of names) {
    const text = readFileSync(new URL(`${name}.toml`, templates), "utf8");
    const modes = [...text.matchAll(/^asyncio_mode = "(\w+)"/gm)].map((match) => match[1]);
    assert.deepEqual(modes, [rule], name);
  }
});

test("project URLs use the homepage and the selected host issue suffix", () => {
  for (const [host, suffix] of Object.entries(suffixes)) {
    for (const name of bugTrackerTemplates) {
      const project = table(parse(render(name, host, { HOMEPAGE_URL: homepage })).project, "project");
      const urls = table(project.urls, "project.urls");
      assert.equal(urls["Bug Tracker"], homepage + suffix, `${host}/${name}`);
      if (name === "python-library") assert.equal(urls.Repository, homepage + ".git", host);
    }
  }
});

test("GitHub and Bitbucket pyproject files omit GitLab values", () => {
  for (const host of ["github", "bitbucket"]) {
    for (const name of names) {
      const text = render(name, host);
      for (const value of gitlabOnly) assert.ok(!text.includes(value), `${host}/${name}: ${value}`);
    }
  }
});
