import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { EOL, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const renderer = fileURLToPath(new URL("../../skills/repo-ops/scripts/render-template.mts", import.meta.url));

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
  copyFileSync(new URL("../../dist/skills/repo-ops/scripts/render-template.mjs", import.meta.url), installed); // the generated bundle is what a skill install copies
  writeFileSync(join(templates, "synthetic.mk"), "first\r\nsecond = {{VALUE}}\rthird\n");

  const result = spawnSync(process.execPath, [
    installed, "makefile", "render", "synthetic", "--out", output, "--set", "VALUE=y $(z) {{Q}} = a\nnext",
  ], { cwd: tmpdir(), encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(output, "utf8"), ["first", "second = y $(z) {{Q}} = a", "next", "third", ""].join(EOL));
});

const sources = await import("../../skills/repo-ops/scripts/render-template.mts") as typeof import("../../skills/repo-ops/scripts/render-template.mts");

test("the Git host table must be an object of objects of strings", () => {
  const fill = (text: string, host = "gitlab", keys = ["ISSUES_SUFFIX"]) => {
    const settings = new Map([["GIT_HOST", host]]);
    sources.fillGitHost(new Set(keys), settings, () => text);
    return Object.fromEntries(settings);
  };
  assert.deepEqual(fill('{"gitlab":{"ISSUES_SUFFIX":"/x","OTHER":"y"}}'), { GIT_HOST: "gitlab", ISSUES_SUFFIX: "/x" });
  assert.deepEqual(sources.fillGitHost(new Set(), new Map()), undefined);
  assert.throws(() => fill("[]"), /expected an object in git-hosts\.json/);
  assert.throws(() => fill('{"gitlab":[]}'), /expected an object for GIT_HOST: gitlab/);
  assert.throws(() => fill('{"gitlab":{"ISSUES_SUFFIX":3}}'), /expected a string for gitlab\.ISSUES_SUFFIX in git-hosts\.json/);
  assert.throws(() => fill("{}"), /unknown GIT_HOST: gitlab\. Expected one of other/);
  assert.deepEqual(fill('{"gitlab":{"ISSUES_SUFFIX":3}}', "other"), { GIT_HOST: "other" });
});

test("an error prints its message and any other thrown value prints as text", () => {
  assert.equal(sources.messageOf(new Error("boom")), "boom");
  assert.equal(sources.messageOf("plain"), "plain");
});

test("a render with no settings lists everything it is missing", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit renderer "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const result = run("makefile", "render", "python-service", "--out", join(directory, "Makefile"));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /missing: \['SERVICE_PORT', 'SERVICE_SLUG', 'VENV_PROMPT'\]; unused: \[\]/);
});

test("arguments are checked before any template is read", (t) => {
  const usage = "Usage:\n  render-template.mjs <makefile|pyproject> list NAME\n  render-template.mjs <makefile|pyproject> render NAME --set KEY=VALUE ... --out PATH";
  const directory = mkdtempSync(join(tmpdir(), "agentkit renderer "));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const out = join(directory, "out");
  for (const args of [["--help"], ["-h"], ["makefile", "--help"], ["makefile", "-h"], ["makefile", "list", "--help"], ["makefile", "render", "-h"]]) {
    const result = run(...args);
    assert.deepEqual([result.status, result.stdout.trim()], [0, usage], args.join(" "));
  }
  const rejected = [
    [], ["makefile"], ["other", "list", "x"], ["makefile", "other", "x"], ["makefile", "list"], ["makefile", "list", "a", "b"],
    ["makefile", "list", "x", "--out", out], ["makefile", "list", "x", "--set", "A=b"], ["makefile", "render", "x"],
  ];
  for (const args of rejected) {
    const result = run(...args);
    assert.deepEqual([result.status, result.stderr.trim()], [2, usage], args.join(" "));
  }
  const unknown = run("makefile", "list", "x", "--bogus");
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /^error: Unknown option '--bogus'/);
  assert.equal(existsSync(out), false);
});
