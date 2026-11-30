import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanupAfterFailure, errorText, withCleanup } from "../../hooks/runtime/value.mjs";

test("cleanup preserves the operation error and reports cleanup failure after it", () => {
  const operation = new Error("copy failed");
  const cleanup = new Error("remove failed");

  assert.throws(() => withCleanup("/tmp/stage", () => { throw operation; }, () => { throw cleanup; }), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [operation, cleanup]);
    assert.match(error.message, /\/tmp\/stage/);
    return true;
  });
});

test("cleanup success preserves the original operation error", () => {
  const operation = new Error("rename failed");
  let cleaned = false;

  assert.throws(() => withCleanup("pending record", () => { throw operation; }, () => { cleaned = true; }),
    (error) => error === operation);
  assert.equal(cleaned, true);
});

test("cleanup returns successful operation values and preserves thrown undefined", () => {
  let cleaned = 0;
  assert.equal(withCleanup("stage", () => 42, () => { cleaned++; }), 42);
  assert.equal(cleaned, 1);
  assert.throws(() => withCleanup("stage", () => { throw undefined; }, () => { cleaned++; }), (error) => error === undefined);
  assert.equal(cleaned, 2);
});

test("cleanup helper callback types reject asynchronous work", () => {
  if (false) {
    // @ts-expect-error cleanup callbacks must complete synchronously
    withCleanup("stage", () => 1, async () => {});
    // @ts-expect-error operation callbacks must complete synchronously
    withCleanup("stage", async () => 1, () => {});
    // @ts-expect-error failure cleanup callbacks must complete synchronously
    cleanupAfterFailure(new Error("failed"), "stage", async () => {});
    // @ts-expect-error union callbacks with an asynchronous branch are not synchronous
    withCleanup("stage", () => 1, () => Math.random() ? undefined : Promise.resolve());
  }
});

test("errorText includes bounded nested diagnostics without stacks or credentials", () => {
  const error = new AggregateError([
    new Error("publish failed for https://user:secret@example.invalid/repo?token=hidden"),
    new Error("restore failed"),
  ], "publication and restoration failed", { cause: new Error("backup failed") });

  const text = errorText(error);
  assert.match(text, /publication and restoration failed/);
  assert.match(text, /publish failed/);
  assert.match(text, /restore failed/);
  assert.match(text, /backup failed/);
  assert.match(text, /https:\/\/\[redacted\]@example\.invalid\/repo\?token=\[redacted\]/);
  assert.doesNotMatch(text, /secret|hidden|stack/i);
});

test("errorText limits nested diagnostic depth", () => {
  const error = new Error("level 1", { cause: new Error("level 2", {
    cause: new Error("level 3", { cause: new Error("level 4", { cause: new Error("level 5") }) }),
  }) });

  const text = errorText(error);
  assert.match(text, /level 1/);
  assert.match(text, /level 4/);
  assert.doesNotMatch(text, /level 5/);
});
