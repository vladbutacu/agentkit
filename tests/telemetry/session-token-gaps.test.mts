import assert from "node:assert/strict";
import { test } from "node:test";

type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem?(key: string): void };
type Token = {
  expireSettings(doc: Pick<Document, "getElementById">): void;
  cacheDashboardBearer(token: unknown, storage?: Storage): boolean;
  rememberDashboardBrowser(credential: unknown): void;
  forgetDashboardBrowser(): void;
  exchangeDashboardCredential(location: unknown, history: unknown, fetch: unknown, storage?: Storage): Promise<string | undefined>;
};
// Loaded by URL so the type checker does not pull the untyped browser module into the build.
const token = await import(new URL("../../hooks/telemetry/session-token.js", import.meta.url).href) as Token;

const bearer = "a".repeat(64);
const other = "b".repeat(64);
const launch = "c".repeat(64);
const sessionKey = "agentkit-control-session";
const rememberedKey = "agentkit-control-remembered-browser";

function memory(initial: Record<string, string> = {}): Storage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); }, removeItem: key => { data.delete(key); } };
}

/** Installs a stand-in for window.localStorage (or a throwing one) for one test. */
const withLocal = <T,>(local: unknown, run: () => Promise<T> | T) => withStorage("localStorage", local, run);
async function withStorage<T>(name: string, local: unknown, run: () => Promise<T> | T) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, get: () => { if (local === "throws") throw new Error("denied"); return local; } });
  try { return await run(); } finally {
    if (saved) Object.defineProperty(globalThis, "localStorage", saved); else delete (globalThis as Record<string, unknown>)[name];
  }
}

const here = (hash = "") => ({ hash, href: "http://127.0.0.1:1/", pathname: "/", search: "" });
const history = () => { const calls: unknown[][] = []; return { calls, state: null, replaceState: (...args: unknown[]) => { calls.push(args); } }; };
const reply = (status: number, body: unknown = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test("cacheDashboardBearer stores a valid bearer and reports whether it stuck", async () => {
  const storage = memory();
  assert.equal(token.cacheDashboardBearer(bearer, storage), true);
  assert.equal(storage.data.get(sessionKey), bearer);
  await withStorage("sessionStorage", undefined, () => assert.equal(token.cacheDashboardBearer(bearer), false));
  assert.throws(() => token.cacheDashboardBearer("short", storage), /could not authenticate/);
  assert.throws(() => token.cacheDashboardBearer(7, storage), /could not authenticate/);
  const refusing = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  assert.equal(token.cacheDashboardBearer(bearer, refusing), false);
  const throwingRead = { getItem: () => { throw new Error("blocked"); }, setItem: () => {} };
  assert.equal(token.cacheDashboardBearer(bearer, throwingRead), false);
});

test("remembering this browser needs a valid credential and storage that keeps it", async () => {
  const local = memory();
  await withLocal(local, () => {
    token.rememberDashboardBrowser(bearer);
    assert.equal(local.data.get(rememberedKey), bearer);
    assert.throws(() => token.rememberDashboardBrowser("nope"), /valid browser credential/);
    assert.throws(() => token.rememberDashboardBrowser(undefined), /valid browser credential/);
    token.forgetDashboardBrowser();
    assert.equal(local.data.has(rememberedKey), false);
  });
  await withLocal(undefined, () => {
    assert.throws(() => token.rememberDashboardBrowser(bearer), /could not save access/);
    token.forgetDashboardBrowser();
  });
  await withLocal("throws", () => {
    assert.throws(() => token.rememberDashboardBrowser(bearer), /could not save access/);
    token.forgetDashboardBrowser();
  });
  await withLocal({ getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("blocked"); } }, () => {
    assert.throws(() => token.rememberDashboardBrowser(bearer), /could not save access/);
    token.forgetDashboardBrowser();
  });
});

test("without a launch link the stored bearer is reused when this browser was never remembered", async () => {
  await withLocal(memory(), async () => {
    const fetch = async () => { throw new Error("no request expected"); };
    assert.equal(await token.exchangeDashboardCredential(here(), history(), fetch, memory({ [sessionKey]: bearer })), bearer);
    assert.equal(await token.exchangeDashboardCredential(here(), history(), fetch, memory()), undefined);
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => {} };
    assert.equal(await token.exchangeDashboardCredential(here(), history(), fetch, broken), undefined);
  });
});

test("a remembered browser keeps its bearer while Control still accepts it, and resumes when it does not", async () => {
  const local = memory({ [rememberedKey]: other });
  await withLocal(local, async () => {
    const paths: string[] = [];
    const accept = async (url: URL) => { paths.push(url.pathname); return reply(200); };
    assert.equal(await token.exchangeDashboardCredential(here(), history(), accept, memory({ [sessionKey]: bearer })), bearer);
    // A server error that is not an auth refusal also keeps the bearer.
    const failing = async () => reply(500);
    assert.equal(await token.exchangeDashboardCredential(here(), history(), failing, memory({ [sessionKey]: bearer })), bearer);
    assert.deepEqual(paths, ["/api/session/remember"]);

    const sent: { path: string; body?: string }[] = [];
    const resume = async (url: URL, init?: { body?: string }) => {
      sent.push({ path: url.pathname, body: init?.body });
      return url.pathname === "/api/session/remember" ? reply(403) : reply(200, { token: other });
    };
    const storage = memory({ [sessionKey]: bearer });
    assert.equal(await token.exchangeDashboardCredential(here(), history(), resume, storage), other);
    assert.deepEqual(sent.map(call => call.path), ["/api/session/remember", "/api/session/resume"]);
    assert.equal(JSON.parse(sent[1]?.body ?? "{}").credential, other);
    assert.equal(storage.data.get(sessionKey), other);

    // No bearer yet: resume directly.
    assert.equal(await token.exchangeDashboardCredential(here(), history(), async () => reply(200, { token: other }), memory()), other);
  });
});

test("a revoked remembered browser is forgotten, and other resume failures say what to do", async () => {
  const local = memory({ [rememberedKey]: other });
  await withLocal(local, async () => {
    assert.equal(await token.exchangeDashboardCredential(here(), history(), async () => reply(401), memory()), undefined);
    assert.equal(local.data.has(rememberedKey), false);
    local.data.set(rememberedKey, other);
    await assert.rejects(token.exchangeDashboardCredential(here(), history(), async () => reply(500), memory()), /Could not resume browser access/);
  });
});

test("a launch link is exchanged once and its fragment removed from the address", async () => {
  await withLocal(memory(), async () => {
    const past = history();
    const requests: { path: string; body?: string; method?: string }[] = [];
    const fetch = async (url: URL, init?: { body?: string; method?: string }) => { requests.push({ path: url.pathname, ...init }); return reply(200, { token: bearer }); };
    const storage = memory();
    assert.equal(await token.exchangeDashboardCredential(here(`#launch-${launch}`), past, fetch, storage), bearer);
    assert.deepEqual(past.calls[0], [null, "", "/"]);
    assert.equal(JSON.parse(requests[0]?.body ?? "{}").credential, launch);
    assert.equal(storage.data.get(sessionKey), bearer);

    for (const body of [null, {}, { token: "short" }, { token: 4 }]) {
      await assert.rejects(token.exchangeDashboardCredential(here(`#launch-${launch}`), history(), async () => reply(200, body), memory()), /could not authenticate this launch/);
    }
  });
});

test("an expired launch link falls back to the remembered session only on a 401", async () => {
  const local = memory({ [rememberedKey]: other });
  await withLocal(local, async () => {
    const calls: string[] = [];
    const fetch = async (url: URL) => {
      calls.push(url.pathname);
      return url.pathname === "/api/session/exchange" ? reply(401) : reply(200, { token: other });
    };
    assert.equal(await token.exchangeDashboardCredential(here(`#launch-${launch}`), history(), fetch, memory()), other);
    assert.deepEqual(calls, ["/api/session/exchange", "/api/session/resume"]);
    await assert.rejects(token.exchangeDashboardCredential(here(`#launch-${launch}`), history(), async () => reply(500), memory()), /launch link expired/);
    await withLocal(memory(), async () => {
      await assert.rejects(token.exchangeDashboardCredential(here(`#launch-${launch}`), history(), async () => reply(401), memory()), /launch link expired/);
    });
  });
});

test("expiry leaves pages without settings alone", () => {
  assert.doesNotThrow(() => token.expireSettings({ getElementById: () => null }));
});
