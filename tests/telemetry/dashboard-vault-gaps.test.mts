import assert from "node:assert/strict";
import { mock, test } from "node:test";

type Handler = (event?: unknown) => unknown;
class Element {
  textContent = "";
  hidden = false;
  disabled = false;
  value = "";
  open = false;
  focused = false;
  readonly classes = new Set<string>();
  readonly listeners = new Map<string, Handler>();
  readonly classList = { toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); } };
  showModal() { this.open = true; }
  close() { this.open = false; void this.listeners.get("close")?.(); }
  focus() { this.focused = true; }
}
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

type Api = (path: string, guard: (value: unknown) => boolean, init?: { body?: string }) => Promise<unknown>;
type Review = (choice: unknown) => void;

async function harness(api: Api, duringRefresh: () => void = () => {}) {
  const elements = new Map<string, Element>();
  const el = (id: string) => elements.get(id) ?? elements.set(id, new Element()).get(id)!;
  const document = { activeElement: undefined as unknown };
  let refreshed = 0;
  const { startVaultControls } = await import(new URL("../../hooks/telemetry/dashboard-vault.js", import.meta.url).href) as {
    startVaultControls(context: Record<string, unknown>): Review };
  const review = startVaultControls({
    api, byId: el, write: (id: string, value: string) => { el(id).textContent = value; }, button: el, select: el, dialog: el, document,
    listen: (target: Element, event: string, handler: Handler) => { target.listeners.set(event, handler); },
    refreshInventory: async () => { refreshed++; el("inventory-notice").textContent = ""; duringRefresh(); },
  });
  return { review, el, document, refreshed: () => refreshed, text: (id: string) => el(id).textContent };
}

const plan = (choice: unknown, extra: Record<string, unknown> = {}) => ({ id: "p1", revision: "r1", choice, expiresAt: Date.now() + 60_000, ...extra });

test("the review names each kind of change and describes its effect", async () => {
  const cases: [Record<string, unknown>, RegExp, RegExp][] = [
    [{ tool: "codex", enabled: true }, /^Enable Vault for /, /Vault: enabled/],
    [{ tool: "codex", enabled: false }, /^Disable Vault for /, /Vault: disabled/],
    [{ tool: "pi", action: "delivery", value: "native" }, /^Use the native plugin for /, /Use the native plugin\./],
    [{ tool: "pi", action: "delivery", value: "links" }, /^Link skills for /, /Link Agentkit skills\./],
    [{ tool: "pi", action: "install" }, /^Install Agentkit for /, /Adds the Agentkit integration\./],
    [{ tool: "pi", action: "repair" }, /^Repair Agentkit for /, /Restores Agentkit's managed integration\./],
    [{ tool: "pi", action: "remove" }, /^Remove Agentkit from /, /Removes Agentkit's managed plugin and skills/],
    [{ tool: "codex", enabled: true, dream: "none" }, /^Enable/, /Nightly dream: stopped/],
    [{ tool: "codex", enabled: true, dream: "codex" }, /^Enable/, /Nightly dream: run with Codex/],
    [{ tool: "codex", enabled: true, dream: "claude" }, /^Enable/, /Nightly dream: run with Claude Code/],
  ];
  for (const [choice, title, effect] of cases) {
    const { review, text, el } = await harness(async () => plan(choice));
    review(choice);
    await flush();
    assert.match(text("vault-review-summary"), title);
    assert.match(text("vault-review-choice"), effect);
    assert.equal(el("vault-review").open, true);
    assert.equal(el("vault-review-apply").disabled, false);
    assert.equal(el("vault-review-apply").focused, true);
  }
});

test("the review keeps non-text changes and warnings out, and tolerates a plan with no readable choice", async () => {
  const choice = { tool: "pi", action: "install" };
  const { review, text } = await harness(async () => plan({ action: "install", changes: ["Adds a link.", 4] }, { warnings: ["Restart Pi.", 7] }));
  review(choice);
  await flush();
  assert.equal(text("vault-review-choice"), "Adds the Agentkit integration. · Adds a link. Restart Pi.");
  const plain = await harness(async () => plan(null, { warnings: "not a list" }));
  plain.review(choice);
  await flush();
  assert.equal(plain.text("vault-review-choice"), "Review the selected tool and Vault setting.");
});

test("a plan that needs a dream choice shows that field and re-plans with the answer", async () => {
  const bodies: unknown[] = [];
  const api: Api = async (_path, _guard, init) => {
    const body = JSON.parse(init?.body ?? "{}");
    bodies.push(body);
    if (!body.dream) throw Object.assign(new Error("dream"), { dreamRequired: true });
    return plan(body);
  };
  const { review, el, text } = await harness(api);
  review({ tool: "codex", enabled: false });
  await flush();
  assert.equal(el("vault-dream-field").hidden, false);
  assert.match(text("inventory-notice"), /Choose what happens to the nightly dream/);
  assert.equal(el("vault-dream-choice").focused, true);
  assert.equal(el("vault-review").open, true);
  el("vault-dream-choice").value = "claude";
  el("vault-dream-preview").listeners.get("click")?.();
  await flush();
  assert.deepEqual(bodies.at(-1), { tool: "codex", enabled: false, dream: "claude" });
  assert.equal(el("vault-dream-field").hidden, true);
  assert.match(text("vault-review-choice"), /run with Claude Code/);
});

test("previewing the dream choice does nothing for a change that is not a Vault switch", async () => {
  let calls = 0;
  const { review, el } = await harness(async () => { calls++; return plan({ action: "repair" }); });
  el("vault-dream-preview").listeners.get("click")?.();
  assert.equal(calls, 0);
  review({ tool: "pi", action: "repair" });
  await flush();
  el("vault-dream-preview").listeners.get("click")?.();
  await flush();
  assert.equal(calls, 1);
});

test("a failed plan shows the reason after the refresh, with a fallback when none is readable", async () => {
  const failing = await harness(async () => { throw new Error("The tool is busy."); });
  failing.review({ tool: "pi", action: "repair" });
  await flush();
  assert.equal(failing.text("inventory-notice"), "The tool is busy.");
  assert.equal(failing.el("inventory-notice").classes.has("error"), true);
  assert.equal(failing.refreshed(), 1);
  const opaque = await harness(async () => { throw "nope"; });
  opaque.review({ tool: "pi", action: "repair" });
  await flush();
  assert.equal(opaque.text("inventory-notice"), "Could not prepare this change.");
});

test("a plan that arrives after a newer request is dropped, whether it succeeds or fails", async () => {
  const waiting: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
  const api: Api = () => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); });
  const first = { tool: "pi", action: "install" };
  const second = { tool: "pi", action: "repair" };
  const { review, el, text } = await harness(api);
  review(first);
  review(second);
  waiting[0]!.resolve(plan(first));
  await flush();
  assert.equal(el("vault-review").open, false);
  waiting[1]!.resolve(plan(second));
  await flush();
  assert.match(text("vault-review-summary"), /^Repair/);

  const stale = await harness(api);
  stale.review(first);
  stale.review(second);
  waiting[2]!.reject(new Error("old failure"));
  waiting[3]!.reject(Object.assign(new Error("dream"), { dreamRequired: true }));
  await flush();
  assert.notEqual(stale.text("inventory-notice"), "old failure");
  // A dream prompt that was overtaken is dropped as well.
  const late = await harness(api);
  late.review(first);
  late.review(second);
  waiting[5]!.resolve(plan(second));
  waiting[4]!.reject(Object.assign(new Error("dream"), { dreamRequired: true }));
  await flush();
  assert.equal(late.el("vault-dream-field").hidden, true);
});

test("a failure is not shown when a newer request starts during the refresh", async () => {
  let review: Review | undefined;
  let calls = 0;
  const h = await harness(async () => { if (calls++ === 0) throw new Error("old failure"); return new Promise(() => {}); }, () => review?.({ tool: "pi", action: "repair" }));
  review = h.review;
  review({ tool: "pi", action: "install" });
  await flush();
  assert.equal(calls, 2);
  assert.notEqual(h.text("inventory-notice"), "old failure");
});

test("applying a plan polls the job, closes the review and confirms it in the page", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const statuses = ["running", "succeeded"];
    const paths: string[] = [];
    const api: Api = async (path) => {
      paths.push(path);
      if (path === "/api/plan") return plan({ tool: "pi", action: "install" });
      if (path === "/api/apply") return { id: "job/1", status: "queued" };
      return { id: "job/1", status: statuses.shift() };
    };
    const { review, el, text } = await harness(api);
    review({ tool: "pi", action: "install" });
    await flush();
    el("vault-review-apply").listeners.get("click")?.();
    await flush();
    assert.equal(text("vault-job-status"), "Applying change…");
    mock.timers.tick(500);
    await flush();
    await flush();
    assert.ok(paths.includes("/api/jobs/job%2F1"));
    assert.equal(el("vault-review").open, false);
    assert.equal(text("inventory-notice"), "Install Agentkit for Pi: done.");
  } finally { mock.timers.reset(); }
});

test("a finished change with no summary still reports completion", async () => {
  const api: Api = async (path) => {
    if (path === "/api/plan") return plan({ tool: "pi", action: "install" });
    if (path === "/api/apply") return { id: "j", status: "queued" };
    return { id: "j", status: "succeeded" };
  };
  const { review, el, text } = await harness(api);
  review({ tool: "pi", action: "install" });
  await flush();
  el("vault-review-summary").textContent = "";
  el("vault-review-apply").listeners.get("click")?.();
  await flush();
  await flush();
  assert.equal(text("inventory-notice"), "Change completed.");
});

test("a failed job leaves the review open with its reason and a Close button", async () => {
  const api: Api = async (path) => {
    if (path === "/api/plan") return plan({ tool: "codex", enabled: true });
    if (path === "/api/apply") return { id: "j", status: "queued" };
    return { id: "j", status: "failed", outcome: "partial" };
  };
  const { review, el, text } = await harness(api);
  review({ tool: "codex", enabled: true });
  await flush();
  el("vault-review-apply").listeners.get("click")?.();
  await flush();
  await flush();
  assert.equal(text("vault-job-status"), "Vault change failed · partial.");
  assert.equal(el("vault-review-cancel").textContent, "Close");
  el("vault-review-cancel").listeners.get("click")?.();
  assert.equal(el("vault-review").open, false);
  assert.equal(el("vault-review-cancel").textContent, "Cancel");
  assert.equal(el("vault-review-apply").disabled, true);
});

test("an expired plan cannot be applied, and an apply failure shows its reason", async () => {
  const expired = await harness(async () => plan({ tool: "pi", action: "install" }, { expiresAt: Date.now() - 1 }));
  expired.review({ tool: "pi", action: "install" });
  await flush();
  expired.el("vault-review-apply").listeners.get("click")?.();
  await flush();
  assert.match(expired.text("vault-job-status"), /This plan expired/);
  expired.el("vault-review-apply").listeners.get("click")?.();
  await flush();
  assert.equal(expired.el("vault-review-apply").disabled, true);

  for (const [error, shown] of [[new Error("Disk is full."), "Disk is full."], ["x", "Could not apply this change."]] as const) {
    const api: Api = async (path) => {
      if (path === "/api/plan") return plan({ tool: "pi", action: "install" });
      throw error;
    };
    const { review, el, text } = await harness(api);
    review({ tool: "pi", action: "install" });
    await flush();
    el("vault-review-apply").listeners.get("click")?.();
    await flush();
    assert.equal(text("vault-job-status"), shown);
    assert.equal(el("vault-review-apply").disabled, false);
  }
});

test("a review that was closed or replaced while applying is left alone", async () => {
  const gates: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
  const api: Api = (path) => {
    if (path === "/api/plan") return Promise.resolve(plan({ tool: "pi", action: "install" }));
    return new Promise((resolve, reject) => { gates.push({ resolve, reject }); });
  };
  // Closed while the apply request is in flight and then fails.
  const one = await harness(api);
  one.review({ tool: "pi", action: "install" });
  await flush();
  one.el("vault-review-apply").listeners.get("click")?.();
  await flush();
  one.el("vault-review").close();
  gates[0]!.reject(new Error("late"));
  await flush();
  assert.equal(one.text("vault-job-status"), "Applying change…");
  assert.equal(one.el("vault-review-apply").disabled, true);

  // Closed while the job is polled: the page is refreshed but the closed review is not touched.
  const two = await harness(api);
  two.review({ tool: "pi", action: "install" });
  await flush();
  two.el("vault-review-apply").listeners.get("click")?.();
  await flush();
  gates[1]!.resolve({ id: "j", status: "queued" });
  await flush();
  two.el("vault-review").close();
  gates[2]!.resolve({ id: "j", status: "succeeded" });
  await flush();
  await flush();
  assert.equal(two.refreshed(), 1);
  assert.equal(two.text("inventory-notice"), "");
});

test("a job that keeps running ends with a hint to refresh, and a closed review is not told", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const api: Api = async (path) => {
      if (path === "/api/plan") return plan({ tool: "pi", action: "install" });
      if (path === "/api/apply") return { id: "j", status: "queued" };
      return { id: "j", status: "running" };
    };
    const { review, el, text } = await harness(api);
    review({ tool: "pi", action: "install" });
    await flush();
    el("vault-review-apply").listeners.get("click")?.();
    for (let step = 0; step < 62; step++) { await flush(); mock.timers.tick(500); }
    await flush();
    assert.equal(text("vault-job-status"), "The change is still running. Refresh installation status to check again.");

    const closed = await harness(api);
    closed.review({ tool: "pi", action: "install" });
    await flush();
    closed.el("vault-review-apply").listeners.get("click")?.();
    await flush();
    closed.el("vault-review").close();
    for (let step = 0; step < 62; step++) { await flush(); mock.timers.tick(500); }
    await flush();
    assert.notEqual(closed.text("vault-job-status"), "The change is still running. Refresh installation status to check again.");
  } finally { mock.timers.reset(); }
});
