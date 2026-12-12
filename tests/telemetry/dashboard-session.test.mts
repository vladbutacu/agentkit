import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createDashboardSessions } from "../../hooks/telemetry/dashboard-session.mts";

const origin = "http://127.0.0.1:43761";
const posix = process.platform !== "win32";
type Reply = Awaited<ReturnType<ReturnType<typeof createDashboardSessions>["authorize"]>>;

function folder(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "agentkit sessions "));
  if (posix) chmodSync(directory, 0o700);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function setup(t: TestContext, { persistent = true, directory = folder(t) as string | null } = {}) {
  let clock = 1_000;
  const sessions = createDashboardSessions(persistent, directory ?? undefined, () => clock);
  const call = (method: string, path: string, { from = origin as string | null, token, body }: { from?: string | null; token?: string; body?: unknown } = {}): Promise<Reply> =>
    sessions.authorize({ method, headers: { ...(from === null ? {} : { origin: from }), ...(token ? { authorization: `Bearer ${token}` } : {}) } } as IncomingMessage,
      path, origin, async () => body);
  const signIn = async () => {
    const reply = await call("POST", "/api/session/exchange", { body: { credential: sessions.createLaunchCredential() } });
    assert.equal(reply?.status, 200);
    return (reply!.body as { token: string }).token;
  };
  return { sessions, call, signIn, directory, advance: (ms: number) => { clock += ms; } };
}

test("the one-shot dashboard accepts only its own bearer token and issues no launch credentials", (t) => {
  const { sessions, call } = setup(t, { persistent: false });
  assert.throws(() => sessions.createLaunchCredential(), /only in service mode/);
  const token = sessions.launchFragment();
  assert.match(token, /^[a-f0-9]{64}$/);
  return Promise.all([
    call("GET", "/api/settings", { token }).then((reply) => assert.equal(reply, undefined)),
    call("GET", "/api/settings").then((reply) => assert.equal(reply?.status, 403)),
    call("GET", "/api/settings", { token: "0".repeat(64) }).then((reply) => assert.equal(reply?.status, 403)),
  ]);
});

test("a launch credential works once, only from the dashboard's origin, and only while fresh", async (t) => {
  const { sessions, call, advance } = setup(t);
  assert.match(sessions.launchFragment(), /^launch-[a-f0-9]{64}$/);
  const exchange = (credential: unknown, from?: string | null) => call("POST", "/api/session/exchange", { body: { credential }, from });
  assert.equal((await exchange(sessions.createLaunchCredential(), "https://example.invalid"))?.status, 403);
  const own = sessions.createLaunchCredential();
  assert.equal((await call("POST", "/api/session/exchange", { body: { credential: own }, from: null }))?.status, 403);
  for (const body of [undefined, null, "x", { credential: 1 }, { credential: "short" }, { credential: "A".repeat(64) }, { other: "a".repeat(64) },
    { credential: "a".repeat(64), extra: 1 }, {}]) {
    assert.equal((await call("POST", "/api/session/exchange", { body }))?.status, 401, JSON.stringify(body));
  }
  assert.equal((await exchange(own))?.status, 200);
  assert.equal((await exchange(own))?.status, 401);
  const stale = sessions.createLaunchCredential();
  advance(60_001);
  assert.equal((await exchange(stale))?.status, 401);
  assert.equal((await exchange("f".repeat(64)))?.status, 401);
});

test("only the newest 256 launch credentials and bearer sessions are kept, and expired ones are dropped", async (t) => {
  const { sessions, call, advance, signIn } = setup(t);
  const first = sessions.createLaunchCredential();
  for (let index = 0; index < 256; index++) sessions.createLaunchCredential();
  assert.equal((await call("POST", "/api/session/exchange", { body: { credential: first } }))?.status, 401);
  const tokens = [await signIn()];
  for (let index = 0; index < 256; index++) tokens.push(await signIn());
  assert.equal((await call("GET", "/api/anything", { token: tokens[0] }))?.status, 403);
  assert.equal(await call("GET", "/api/anything", { token: tokens.at(-1) }), undefined);
  advance(12 * 60 * 60_000 + 1);
  assert.equal((await call("GET", "/api/anything", { token: tokens.at(-1) }))?.status, 403);
  const fresh = await signIn();
  assert.equal(await call("GET", "/api/anything", { token: fresh }), undefined);
  advance(60_001);
  assert.ok(sessions.createLaunchCredential());
});

test("bearer tokens must be 64 lowercase hex digits and known", async (t) => {
  const { call, signIn } = setup(t);
  const token = await signIn();
  for (const bad of ["short", token.toUpperCase(), `${token}0`, "0".repeat(64)]) {
    assert.equal((await call("GET", "/api/anything", { token: bad }))?.status, 403, bad);
  }
  assert.equal(await call("GET", "/api/anything", { token }), undefined);
  assert.equal(await call("PUT", "/api/session/remember", { token }), undefined);
  assert.equal(await call("GET", "/api/session/other", { token }), undefined);
});

test("a browser can be remembered, resumed from its secret, forgotten and refused after that", { skip: !posix && "private modes do not exist on Windows" }, async (t) => {
  const { call, signIn, directory } = setup(t);
  const token = await signIn();
  assert.deepEqual((await call("GET", "/api/session/remember", { token }))?.body, { remembered: false });
  assert.equal((await call("POST", "/api/session/remember", { token, from: "https://example.invalid" }))?.status, 403);
  assert.equal((await call("DELETE", "/api/session/remember", { token, from: null }))?.status, 403);
  const remembered = await call("POST", "/api/session/remember", { token });
  const secret = (remembered!.body as { credential: string }).credential;
  assert.match(secret, /^[a-f0-9]{64}$/);
  assert.equal(readFileSync(join(directory!, "browser-trust.json"), "utf8").includes(secret), false);
  assert.deepEqual((await call("GET", "/api/session/remember", { token }))?.body, { remembered: true });

  const resume = (body: unknown) => call("POST", "/api/session/resume", { body });
  assert.equal((await call("POST", "/api/session/resume", { body: { credential: secret }, from: "https://example.invalid" }))?.status, 403);
  assert.equal((await resume({ credential: "short" }))?.status, 401);
  assert.equal((await resume({ credential: "0".repeat(64) }))?.status, 401);
  const resumed = await resume({ credential: secret });
  assert.equal(resumed?.status, 200);
  const resumedToken = (resumed!.body as { token: string }).token;
  assert.equal(await call("GET", "/api/anything", { token: resumedToken }), undefined);

  const other = await call("POST", "/api/session/remember", { token: resumedToken });
  assert.equal(other?.status, 200);
  assert.equal((await resume({ credential: secret }))?.status, 401, "the old secret stops working");
  assert.equal((await call("GET", "/api/anything", { token }))?.status, 403, "other remembered sessions are revoked");

  const forgotten = await call("DELETE", "/api/session/remember", { token: resumedToken });
  assert.equal(forgotten?.status, 200);
  assert.equal((await call("GET", "/api/anything", { token: resumedToken }))?.status, 403);
  assert.equal((await resume({ credential: (other!.body as { credential: string }).credential }))?.status, 401);
  const again = await call("DELETE", "/api/session/remember", { token: (forgotten!.body as { token: string }).token });
  assert.equal(again?.status, 200);
});

test("without a folder for remembered browsers the feature reports itself unavailable", async (t) => {
  const { call, signIn } = setup(t, { directory: null });
  const token = await signIn();
  for (const method of ["GET", "POST", "DELETE"]) assert.equal((await call(method, "/api/session/remember", { token }))?.status, 409, method);
  assert.equal((await call("POST", "/api/session/resume", { body: { credential: "a".repeat(64) } }))?.status, 409);
});

test("damaged remembered-browser state is reported as unavailable and never trusted", { skip: !posix && "private modes do not exist on Windows" }, async (t) => {
  const { call, signIn, directory } = setup(t);
  const token = await signIn();
  const trust = join(directory!, "browser-trust.json");
  const credential = "a".repeat(64);
  const states: Array<[string, () => void]> = [
    ["not JSON", () => writeFileSync(trust, "{nope", { mode: 0o600 })],
    ["JSON null", () => writeFileSync(trust, "null", { mode: 0o600 })],
    ["no digest", () => writeFileSync(trust, "{}", { mode: 0o600 })],
    ["wrong digest type", () => writeFileSync(trust, JSON.stringify({ digest: 5 }), { mode: 0o600 })],
    ["bad digest", () => writeFileSync(trust, JSON.stringify({ digest: "xyz" }), { mode: 0o600 })],
    ["too large", () => writeFileSync(trust, JSON.stringify({ digest: "a".repeat(64), pad: "x".repeat(200) }), { mode: 0o600 })],
    ["shared with others", () => { writeFileSync(trust, JSON.stringify({ digest: "a".repeat(64) })); chmodSync(trust, 0o644); }],
    ["a directory", () => mkdirSync(trust)],
  ];
  for (const [name, make] of states) {
    rmSync(trust, { recursive: true, force: true });
    make();
    assert.equal((await call("GET", "/api/session/remember", { token }))?.status, 409, name);
    assert.equal((await call("POST", "/api/session/resume", { body: { credential } }))?.status, 409, name);
  }
  rmSync(trust, { recursive: true, force: true });
  chmodSync(directory!, 0o755);
  assert.equal((await call("GET", "/api/session/remember", { token }))?.status, 409);
  assert.equal((await call("POST", "/api/session/resume", { body: { credential } }))?.status, 409);
  chmodSync(directory!, 0o700);
});
