import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { controlReleaseRoute } from "../../hooks/telemetry/control-release-routes.mts";

test("release actions require an exact local origin and a single reviewed target", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "agentkit-release-route-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const state = join(directory, "state");
  const repo = join(directory, "release");
  const put = (path: string, value: unknown) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
  };
  put(join(repo, ".codex-plugin", "plugin.json"), { name: "agentkit", version: "0.26.0" });
  put(join(repo, "hooks", "runtime", "install.mjs"), {});
  put(join(state, "installation.json"), { repo });
  let releaseChecks = 0;
  t.mock.method(globalThis, "fetch", async () => {
    releaseChecks++;
    return Response.json([
      { tag_name: "v0.27.0", immutable: true, draft: false, prerelease: false, body: "# Changes\n\n- A fix." },
      { tag_name: "v0.26.0", immutable: true, draft: false, prerelease: false, body: "Installed" },
    ]);
  });
  const origin = "http://127.0.0.1:43761";
  const request = (method: string, path: string, body?: unknown, requestOrigin = origin) => controlReleaseRoute(
    { method, headers: { origin: requestOrigin } } as IncomingMessage, path, origin, async () => body, state,
  );
  const initial = await request("GET", "/api/releases");
  assert.equal((initial?.body as { latest: string }).latest, "0.27.0");
  assert.equal((initial?.body as { policy: string }).policy, "check");
  assert.equal(releaseChecks, 1);
  assert.equal((await request("GET", "/api/releases"))?.status, 200);
  assert.equal(releaseChecks, 1);
  assert.equal((await request("POST", "/api/check", {}, "https://example.com"))?.status, 403);
  assert.equal(await request("POST", "/api/releases/read", { version: "0.27.0" }), undefined);
  const manual = await request("PUT", "/api/releases", { policy: "manual" });
  assert.equal((manual?.body as { policy: string }).policy, "manual");
  put(join(state, "control-release-cache.json"), { releases: [{ version: "0.27.0", markdown: "# Changes\n\n- A fix." }] });
  assert.equal(((await request("GET", "/api/releases"))?.body as { latest: string }).latest, "0.27.0");
  assert.equal(releaseChecks, 1, "Manual policy reads the cache without checking GitHub.");
  assert.equal((await request("POST", "/api/update/plan", { version: "0.27.0", tool: "codex" }))?.status, 400);
  const review = await request("POST", "/api/update/plan", { version: "0.27.0" });
  assert.equal(review?.status, 200);
  const { id } = review?.body as { id: string };
  assert.equal((await request("POST", "/api/update/apply", { id }, origin + ".attacker.test"))?.status, 403);
  const queued = await request("POST", "/api/update/apply", { id });
  assert.equal(queued?.status, 202);
  assert.equal(typeof queued?.afterResponse, "function");
  const result = await request("GET", `/api/update/jobs/${id}`);
  assert.equal((result?.body as { status: string }).status, "queued");
  assert.equal((await request("POST", "/api/update/apply", { id }))?.status, 409);
});
