import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import {
  clean, configDir, expandHome, home, isProperty, localDate, locate, matchingFiles, properties, errorMessage, stateDir,
} from "../../features/obsidian/scripts/vault.mts";

const KEYS = ["HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME"] as const;

/** Runs `action` with the given environment, restoring the real one afterwards. */
function withEnv<T>(values: Partial<Record<(typeof KEYS)[number], string>>, action: () => T): T {
  const saved = KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of KEYS) delete process.env[key];
  Object.assign(process.env, values);
  try {
    return action();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function folder(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), "agentkit vault core "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test("home and state folders follow the environment and fall back to the user's home", (t) => {
  const root = folder(t);
  withEnv({ HOME: root }, () => {
    assert.equal(home(), root);
    assert.equal(configDir(), join(root, ".config"));
    assert.equal(stateDir(), join(root, ".local", "state", "agentkit", "vault"));
  });
  withEnv({ HOME: root, XDG_CONFIG_HOME: join(root, "c"), XDG_STATE_HOME: join(root, "s") }, () => {
    assert.equal(configDir(), join(root, "c"));
    assert.equal(stateDir(), join(root, "s", "agentkit", "vault"));
  });
  withEnv({}, () => assert.equal(home(), homedir()));
});

test("a tilde expands to the home folder only at the start of a path", (t) => {
  const root = folder(t);
  withEnv({ HOME: root }, () => {
    assert.equal(expandHome("~"), root);
    assert.equal(expandHome("~/notes"), join(root, "notes"));
    assert.equal(expandHome("~\\notes"), join(root, "notes"));
    assert.equal(expandHome("~other/notes"), "~other/notes");
    assert.equal(expandHome("/abs"), "/abs");
  });
});

test("the vault is found from the local notes or the default folder, and only when it has both marker files", (t) => {
  const root = folder(t);
  const make = (vault: string, { obsidian = true, rules = true } = {}) => {
    mkdirSync(vault, { recursive: true });
    if (obsidian) mkdirSync(join(vault, ".obsidian"));
    if (rules) writeFileSync(join(vault, "AGENTS.md"), "# Rules\n");
  };
  const notes = join(root, "config", "agentkit", "AGENTS.local.md");
  const env = { HOME: root, XDG_CONFIG_HOME: join(root, "config") };
  withEnv(env, () => assert.equal(locate(), undefined));
  make(join(root, "knowledge"));
  withEnv(env, () => assert.equal(locate(), join(root, "knowledge")));
  mkdirSync(join(root, "config", "agentkit"), { recursive: true });
  writeFileSync(notes, "Nothing named here.\n");
  withEnv(env, () => assert.equal(locate(), join(root, "knowledge")));
  make(join(root, "elsewhere"));
  writeFileSync(notes, `Knowledge vault: ${join(root, "elsewhere")}  \r\n`);
  withEnv(env, () => assert.equal(locate(), join(root, "elsewhere")));
  writeFileSync(notes, "Knowledge vault: ~/tilde\n");
  make(join(root, "tilde"));
  withEnv(env, () => assert.equal(locate(), join(root, "tilde")));
  make(join(root, "no-marker"), { obsidian: false });
  writeFileSync(notes, `Knowledge vault: ${join(root, "no-marker")}\n`);
  withEnv(env, () => assert.equal(locate(), undefined));
  make(join(root, "no-rules"), { rules: false });
  writeFileSync(notes, `Knowledge vault: ${join(root, "no-rules")}\n`);
  withEnv(env, () => assert.equal(locate(), undefined));
});

test("clean strips quotes and wiki-link brackets, and errorMessage prints an error or any other thrown value", () => {
  assert.equal(errorMessage(new Error("boom")), "boom");
  assert.equal(errorMessage("plain"), "plain");
  assert.equal(clean(` "'[[Note]]'" `), "Note");
});

test("properties reads scalar, inline-list, empty and block-list values from the head of a note", (t) => {
  const root = folder(t);
  const write = (name: string, text: string) => {
    const path = join(root, name);
    writeFileSync(path, text);
    return path;
  };
  const read = (path: string) => ({ ...properties(path) });
  assert.deepEqual(read(write("a.md", [
    "---", "title: \"[[Quoted]]\"", "tags: [a, , 'b']", "empty:", "list:", "  - one", "  - [[Two]]", "ignored line",
    "  - orphan item", "---", "Body"].join("\r\n"))), {
    title: ["Quoted"], tags: ["a", "b"], empty: [], list: ["one", "Two", "orphan item"],
  });
  assert.deepEqual(read(write("b.md", "No frontmatter\n")), {});
  assert.deepEqual(read(write("c.md", "---\nnever: closed\n")), {});
  assert.deepEqual(read(write("d.md", "---\n  - lonely item\nkey: v\n---\n")), { key: ["v"] });
  assert.deepEqual(Object.getPrototypeOf(properties(write("e.md", ""))), null);
});

test("matching files tolerate a missing folder, and property checks need exactly one equal value", (t) => {
  const root = folder(t);
  assert.deepEqual(matchingFiles(join(root, "absent"), "*.md"), []);
  writeFileSync(join(root, "x.md"), "");
  assert.deepEqual(matchingFiles(root, "*.md"), [join(root, "x.md")]);
  assert.equal(isProperty({ a: ["1"] }, "a", "1"), true);
  assert.equal(isProperty({ a: ["1", "2"] }, "a", "1"), false);
  assert.equal(isProperty({ a: ["2"] }, "a", "1"), false);
  assert.equal(isProperty({}, "a", "1"), false);
});

test("local dates are zero padded and default to today", () => {
  assert.equal(localDate(new Date(2026, 0, 5)), "2026-01-05");
  assert.match(localDate(), /^\d{4}-\d{2}-\d{2}$/);
});
