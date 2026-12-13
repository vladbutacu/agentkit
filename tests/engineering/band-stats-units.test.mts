import assert from "node:assert/strict";
import test from "node:test";
import { statsColumns } from "../../hooks/band/stats.mts";

const value = (columns: ReturnType<typeof statsColumns>, key: string) => columns.find((column) => column.key === key)?.value;

test("every measurement shows Unavailable until it is a real number", () => {
  for (const column of statsColumns()) assert.equal(column.value, "Unavailable", column.key);
  const bad = statsColumns({ cost: -1, tokens: Number.NaN, turns: Infinity, busyMs: -5, reused: 1.5, created: 2 });
  for (const column of bad) assert.equal(column.value, "Unavailable", column.key);
});

test("cost, tokens, turns and tests are formatted for reading", () => {
  const columns = statsColumns({ cost: 1.239, tokens: 1_234_567, turns: 4, tests: "12 passed" });
  assert.equal(value(columns, "cost"), "$1.24");
  assert.equal(value(columns, "tokens"), "1.2m");
  assert.equal(value(columns, "turns"), "4");
  assert.equal(value(columns, "tests"), "12 passed");
  assert.equal(value(statsColumns({ tokens: 950 }), "tokens"), "950");
  assert.equal(value(statsColumns({ cost: 0 }), "cost"), "$0.00");
});

test("agent time reads in seconds, minutes or hours", () => {
  const time = (busyMs: number) => value(statsColumns({ busyMs }), "time");
  assert.equal(time(0), "0s");
  assert.equal(time(59_999), "59s");
  assert.equal(time(61_000), "1m 1s");
  assert.equal(time(3_600_000), "1h 0m");
  assert.equal(time(7_380_000), "2h 3m");
});

test("reuse is the share of reused work, and unknown when nothing was measured", () => {
  const reuse = (reused?: number, created?: number) => value(statsColumns({ reused, created }), "reuse");
  assert.equal(reuse(3, 1), "75%");
  assert.equal(reuse(0, 4), "0%");
  assert.equal(reuse(4, 0), "100%");
  assert.equal(reuse(0, 0), "Unavailable");
  assert.equal(reuse(-1, 2), "Unavailable");
  assert.equal(reuse(2, -1), "Unavailable");
  assert.equal(reuse(1, undefined), "Unavailable");
  assert.equal(reuse(undefined, 1), "Unavailable");
});
