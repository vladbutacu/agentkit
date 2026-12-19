import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

test("ChatGPT skills are independent, fail on source drift and preserve existing destinations", t => {
  const temp = mkdtempSync(join(tmpdir(), "chatgpt-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const out = join(temp, "skills-export");
  const run = () => spawnSync(process.execPath, [resolve("src/distribution/chatgpt.mts"), out], { cwd: temp, encoding: "utf8" });
  for (const router of ["inquiry", "design", "writing"]) {
    const dir = join("skills", router, "references");
    cpSync(dir, join(temp, dir), { recursive: true });
  }
  const script = resolve("src/distribution/chatgpt.mts");
  assert.match(spawnSync(process.execPath, [script], { encoding: "utf8" }).stderr, /Usage/);
  const failure = join(temp, "write-error.mjs");
  writeFileSync(failure, `import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    fs.writeFileSync = () => { throw new Error('disk full'); };
    syncBuiltinESMExports();`);
  assert.match(spawnSync(process.execPath, ["--import", "./write-error.mjs", script, out],
    { cwd: temp, encoding: "utf8" }).stderr, /disk full/);
  rmSync(failure);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(readdirSync(out).sort(), ["architecture-review", "brainstorming", "data-analysis", "implementation-planning", "research", "ticket-generation", "writing"]);
  for (const name of readdirSync(out)) {
    const text = readFileSync(join(out, name, "SKILL.md"), "utf8");
    assert.ok(text.startsWith("---\nname: " + name + "\ndescription: "));
    assert.doesNotMatch(text, /\.md\b|\.mjs|\.scratch|subagent|blind-reviewer|\]\(/);
    assert.ok(text.length > 420);
  }
  assert.equal(run().status, 1);
  assert.equal(readdirSync(out).length, 7);
  rmSync(out, { recursive: true });
  writeFileSync(join(temp, "skills/writing/references/prose.md"), "changed");
  assert.match(run().stderr, /prose.md/);
  writeFileSync(join(temp, "skills/writing/references/prose.md"), "# Prose\nsee other.md\nIf a draft feels generic");
  assert.match(run().stderr, /Local dependency/);
  assert.deepEqual(readdirSync(temp), ["skills"]);
});
