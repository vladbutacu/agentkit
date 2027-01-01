import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { writeEvents } from "../../hooks/telemetry/store.mts";
import { turnReviewRoute } from "../../hooks/telemetry/turn-review-routes.mts";

function routes(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "review-api-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = "http://localhost";
  const request = (method: string, path: string, body?: unknown, directory = dir) =>
    turnReviewRoute({ method, headers: { origin } } as IncomingMessage,
      new URL("/api/turn-review/" + path, origin), origin, async (_, limit) => {
        assert.equal(limit, 65536);
        return body;
      }, ["engineering/debugging"], directory);
  return { dir, request };
}

test("review routes reject extra fields, invalid identities and unsupported methods", async t => {
  const { request } = routes(t);
  assert.equal((await request("DELETE", "sample"))?.status, 404);
  assert.equal((await request("GET", "resume"))?.status, 400);
  assert.equal((await request("GET", "resume?id=" + "a".repeat(64)))?.status, 404);
  for (const body of [null, [], {}, { cohort: "invalid" }, { cohort: "random", session: "s" }]) {
    assert.equal((await request("POST", "sample", body))?.status, 400);
  }
  for (const revision of [-1, 0.1, null]) {
    assert.equal((await request("POST", "reveal", { id: "s", revision }))?.status, 400);
  }
  const broken = join(routes(t).dir, "file");
  writeFileSync(broken, "");
  await assert.rejects(request("POST", "sample", { cohort: "random" }, broken));
});

test("reveal and resume suppress non-catalog paths and retain known evidence", async t => {
  const { dir, request } = routes(t);
  const scope = { host: "codex", session: "s", turnKey: "t", attribution: "native" } as const;
  const at = Date.now();
  writeEvents([
    { ...scope, at, kind: "turn", phase: "start" },
    { ...scope, at: at+1, kind: "reference-read", name: "engineering/debugging", readEvidence: "access" },
    { ...scope, at: at+2, kind: "reference-read", name: "engineering/private", readEvidence: "access" },
    { ...scope, at: at+3, kind: "reference-read", readEvidence: "unresolved" },
    { ...scope, at: at+4, kind: "turn", phase: "end" },
  ], dir);
  const { id } = (await request("POST", "sample", { cohort: "random" }))!.body as { id: string };
  const resume = () => request("GET", "resume?id=" + id);
  assert.equal((await request("POST", "reveal", { id, revision: 0 }))?.status, 409);
  const expectation = { certainty: "known", actor: "unknown", version: null, groups: [], optional: [] };
  assert.equal((await request("PUT", "expectation", { id, revision: 0, expectation }))?.status, 200);
  assert.doesNotMatch(JSON.stringify((await resume())?.body), /debugging|private|truncated/);
  const reveal = await request("POST", "reveal", { id, revision: 1 });
  for (const response of [reveal, await resume()]) {
    assert.equal(response?.status, 200);
    const data = response.body as { evidence: { reference: string | null }[] };
    assert.deepEqual(data.evidence.map(e => e.reference), ["engineering/debugging", null, null]);
  }
  const assessment = { checks: [], cause: "unknown", outcome: "unclear", usefulness: "unknown" };
  assert.equal((await request("PUT", "assessment", { id, revision: 2, assessment: { ...assessment, reads: [{ reference: "engineering/private" }] } }))?.status, 400);
  assert.equal((await request("PUT", "assessment", { id, revision: 2, assessment }))?.status, 200);
  assert.equal((await request("GET", "summary"))?.status, 200);
  assert.deepEqual((await request("GET", "catalog"))?.body, ["engineering/debugging"]);
});

test("verified delegated reads count once by role and keep optional guidance outside the penalty", async t => {
  const { dir, request } = routes(t);
  const scope = { host: "codex", session: "s", turnKey: "t", attribution: "native" } as const;
  const at = Date.now();
  const reference = "engineering/debugging";
  const actor = "subagent-1";
  const read = { ...scope, kind: "reference-read", name: reference, role: "subagent",
    actorKey: "child", pluginVersion: "1.6.0", readEvidence: "access" } as const;
  writeEvents([
    { ...scope, at, kind: "turn", phase: "start" },
    { ...read, at: at+1 }, { ...read, at: at+2 },
    { ...scope, at: at+3, kind: "turn", phase: "end" },
  ], dir);
  const { id } = (await request("POST", "sample", { cohort: "targeted" }))!.body as { id: string };
  assert.equal((await request("POST", "sample", { cohort: "random" }))?.body, null);
  const expectation = { certainty: "known", actor, version: "1.6.0", groups: [], optional: [reference] };
  assert.equal((await request("PUT", "expectation", { id, revision: 0, expectation }))?.status, 200);
  const revealed = (await request("POST", "reveal", { id, revision: 1 }))!.body as { evidence: { actor: string }[] };
  const token = revealed.evidence[0]!.actor;
  const assessment = { checks: [], cause: "unknown", outcome: "passed", usefulness: "neutral",
    bindings: [{ actor, token }], verifiedActors: [actor] };
  const save = (changes: object) => request("PUT", "assessment", { id, revision: 2, assessment: { ...assessment, ...changes } });
  assert.equal((await save({ bindings: [{ actor, token: "a".repeat(64) }] }))?.status, 400);
  assert.equal((await save({ reads: [{ reference, actor, judgment: "unnecessary" }] }))?.status, 400);
  assert.equal((await save({ reads: [{ reference, actor, judgment: "optional" }] }))?.status, 200);
  const summary = (await request("GET", "summary"))!.body as { reads: unknown[] };
  assert.deepEqual(summary.reads, [{ reference, client: "codex", cohort: "targeted", version: "1.6.0", role: "subagent",
    required: 0, helpful: 0, optional: 1, unnecessary: 0, repeats: 1, unnecessaryRate: null }]);
});

test("the dashboard requires authorization and a local origin before sampling", async t => {
  const { dir } = routes(t);
  const { startDashboard } = await import("../../hooks/telemetry/dashboard.mts");
  const server = await startDashboard({ stateDirectory: dir, installationStateDirectory: dir, preferredPort: 0 });
  t.after(() => server.close());
  const url = new URL(server.url);
  const sample = (headers: Record<string, string>) => fetch(new URL("/api/turn-review/sample", url), {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ cohort: "random" }),
  });
  const authorization = "Bearer " + url.hash.slice(1);
  assert.equal((await sample({ origin: url.origin })).status, 403);
  assert.equal((await sample({ authorization })).status, 403);
  assert.equal((await sample({ authorization, origin: url.origin })).status, 200);
});
