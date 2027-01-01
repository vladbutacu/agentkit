import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { readDelegations } from "../../hooks/telemetry/delegation.mts";

const shellFixture = { skip: process.platform === "win32" && "Uses a POSIX shell stand-in for Pi" };

test("Pi launcher preserves CLI streams, restrictions and status when recording fails", shellFixture, t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-pi-launch-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "pi"), '#!/bin/sh\nprintf "%s\\n" "$@"\nprintf "error stream" >&2\nexit 23\n', { mode: 0o755 });
  const launcher = fileURLToPath(new URL("../../hooks/pi/delegate.mts", import.meta.url));
  const result = spawnSync(process.execPath, [launcher, "--", "--no-tools", "--no-extensions", "--model", "splash/qwen4-pi", "private prompt"], {
    encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH, XDG_STATE_HOME: join(dir, "missing", "state"),
      AGENTKIT_TELEMETRY: "1" },
  });
  assert.equal(result.status, 23);
  assert.equal(result.stderr, "error stream");
  assert.match(result.stdout, /--no-tools\n--no-extensions\n--model\nsplash\/qwen4-pi\nprivate prompt\n$/);
  const runs = readDelegations({}, join(dir, "missing", "state", "agentkit", "telemetry"));
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.outcome, "failure");
  assert.ok(!JSON.stringify(runs).includes("private prompt"));
  const blocked = join(dir, "blocked");
  writeFileSync(blocked, "not a directory");
  const failed = spawnSync(process.execPath, [launcher, "--", "--no-tools", "task"], {
    encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH, XDG_STATE_HOME: blocked, AGENTKIT_TELEMETRY: "1" },
  });
  assert.equal(failed.status, 23);
  assert.equal(failed.stderr, "error stream");
  assert.match(failed.stdout, /--no-tools\ntask\n$/);
});

test("disabled recording leaves Pi arguments untouched and creates no state", shellFixture, t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-pi-disabled-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "pi"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
  const launcher = fileURLToPath(new URL("../../hooks/pi/delegate.mts", import.meta.url));
  const state = join(dir, "state");
  const result = spawnSync(process.execPath, [launcher, "--", "--no-tools", "task"], {
    encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH, XDG_STATE_HOME: state, AGENTKIT_TELEMETRY: "0" },
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "--no-tools\ntask\n");
  assert.equal(existsSync(state), false);
});

test("a killed Pi remains incomplete and returns the signal status", shellFixture, t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-pi-killed-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "pi"), '#!/bin/sh\nkill -KILL $$\n', { mode: 0o755 });
  const launcher = fileURLToPath(new URL("../../hooks/pi/delegate.mts", import.meta.url));
  const result = spawnSync(process.execPath, [launcher, "--", "--no-tools"], {
    encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH,
      XDG_STATE_HOME: join(dir, "state"), AGENTKIT_TELEMETRY: "1" },
  });
  assert.equal(result.status, 137);
  const runs = readDelegations({}, join(dir, "state", "agentkit", "telemetry"));
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.outcome, undefined);
  assert.equal(runs[0]?.durationMs, undefined);
});

test("a missing Pi executable records one failure", t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-pi-missing-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const launcher = fileURLToPath(new URL("../../hooks/pi/delegate.mts", import.meta.url));
  const result = spawnSync(process.execPath, [launcher, "--", "--no-tools"], {
    encoding: "utf8", env: { ...process.env, PATH: dir, XDG_STATE_HOME: join(dir, "state"), AGENTKIT_TELEMETRY: "1" },
  });
  assert.equal(result.status, 127);
  const runs = readDelegations({}, join(dir, "state", "agentkit", "telemetry"));
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.outcome, "failure");
});

test("Pi handled signals leave attempts incomplete", shellFixture, t => {
  const dir = mkdtempSync(join(tmpdir(), "agentkit-pi-handled-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const launcher = fileURLToPath(new URL("../../hooks/pi/delegate.mts", import.meta.url));
  for (const code of [129, 130, 143]) {
    writeFileSync(join(dir, "pi"), `#!/bin/sh\nexit ${code}\n`, { mode: 0o755 });
    const state = join(dir, String(code));
    const result = spawnSync(process.execPath, [launcher, "--", "--no-tools"], {
      encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH,
        XDG_STATE_HOME: state, AGENTKIT_TELEMETRY: "1" },
    });
    assert.equal(result.status, code);
    const runs = readDelegations({}, join(state, "agentkit", "telemetry"));
    assert.equal(runs.length, 1);
    assert.equal(runs[0]?.outcome, undefined);
  }
});
