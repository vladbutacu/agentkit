import assert from "node:assert/strict";
import { mock, test } from "node:test";

// A small element for control-updates.js: text, visibility, children, listeners and the nested status icon.
class Node {
  textContent = "";
  hidden = false;
  className = "";
  title = "";
  value = "";
  disabled = false;
  children: Node[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, () => unknown>();
  get childNodes() { return this.children; }
  get firstElementChild(): Node { return this.children[0] ?? this.add(new Node()); }
  get lastElementChild(): Node { return this.children.at(-1) ?? this.add(new Node()); }
  add(child: Node) { this.children.push(child); return child; }
  append(...nodes: Node[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: Node[]) { this.children = [...nodes]; }
  hasChildNodes() { return this.children.length > 0; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  addEventListener(type: string, handler: () => unknown) { this.listeners.set(type, handler); }
  async fire(type: string) { await this.listeners.get(type)?.(); }
  get text(): string { return [this.textContent, ...this.children.map(child => child.text)].join(" ").trim(); }
}

type Release = Record<string, unknown>;
type Request = (path: string, body?: unknown, method?: string) => Promise<unknown>;
type Controls = { refresh(): Promise<void>; setInventory(value: unknown): void };
type Review = { title: string; content: Node; confirm: () => Promise<void> };

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const base = { installed: "1.0.0", latest: "1.0.0", checkedAt: 1, policy: "check", releases: [] } satisfies Release;

async function harness(request: Request) {
  const nodes = new Map<string, Node>();
  const state = new Node();
  state.add(new Node()).add(new Node());
  state.add(new Node());
  nodes.set("control-update-state", state);
  Object.assign(globalThis, { document: {
    getElementById: (id: string) => nodes.get(id) ?? nodes.set(id, new Node()).get(id),
    createElement: () => new Node(),
  } });
  const { startReleaseControls } = await import(new URL("../../hooks/telemetry/control-updates.js", import.meta.url).href) as {
    startReleaseControls(options: { request: Request; showReview: (title: string, content: Node, confirm: () => Promise<void>) => void }): Controls };
  const reviews: Review[] = [];
  const controls = startReleaseControls({ request, showReview: (title, content, confirm) => { reviews.push({ title, content, confirm }); } });
  const node = (id: string) => nodes.get(id)!;
  return { controls, node, reviews, status: () => node("control-update-status").textContent };
}

const reply = (value: unknown): Request => async () => value;

test("a missing installation asks for setup and stays unchecked", async () => {
  const { controls, node } = await harness(reply({ policy: "check" }));
  await controls.refresh();
  assert.equal(node("control-update-title").textContent, "Agentkit");
  assert.match(node("control-update-versions").textContent, /Set up Agentkit to check for releases\. · No release check recorded/);
  assert.match(node("control-update-state").className, /none/);
  assert.equal(node("control-update-state").lastElementChild.textContent, "Not set up");
  assert.equal(node("control-check-releases").disabled, true);
  assert.equal(node("control-update-scope").hidden, true);
  assert.match(node("release-notes").text, /No release notes are available/);
});

test("an installation that was never checked says so, and a running job shows its progress", async () => {
  const { controls, node, status } = await harness(reply({ ...base, checkedAt: null, releases: undefined,
    job: { id: "j", status: "running", version: "1.1.0" } }));
  await controls.refresh();
  assert.equal(node("control-update-state").lastElementChild.textContent, "Not checked");
  assert.equal(status(), "Installing Agentkit 1.1.0…");
  assert.equal(node("control-review-update").disabled, true);
});

test("a failed update without a message gives the default reason, and a finished one reports its message", async () => {
  const failed = await harness(reply({ ...base, job: { id: "j", status: "failed", version: "0.9.0" } }));
  await failed.controls.refresh();
  assert.equal(failed.status(), "The update failed. Review the current installation before retrying.");
  assert.equal(failed.node("control-update-scope").hidden, true);
  const done = await harness(reply({ ...base, job: { id: "j", status: "done", version: "1.0.0" } }));
  await done.controls.refresh();
  assert.equal(done.status(), "Agentkit 1.0.0 was verified.");
  const message = await harness(reply({ ...base, error: "offline", job: { id: "j", status: "done", version: "1.0.0", message: "All good." } }));
  await message.controls.refresh();
  assert.equal(message.status(), "All good. Could not check for updates. offline");
});

test("several releases are headed by version, and unchanged notes are not redrawn", async () => {
  const releases = [{ version: "1.2.0", markdown: "New" }, { version: "1.1.0", markdown: "Older" }];
  const { controls, node } = await harness(reply({ ...base, latest: "1.2.0", releases }));
  await controls.refresh();
  assert.match(node("release-notes").text, /Agentkit 1\.2\.0/);
  assert.match(node("release-notes").text, /Agentkit 1\.1\.0/);
  const notes = node("release-notes").children;
  await controls.refresh();
  assert.equal(node("release-notes").children.length, notes.length);
});

test("a failed refresh shows its reason, and a refresh that was overtaken is dropped", async () => {
  let calls = 0;
  const gates: (() => void)[] = [];
  const request: Request = async () => {
    calls++;
    if (calls === 1) throw new Error("Control is busy");
    await new Promise<void>(resolve => gates.push(resolve));
    return base;
  };
  const { controls, node, status } = await harness(request);
  await controls.refresh();
  assert.equal(status(), "Control is busy");
  // Two overlapping refreshes: only the newest may draw.
  const first = controls.refresh();
  const second = controls.refresh();
  await flush();
  gates.forEach(open => open());
  await Promise.all([first, second]);
  assert.equal(node("control-update-title").textContent, "Agentkit 1.0.0");
  // An overtaken failure is dropped too.
  const failures: ((error: Error) => void)[] = [];
  const stale = await harness(() => new Promise((_, reject) => { failures.push(reject); }));
  const one = stale.controls.refresh();
  const two = stale.controls.refresh();
  failures.forEach(reject => reject(new Error("late")));
  await Promise.all([one, two]);
  assert.equal(stale.status(), "late");
});

test("checking for updates draws the result, keeps an earlier release on failure, and ignores a second click", async () => {
  let reject = false;
  let release: ((value: unknown) => void) | undefined;
  const request: Request = async (path) => {
    if (path === "/api/releases") return base;
    if (reject) throw new Error("GitHub is unreachable");
    return new Promise(resolve => { release = resolve; });
  };
  const { controls, node, status } = await harness(request);
  await controls.refresh();
  const first = node("control-check-releases").fire("click");
  await flush();
  assert.equal(status(), "Checking for updates…");
  await node("control-check-releases").fire("click");
  await controls.refresh();
  release?.({ ...base, latest: "1.3.0" });
  await first;
  assert.equal(node("control-update-title").textContent, "Agentkit 1.3.0");
  reject = true;
  await node("control-check-releases").fire("click");
  assert.match(status(), /Could not check for updates\. GitHub is unreachable/);

  // With nothing loaded yet the error goes straight to the status line.
  const fresh = await harness(async () => { throw new Error("Control is busy"); });
  await fresh.node("control-check-releases").fire("click");
  assert.equal(fresh.status(), "Control is busy");
});

test("an overtaken check is dropped whether it succeeds or fails", async () => {
  const pending: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
  const request: Request = (path) => path === "/api/check"
    ? new Promise((resolve, reject) => { pending.push({ resolve, reject }); }) : Promise.resolve(base);
  const { controls, node, status } = await harness(request);
  await controls.refresh();
  const first = node("control-check-releases").fire("click");
  await flush();
  // A policy change starts while the check is still running and takes over.
  await node("control-policy").fire("change").catch(() => {});
  pending[0]!.resolve({ ...base, latest: "9.9.9" });
  await first;
  assert.notEqual(node("control-update-title").textContent, "Agentkit 9.9.9");
  assert.equal(status().includes("9.9.9"), false);
  const second = node("control-check-releases").fire("click");
  await flush();
  node("control-policy").value = "manual";
  await node("control-policy").fire("change");
  pending[1]!.reject(new Error("late failure"));
  await second;
  assert.notEqual(status(), "late failure");
});

test("saving the update policy saves it, restores it on failure, and asks before automatic updates", async () => {
  const saved: unknown[] = [];
  let failing = false;
  const request: Request = async (path, body, method) => {
    if (method === "PUT") {
      if (failing) throw new Error("Could not save");
      saved.push(body);
      return { ...base, policy: (body as { policy: string }).policy };
    }
    return base;
  };
  const { controls, node, reviews } = await harness(request);
  await controls.refresh();
  node("control-policy").value = "manual";
  await node("control-policy").fire("change");
  assert.deepEqual(saved, [{ policy: "manual" }]);
  assert.equal(node("control-settings-status").textContent, "Update policy saved.");

  failing = true;
  node("control-policy").value = "check";
  await node("control-policy").fire("change");
  assert.equal(node("control-settings-status").textContent, "Could not save");
  assert.equal(node("control-policy").value, "manual");

  failing = false;
  node("control-policy").value = "automatic";
  await node("control-policy").fire("change");
  assert.equal(node("control-policy").value, "manual");
  assert.equal(reviews[0]?.title, "Enable automatic updates");
  await reviews[0]!.confirm();
  assert.deepEqual(saved.at(-1), { policy: "automatic" });
});

test("the automatic-update review falls back to check when nothing is loaded", async () => {
  const { node, reviews } = await harness(reply(base));
  node("control-policy").value = "automatic";
  await node("control-policy").fire("change");
  assert.equal(node("control-policy").value, "check");
  assert.equal(reviews.length, 1);
});

test("saving the policy with nothing loaded reports the failure, and an overtaken save is dropped", async () => {
  const fresh = await harness(async () => { throw new Error("Control is busy"); });
  fresh.node("control-policy").value = "manual";
  await fresh.node("control-policy").fire("change");
  assert.equal(fresh.node("control-settings-status").textContent, "Control is busy");

  const pending: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
  const request: Request = (path, _body, method) => method === "PUT"
    ? new Promise((resolve, reject) => { pending.push({ resolve, reject }); }) : Promise.resolve(base);
  const { controls, node } = await harness(request);
  await controls.refresh();
  node("control-policy").value = "manual";
  const one = node("control-policy").fire("change");
  node("control-policy").value = "check";
  const two = node("control-policy").fire("change");
  pending[0]!.resolve({ ...base, policy: "manual" });
  pending[1]!.reject(new Error("second failed"));
  await Promise.all([one, two]);
  // The first save was overtaken by the second, so only the second result is shown.
  assert.equal(node("control-settings-status").textContent, "second failed");
});

test("an overtaken failed save does not touch the status", async () => {
  const pending: ((error: Error) => void)[] = [];
  const request: Request = (path, _body, method) => method === "PUT"
    ? new Promise((_, reject) => { pending.push(reject); }) : Promise.resolve(base);
  const { controls, node } = await harness(request);
  await controls.refresh();
  node("control-policy").value = "manual";
  const one = node("control-policy").fire("change");
  node("control-policy").value = "check";
  const two = node("control-policy").fire("change");
  pending[0]!(new Error("first failed"));
  pending[1]!(new Error("second failed"));
  await Promise.all([one, two]);
  assert.equal(node("control-settings-status").textContent, "second failed");
});

const plan = { id: "p1", version: "1.1.0", tools: [{ id: "pi", version: "0.29.0" }, { name: "Codex" }, { id: "claude" }], warnings: ["Restart needed."] };

test("reviewing an update lists its tools and warnings, then queues and follows the job to its end", async () => {
  const jobs = [{ id: "j1", status: "running", version: "1.1.0" }, { id: "j1", status: "running", version: "1.1.0", message: "Linking skills" },
    { id: "j1", status: "done", version: "1.1.0" }];
  const seen: string[] = [];
  const request: Request = async (path) => {
    seen.push(path);
    if (path === "/api/releases") return { ...base, latest: "1.1.0" };
    if (path === "/api/update/plan") return plan;
    if (path === "/api/update/apply") return { id: "j1", status: "queued", version: "1.1.0" };
    return jobs.shift();
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { controls, node, reviews, status } = await harness(request);
    await controls.refresh();
    assert.equal(node("control-review-update").textContent, "Review update");
    await node("control-review-update").fire("click");
    assert.equal(reviews[0]?.title, "Install Agentkit 1.1.0");
    assert.match(reviews[0]!.content.text, /Pi · 0\.29\.0/);
    assert.match(reviews[0]!.content.text, /Codex/);
    assert.match(reviews[0]!.content.text, /Restart needed\./);
    const confirm = reviews[0]!.confirm();
    await confirm;
    assert.equal(status(), "Agentkit 1.1.0 update queued.");
    // A second confirmation while the update is applying does nothing.
    await reviews[0]!.confirm();
    for (let step = 0; step < 6; step++) { await flush(); mock.timers.tick(800); }
    await flush();
    assert.ok(seen.includes("/api/update/jobs/j1"));
    assert.equal(seen.filter(path => path === "/api/update/apply").length, 1);
  } finally { mock.timers.reset(); }
});

test("reviewing with no plan data, no target, or a failing plan request reports it", async () => {
  const none = await harness(reply(base));
  await none.node("control-review-update").fire("click");
  assert.equal(none.reviews.length, 0);

  const request: Request = async (path) => {
    if (path === "/api/releases") return { ...base, latest: "1.1.0" };
    throw new Error("No plan available");
  };
  const { controls, node, status } = await harness(request);
  await controls.refresh();
  await node("control-review-update").fire("click");
  assert.equal(status(), "No plan available");
  assert.equal(node("control-review-update").disabled, false);
});

test("an update that fails to queue lets the review try again, and a failed update offers a retry", async () => {
  let applying = 0;
  const request: Request = async (path) => {
    if (path === "/api/releases") return { ...base, job: { id: "j0", status: "failed", version: "1.0.0" } };
    if (path === "/api/update/plan") return { id: "p2", version: "1.0.0" };
    applying++;
    throw new Error("Could not queue");
  };
  const { controls, node, reviews } = await harness(request);
  await controls.refresh();
  assert.equal(node("control-review-update").textContent, "Retry update");
  assert.equal(node("control-update-state").lastElementChild.textContent, "Update incomplete");
  await node("control-review-update").fire("click");
  assert.equal(reviews[0]?.title, "Finish updating Agentkit 1.0.0");
  await assert.rejects(reviews[0]!.confirm(), /Could not queue/);
  await assert.rejects(reviews[0]!.confirm(), /Could not queue/);
  assert.equal(applying, 2);
});

test("following an update reports a lost connection and a job that never finishes", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let lose = false;
    const request: Request = async (path) => {
      if (path === "/api/releases") return { ...base, latest: "1.1.0" };
      if (path === "/api/update/plan") return plan;
      if (path === "/api/update/apply") return { id: "j9", status: "queued", version: "1.1.0" };
      if (lose) throw new Error("gone");
      return { id: "j9", status: "running", version: "1.1.0" };
    };
    const { controls, node, reviews, status } = await harness(request);
    await controls.refresh();
    await node("control-review-update").fire("click");
    await reviews[0]!.confirm();
    for (let step = 0; step < 125; step++) { await flush(); mock.timers.tick(800); }
    await flush();
    assert.equal(status(), "Update still running. Reopen Control from the shortcut to verify the result.");

    lose = true;
    const again = await harness(request);
    await again.controls.refresh();
    await again.node("control-review-update").fire("click");
    await again.reviews[0]!.confirm();
    for (let step = 0; step < 3; step++) { await flush(); mock.timers.tick(800); }
    await flush();
    assert.match(again.status(), /Control disconnected during the update/);
  } finally { mock.timers.reset(); }
});

test("tools included lists each enrolled tool, or says none were detected", async () => {
  const { controls, node } = await harness(reply({ ...base, latest: "1.1.0" }));
  controls.setInventory({ tools: [] });
  await controls.refresh();
  assert.match(node("control-update-tools").text, /No managed integrations detected\./);
  controls.setInventory({ tools: [{ id: "pi", enrolled: true }, { id: "codex", enrolled: false }] });
  assert.match(node("control-update-tools").text, /— → 1\.1\.0/);
  controls.setInventory(undefined);
  assert.match(node("control-update-tools").text, /No managed integrations detected\./);
  const results = await harness(reply({ ...base, latest: "1.1.0", job: { id: "j", status: "failed", version: "1.1.0", results: [
    { id: "pi", name: "Pi", state: "current", version: "1.0.0", observed: "1.0.0" },
    { id: "codex", state: "current", version: "1.1.0", observed: "1.0.0" },
    { id: "claude", state: "stale", version: null, observed: null }] } }));
  await results.controls.refresh();
  const text = results.node("control-update-tools").text;
  assert.match(text, /Pi Installed 1\.0\.0 · Last observed 1\.0\.0/);
  assert.match(text, /Installed 1\.1\.0 · Last observed 1\.0\.0 · Reload needed/);
  assert.match(text, /Installed version unknown · Running version unknown · stale/);
});
