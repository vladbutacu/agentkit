import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { buildRuntime } from "../../src/distribution/runtime-artifacts.mts";

type Artifacts = Parameters<typeof buildRuntime>[1];
const MANIFEST = "hooks/runtime/install-dependencies.json";

/** A compiled tree and an empty checkout, with a way to call the builder against them. */
function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), "agentkit runtime artifacts "));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const compiled = join(base, "compiled");
  const checkout = join(base, "checkout");
  mkdirSync(compiled);
  mkdirSync(join(checkout, "hooks", "runtime"), { recursive: true });
  const put = (root: string, file: string, text: string) => {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const messages: string[] = [];
  const build = async (artifacts: Artifacts, write: boolean) => {
    const error = console.error;
    console.error = (...parts: unknown[]) => { messages.push(parts.join(" ")); };
    try {
      return await buildRuntime({
        compiledRoot: pathToFileURL(`${compiled}/`), checkoutRoot: pathToFileURL(`${checkout}/`), write,
      }, artifacts, MANIFEST);
    } finally {
      console.error = error;
    }
  };
  return {
    compiled, checkout, messages, build,
    source: (file: string, text: string) => put(compiled, file, text),
    runtime: (file: string, text: string) => put(checkout, file, text),
    read: (file: string) => readFileSync(join(checkout, file), "utf8"),
  };
}

test("plain files are copied with Unix line endings and then count as current", async (t) => {
  const { source, read, build, messages } = fixture(t);
  source("a.mjs", "one\r\ntwo\r\n");
  const artifacts: Artifacts = [["a.mjs", "out.mjs"]];
  source("src/installer/install.mjs", "export {};\n");
  const withInstaller: Artifacts = [...artifacts, ["src/installer/install.mjs", "hooks/runtime/install.mjs", true]];
  assert.equal(await build(withInstaller, true), 0);
  assert.equal(read("out.mjs"), "one\ntwo\n");
  assert.equal(read(MANIFEST), "[]\n");
  assert.equal(await build(withInstaller, false), 0);
  assert.deepEqual(messages, []);
});

test("a missing or different runtime file is reported as out of date and stops the check", async (t) => {
  const { source, runtime, build, messages } = fixture(t);
  source("a.mjs", "new\n");
  source("b.mjs", "other\n");
  assert.equal(await build([["a.mjs", "a-out.mjs"], ["b.mjs", "b-out.mjs"]], false), 1);
  assert.deepEqual(messages, ["a-out.mjs is out of date. Run npm run build:runtime."]);
  runtime("a-out.mjs", "old\n");
  messages.length = 0;
  assert.equal(await build([["a.mjs", "a-out.mjs"]], false), 1);
  assert.deepEqual(messages, ["a-out.mjs is out of date. Run npm run build:runtime."]);
  runtime("a-out.mjs", "new\r\n");
  assert.equal(await build([["a.mjs", "a-out.mjs"]], false), 0);
});

test("a bundled file carries the files it imports", async (t) => {
  const { source, read, build } = fixture(t);
  source("entry.mjs", 'import { value } from "./dep.mjs";\nconsole.log(value);\n');
  source("dep.mjs", "export const value = 41 + 1;\n");
  source("src/installer/install.mjs", "export {};\n");
  const artifacts: Artifacts = [["entry.mjs", "bundle.mjs", true], ["src/installer/install.mjs", "hooks/runtime/install.mjs", true]];
  assert.equal(await build(artifacts, true), 0);
  assert.match(read("bundle.mjs"), /41 \+ 1/);
  assert.doesNotMatch(read("bundle.mjs"), /from "\.\/dep\.mjs"/);
  assert.equal(await build(artifacts, false), 0);
});

test("the installer manifest must exist and match, and the check reports it when it does not", async (t) => {
  const { source, runtime, build, messages } = fixture(t);
  source("src/installer/install.mjs", "export {};\n");
  const artifacts: Artifacts = [["src/installer/install.mjs", "hooks/runtime/install.mjs", true]];
  assert.equal(await build(artifacts, true), 0);
  runtime(MANIFEST, '["x.mjs"]\n');
  assert.equal(await build(artifacts, false), 1);
  assert.deepEqual(messages, [`${MANIFEST} is out of date. Run npm run build:runtime.`]);
  runtime(MANIFEST, "[]\r\n");
  assert.equal(await build(artifacts, false), 0);
});

test("a missing manifest is out of date", async (t) => {
  const { source, checkout, build, messages } = fixture(t);
  source("src/installer/install.mjs", "export {};\n");
  const artifacts: Artifacts = [["src/installer/install.mjs", "hooks/runtime/install.mjs", true]];
  assert.equal(await build(artifacts, true), 0);
  rmSync(join(checkout, MANIFEST));
  assert.equal(await build(artifacts, false), 1);
  assert.equal(messages.length, 1);
});

test("an installer bundle may not leave relative imports outside itself", async (t) => {
  const { source, build } = fixture(t);
  source("src/installer/install.mjs", 'import "./dependency.mjs";\n');
  source("src/installer/dependency.mjs", "export {};\n");
  await assert.rejects(build([["src/installer/install.mjs", "hooks/runtime/install.mjs", true, ["./dependency.mjs"]]], true),
    /Installer bundle must be self-contained: \.\/dependency\.mjs/);
});

test("the installer bundle must come from the installer entry", async (t) => {
  const { source, build } = fixture(t);
  source("other.mjs", "export {};\n");
  await assert.rejects(build([["other.mjs", "hooks/runtime/install.mjs", true]], true), /No installer bundle metadata produced/);
});

test("a build without an installer entry stops when writing, and is simply current when checking", async (t) => {
  const { source, build } = fixture(t);
  source("a.mjs", "x\n");
  await assert.rejects(build([["a.mjs", "a-out.mjs"]], true), /Installer dependency manifest was not generated/);
  assert.equal(await build([["a.mjs", "a-out.mjs"]], false), 0);
});

test("the generated runtime files in this checkout are current", async () => {
  const compiledRoot = new URL("../../.typescript-build/", import.meta.url);
  const checkoutRoot = new URL("../../dist/", import.meta.url);
  assert.equal(await buildRuntime({ compiledRoot, checkoutRoot, write: false }), 0);
});
