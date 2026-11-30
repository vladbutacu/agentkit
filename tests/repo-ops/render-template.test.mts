import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { EOL, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const renderer = fileURLToPath(new URL("../../skills/repo-ops/scripts/render-template.mjs", import.meta.url));

function run(...args: string[]) {
  return spawnSync(process.execPath, [renderer, ...args], { encoding: "utf8" });
}

test("importing the template renderer does not run its CLI", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(renderer).href)})`], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "");
});

test("lists sorted values for the selected family and exact template name", () => {
  const cases = [
    ["makefile", ["SERVICE_PORT", "SERVICE_SLUG", "VENV_PROMPT"]],
    ["pyproject", ["DESCRIPTION", "GIT_HOST", "HOMEPAGE_URL", "ISSUES_SUFFIX", "MAINTAINER_EMAIL", "MAINTAINER_NAME", "PROJECT_NAME", "PYTHON_CONSTRAINT", "VERSION"]],
  ] as const;
  for (const [family, placeholders] of cases) {
    const result = run(family, "list", "python-service");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, placeholders.join(EOL) + EOL);
  }

  const missing = run("pyproject", "list", "../git-hosts");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /unknown template: \.\.\/git-hosts/);
});

test("renders known and custom Git hosts and honors explicit values", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit renderer "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const output = join(directory, "pyproject.toml");
  const args = [
    "pyproject", "render", "python-service", "--out", output,
    "--set", "DESCRIPTION=Desc", "--set", "HOMEPAGE_URL=https://example.test/acme?x=y",
    "--set", "MAINTAINER_EMAIL=person@example.test", "--set", "MAINTAINER_NAME=Person",
    "--set", "PROJECT_NAME=project", "--set", "PYTHON_CONSTRAINT=>=3.13", "--set", "VERSION=0.1.0",
  ];

  const known = run(...args, "--set", "GIT_HOST=gitlab");
  assert.equal(known.status, 0, known.stderr);
  assert.match(readFileSync(output, "utf8"), /"Bug Tracker" = "https:\/\/example.test\/acme\?x=y\/-\/issues"/);

  const overridden = run(...args, "--set", "GIT_HOST=gitlab", "--set", "ISSUES_SUFFIX=/tickets");
  assert.equal(overridden.status, 0, overridden.stderr);
  assert.match(readFileSync(output, "utf8"), /"Bug Tracker" = "https:\/\/example.test\/acme\?x=y\/tickets"/);

  const custom = run(...args, "--set", "GIT_HOST=other", "--set", "ISSUES_SUFFIX=/support");
  assert.equal(custom.status, 0, custom.stderr);
  assert.match(readFileSync(output, "utf8"), /"Bug Tracker" = "https:\/\/example.test\/acme\?x=y\/support"/);

  const missing = run(...args, "--set", "GIT_HOST=other");
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /missing: \['ISSUES_SUFFIX'\]; unused: \[\]/);
  assert.match(readFileSync(output, "utf8"), /y\/support"/);

  const unknown = run(...args, "--set", "GIT_HOST=__proto__");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown GIT_HOST: __proto__\. Expected one of gitlab, github, bitbucket, other/);
});

test("rejects missing, unused, duplicate and malformed settings before writing", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit renderer "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const output = join(directory, "Makefile");
  const args = ["makefile", "render", "python-service", "--out", output];

  const incomplete = run(...args, "--set", "SERVICE_SLUG=project", "--set", "TYPO=wrong");
  assert.equal(incomplete.status, 2);
  assert.match(incomplete.stderr, /missing: \['SERVICE_PORT', 'VENV_PROMPT'\]; unused: \['TYPO'\]/);
  const invalidSettings = [
    [["NO_EQUALS"], /expected KEY=VALUE, got: NO_EQUALS/],
    [["=value"], /expected KEY=VALUE, got: =value/],
    [["SERVICE_SLUG=a", "SERVICE_SLUG=b"], /duplicate setting: SERVICE_SLUG/],
  ] as const;
  for (const [pairs, expected] of invalidSettings) {
    const rejected = run(...args, ...pairs.flatMap((pair) => ["--set", pair]));
    assert.equal(rejected.status, 2);
    assert.match(rejected.stderr, expected);
  }
  assert.equal(existsSync(output), false);
});

test("reads CRLF and lone CR templates and substitutes values verbatim", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit renderer "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const scripts = join(directory, "scripts");
  const templates = join(directory, "templates", "makefile-generator");
  mkdirSync(scripts);
  mkdirSync(templates, { recursive: true });
  const installed = join(scripts, "render-template.mjs");
  const output = join(directory, "Makefile");
  copyFileSync(renderer, installed);
  writeFileSync(join(templates, "synthetic.mk"), "first\r\nsecond = {{VALUE}}\rthird\n");

  const result = spawnSync(process.execPath, [
    installed, "makefile", "render", "synthetic", "--out", output, "--set", "VALUE=y $(z) {{Q}} = a\nnext",
  ], { cwd: tmpdir(), encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(output, "utf8"), ["first", "second = y $(z) {{Q}} = a", "next", "third", ""].join(EOL));
});
