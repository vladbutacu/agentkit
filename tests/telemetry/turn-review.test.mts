import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { writeEvents, setRetention } from "../../hooks/telemetry/store.mts";
import { resumeTurn, turnReviewSummary, sampleTurn, saveTurnExpectation, revealTurn, assessTurn } from "../../hooks/telemetry/turn-review-store.mts";
import { reviewActors, reviewScore, validAssessment } from "../../hooks/telemetry/turn-review.mts";

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "turn-review-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const at = Date.now();
  writeEvents([
    { at, host: "codex", session: "s", kind: "turn", phase: "start", turnKey: "t", attribution: "native" },
    { at: at + 1, host: "codex", session: "s", kind: "reference-read", name: "engineering/debugging", turnKey: "t", actorKey: "a", role: "parent", attribution: "native", readEvidence: "access" },
    { at: at + 2, host: "codex", session: "s", kind: "turn", phase: "end", turnKey: "t", attribution: "native" }
  ], dir);
  return dir;
}

test("blind turn review binds disclosure to saved expectations and rejects stale writes", t => {
  const dir = setup(t);
  const blind = sampleTurn("random", dir)!;
  assert.ok(blind);
  assert.deepEqual(Object.keys(blind).sort(), ["client", "cohort", "id", "localTime", "ordinal", "revision"]);
  assert.throws(() => revealTurn(blind.id, 0, dir));
  const expectation = { certainty: "known", actor: "parent", version: null, groups: [{ duty: "written", refs: ["engineering/debugging"] }], optional: [] };
  const saved = saveTurnExpectation(blind.id, 0, expectation, ["engineering/debugging"], dir);
  assert.equal(saved.revision, 1);
  assert.throws(() => saveTurnExpectation(blind.id, 0, expectation, ["engineering/debugging"], dir));
  const revealed = revealTurn(blind.id, 1, dir);
  assert.equal(revealed.evidence[0]?.reference, "engineering/debugging");
  const assessed = assessTurn(blind.id, 2, { checks: ["observed"], cause: "unknown", outcome: "unclear", usefulness: "unknown" }, dir);
  assert.equal(assessed.revision, 3);
  const edited = saveTurnExpectation(blind.id, 3, expectation, ["engineering/debugging"], dir);
  assert.equal(edited.blind, false);
  setRetention(1, dir);
});

test("review scores distinguish uncertainty, alternatives and duties", () => {
  assert.deepEqual(reviewScore(["observed","reuse","observed","observed","observed","observed","missing","missing","unknown","unknown"]),
    { found: 6, missing: 2, unknown: 2, resolved: 0.75, min: 0.6, max: 0.8 });
});

test("duplicate boundaries and out of turn reads cannot produce credit", t => {
  const dir = setup(t);
  const blind = sampleTurn("random",dir)!;
  writeEvents([{at:Date.now()+100,host:"codex",session:"s",kind:"turn",phase:"end",turnKey:"t",attribution:"native"}],dir);
  const e = {certainty:"known",actor:"parent",version:null,groups:[{duty:"written",refs:["engineering/debugging"]}],optional:[]};
  saveTurnExpectation(blind.id,0,e,["engineering/debugging"],dir);
  const revealed = revealTurn(blind.id,1,dir);
  assert.equal(revealed.evidence.length,0);
  assert.throws(() => assessTurn(blind.id,2,{checks:["observed"],cause:"unknown",outcome:"unclear",usefulness:"unknown"},dir));
});

test("child ordering alone never binds a delegated duty", t => {
  const dir = setup(t);
  const at = Date.now() + 10_000;
  writeEvents([
    {at,host:"codex",session:"child-session",kind:"turn",phase:"start",turnKey:"child-turn",attribution:"native"},
    {at:at+1,host:"codex",session:"child-session",kind:"reference-read",name:"engineering/debugging",turnKey:"child-turn",actorKey:"child-a",role:"subagent",attribution:"native",readEvidence:"access"},
    {at:at+2,host:"codex",session:"child-session",kind:"turn",phase:"end",turnKey:"child-turn",attribution:"native"}
  ],dir);
  const first = sampleTurn("random",dir)!;
  const second = sampleTurn("random",dir)!;
  const blind = first.client && first.localTime === at+2 ? first : second;
  const e = {certainty:"known",actor:"subagent-1",version:null,groups:[{duty:"written",refs:["engineering/debugging"]}],optional:[]};
  saveTurnExpectation(blind.id,0,e,["engineering/debugging"],dir);
  const r = revealTurn(blind.id,1,dir);
  assert.throws(() => assessTurn(blind.id,2,{checks:["observed"],cause:"unknown",outcome:"unclear",usefulness:"unknown"},dir));
  assert.equal(r.evidence[0]?.actor === "subagent-1",false);
});

test("out of turn reads never count as observed", t => {
  const dir = setup(t);
  const blind = sampleTurn("random",dir)!;
  writeEvents([{at:Date.now()+60_000,host:"codex",session:"s",kind:"reference-read",name:"engineering/data-integrity",
    turnKey:"t",actorKey:"a",role:"parent",attribution:"native",readEvidence:"access"}],dir);
  saveTurnExpectation(blind.id,0,{certainty:"known",actor:"parent",version:null,
    groups:[{duty:"written",refs:["engineering/data-integrity"]}],optional:[]},["engineering/data-integrity"],dir);
  const result = revealTurn(blind.id,1,dir);
  assert.deepEqual(result.evidence.map(e => e.reference),["engineering/debugging"]);
  assert.throws(() => assessTurn(blind.id,2,{checks:["observed"],cause:"unknown",outcome:"unclear",usefulness:"unknown"},dir));
});

test("retention that wins the writer lock prevents an orphan review", async t => {
  const { DatabaseSync } = await import("node:sqlite");
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const dir = setup(t);
  const blind = sampleTurn("random",dir)!;
  const db = new DatabaseSync(join(dir,"telemetry.sqlite"));
  db.exec("BEGIN IMMEDIATE");
  const child = spawn(process.execPath,["--input-type=module","-e",`
    import { saveTurnExpectation } from "./hooks/telemetry/turn-review-store.mts";
    process.send("starting");
    try {
      saveTurnExpectation(process.env.REVIEW_ID,0,{certainty:"known",actor:"parent",version:null,groups:[],optional:[]},[],process.env.REVIEW_DIR);
      process.send("saved");
    } catch (e) { process.send(e.code); }
    process.disconnect();
  `],{env:{...process.env,REVIEW_ID:blind.id,REVIEW_DIR:dir},stdio:["ignore","ignore","pipe","ipc"]});
  try {
    assert.equal((await once(child,"message"))[0],"starting");
    const result = once(child,"message");
    db.exec("DELETE FROM events; COMMIT");
    assert.equal((await result)[0],"missing");
    assert.equal(db.prepare("SELECT count(*) AS n FROM turn_reviews").get()?.n,0);
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
    if (child.exitCode === null) await once(child,"exit");
  }
});

test("one alternative satisfies a duty, later alternatives can be judged separately", t => {
  const dir = setup(t);
  const turn = sampleTurn("random", dir)!;
  const refs = ["engineering/debugging", "engineering/data-integrity"];
  writeEvents([{ at: turn.localTime, host: "codex", session: "s", turnKey: "t", kind: "reference-read",
    role: "parent", actorKey: "a", attribution: "native", name: refs[1]!, readEvidence: "access" }], dir);
  const expectation = { certainty: "known", actor: "parent", version: null, groups: [{ duty: "written", refs }], optional: [] };
  saveTurnExpectation(turn.id, 0, expectation, refs, dir);
  revealTurn(turn.id, 1, dir);
  const assessment = { checks: ["observed"], cause: "unknown", outcome: "passed", usefulness: "helpful" };
  assessTurn(turn.id, 2, assessment, dir);
  assert.deepEqual(turnReviewSummary(dir).reads.map(row => row.reference), [refs[0]]);
  assessTurn(turn.id, 3, { ...assessment, reads: [{ reference: refs[1], actor: "parent", judgment: "unnecessary" }] }, dir);
  const result = turnReviewSummary(dir);
  assert.equal(result.references[0]?.score.found, 1);
  assert.equal(result.reads[1]?.unnecessary, 1);
});

test("an access without the expected version cannot override independently verified absence", t => {
  const dir = setup(t);
  const turn = sampleTurn("random", dir)!;
  const refs = ["engineering/debugging"];
  const expectation = { certainty: "known", actor: "parent", version: "1.6.0", groups: [{ duty: "written", refs }], optional: [] };
  saveTurnExpectation(turn.id, 0, expectation, refs, dir);
  revealTurn(turn.id, 1, dir);
  const assessment = { checks: ["missing"], cause: "link", outcome: "failed", usefulness: "neutral" };
  assert.throws(() => assessTurn(turn.id, 2, assessment, dir));
  assessTurn(turn.id, 2, { ...assessment, complete: [0] }, dir);
  assert.deepEqual(turnReviewSummary(dir).references[0]?.causeTurns.link, [turn.id]);
});

test("task needs include confirmed omissions and exclude pending links, with explicit reuse and collection defects", t => {
  const dir = setup(t);
  const turn = sampleTurn("random", dir)!;
  const entry = "engineering/debugging";
  const catalog = [entry, "engineering/data-integrity", "engineering/verification", "engineering/code-review"];
  const groups = [
    { duty: "written", refs: [entry] },
    { duty: "intended", entry, refs: [catalog[1]], actor: "parent" },
    { duty: "pending", entry, refs: [catalog[2]] },
    { duty: "written", refs: [catalog[3]] },
  ];
  const e = { certainty: "known", actor: "parent", version: null, groups, optional: [] };
  const save = (changes: object) => saveTurnExpectation(turn.id, 0, { ...e, ...changes }, catalog, dir);
  for (const invalid of [{ version: "free text" }, { optional: [entry] }, { groups: [...groups, groups[0]] },
    { groups: [{ duty: "intended", refs: [entry] }] }, { certainty: "uncertain" }]) assert.throws(() => save(invalid));
  assert.throws(() => revealTurn("invalid", 0, dir));
  assert.throws(() => sampleTurn("invalid" as "random", dir));
  save({});
  const assessment = { checks: ["observed", "missing", "unknown", "reuse"], cause: "unknown",
    groupCauses: ["unknown", "link", "unknown", "unknown"], outcome: "failed", usefulness: "helpful", complete: [1] };
  assert.throws(() => assessTurn(turn.id, 1, assessment, dir));
  revealTurn(turn.id, 1, dir);
  assert.throws(() => assessTurn(turn.id, 2, assessment, dir));
  assert.throws(() => assessTurn(turn.id, 2, { ...assessment, defects: [1] }, dir));
  assessTurn(turn.id, 2, { ...assessment, reused: [3] }, dir);
  const result = turnReviewSummary(dir);
  const score = (duty: string) => result.cohorts.find(row => row.duty === duty)?.score;
  assert.equal(score("written")?.resolved, 1);
  assert.equal(score("task-need")?.resolved, 2 / 3);
  assert.equal(score("pending")?.unknown, 1);
  assert.deepEqual(result.references[1]?.causeTurns.link, [turn.id]);
  assessTurn(turn.id, 3, { ...assessment, checks: ["observed", "observed", "unknown", "reuse"], defects: [1], reused: [3] }, dir);
  assert.equal(turnReviewSummary(dir).references[1]?.defects, 1);
  assert.deepEqual(revealTurn(turn.id, 4, dir).assessment?.defects, [1]);
});

test("uncertain tasks stay distinct from no-duty reviews and remain readable after expiry", async t => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = setup(t);
  const { id } = sampleTurn("random", dir)!;
  assert.equal(resumeTurn(id, dir).expectation, null);
  const e = { certainty: "uncertain", actor: "unknown", version: null, groups: [], optional: [] };
  saveTurnExpectation(id, 0, e, [], dir);
  revealTurn(id, 1, dir);
  assessTurn(id, 2, { checks: [], cause: "unknown", outcome: "unclear", usefulness: "unknown" }, dir);
  assert.equal(turnReviewSummary(dir).cohorts[0]?.duty, "uncertain");
  using db = new DatabaseSync(join(dir, "telemetry.sqlite"));
  db.exec("UPDATE turn_reviews SET expires=0");
  assert.throws(() => revealTurn(id, 3, dir), /expired/);
  const review = resumeTurn(id, dir);
  assert.ok(review.expired);
  assert.equal(review.assessment?.outcome, "unclear");
});

test("reveal detects changed parent identity and invalidated turn boundaries", async t => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = setup(t);
  const { id } = sampleTurn("random", dir)!;
  saveTurnExpectation(id, 0, { certainty: "known", actor: "parent", version: null, groups: [], optional: [] }, [], dir);
  using db = new DatabaseSync(join(dir, "telemetry.sqlite"));
  db.exec("UPDATE events SET actor_key='different' WHERE role='parent'");
  assert.throws(() => revealTurn(id, 1, dir), /conflict/);
  db.exec("UPDATE events SET attribution='inferred' WHERE phase='end'");
  assert.throws(() => revealTurn(id, 1, dir), /missing/);
  assert.throws(() => resumeTurn(id, dir), /missing/);
});

test("the verified actor list supports the parent and every selectable child once", () => {
  const actors = reviewActors.filter(a => a !== "unknown");
  const assessment = { checks: [], cause: "unknown", outcome: "unclear", usefulness: "unknown" };
  assert.ok(validAssessment({ ...assessment, verifiedActors: actors }, 0));
  assert.equal(validAssessment({ ...assessment, verifiedActors: ["parent", "parent"] }, 0), false);
});

test("every displayed access can be judged in a single assessment", () => {
  const reads = Array.from({ length: 200 }, (_, i) => ({
    actor: "subagent-" + (i % 50 + 1), reference: "engineering/ref-" + Math.floor(i / 50), judgment: "optional",
  }));
  const assessment = { checks: [], cause: "unknown", outcome: "unclear", usefulness: "unknown", reads };
  assert.ok(validAssessment(assessment, 0));
  assert.equal(validAssessment({ ...assessment, reads: [...reads, { ...reads[0], actor: "parent" }] }, 0), false);
});

test("unknown roles and legacy evidence cannot discharge a duty without independent verification", t => {
  const dir = setup(t);
  const turn = sampleTurn("random", dir)!;
  const refs = ["engineering/verification"];
  writeEvents([{ at: turn.localTime, host: "codex", session: "s", turnKey: "t", kind: "reference-read",
    name: refs[0]!, actorKey: "other", role: "unknown", attribution: "native" }], dir);
  const e = { certainty: "known", actor: "subagent-1", version: null, groups: [{ duty: "written", refs }], optional: [] };
  saveTurnExpectation(turn.id, 0, e, refs, dir);
  const result = revealTurn(turn.id, 1, dir);
  assert.equal(result.evidence[1]?.actor, "unknown");
  assert.equal(result.evidence[1]?.evidence, "unverified");
  const assessment = { checks: ["reuse"], reused: [0], cause: "unknown", outcome: "unclear", usefulness: "unknown" };
  assert.throws(() => assessTurn(turn.id, 2, assessment, dir));
  assessTurn(turn.id, 2, { ...assessment, verifiedActors: ["subagent-1"] }, dir);
  assert.equal(turnReviewSummary(dir).references[0]?.reuse, 1);
});

test("one task with parent and child responsibilities keeps the two role denominators separate", t => {
  const dir = setup(t);
  const { id } = sampleTurn("random", dir)!;
  const refs = ["engineering/debugging"];
  saveTurnExpectation(id, 0, { certainty: "known", actor: "parent", version: null,
    groups: [{ duty: "written", refs }, { duty: "written", refs, actor: "subagent-1" }], optional: [] }, refs, dir);
  revealTurn(id, 1, dir);
  assessTurn(id, 2, { checks: ["observed", "unknown"], cause: "unknown", outcome: "unclear", usefulness: "unknown" }, dir);
  const rows = turnReviewSummary(dir).cohorts.filter(row => row.duty === "task-need");
  assert.deepEqual(rows.map(row => [row.role, row.tasks, row.score.resolved]), [["parent", 1, 1], ["subagent", 1, null]]);
});

test("interrupted reviews remain discoverable until expiry and revealed turns never return to blind sampling", async t => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = setup(t);
  const draft = sampleTurn("random", dir)!;
  assert.deepEqual(turnReviewSummary(dir).pending.map(r => [r.id, r.phase]), [[draft.id, "expectation"]]);
  assert.equal(resumeTurn(draft.id, dir).evidence.length, 0);
  const expectation = { certainty: "known", actor: "parent", version: null, groups: [], optional: [] };
  saveTurnExpectation(draft.id, 0, expectation, [], dir);
  assert.equal(turnReviewSummary(dir).pending[0]?.phase, "reveal");
  using db = new DatabaseSync(join(dir, "telemetry.sqlite"));
  db.exec("UPDATE turn_reviews SET expires=0");
  assert.equal(turnReviewSummary(dir).pending.length, 0);
  const replacement = sampleTurn("random", dir)!;
  assert.notEqual(replacement.id, draft.id);
  assert.throws(() => resumeTurn(draft.id, dir), /missing/);
  saveTurnExpectation(replacement.id, 0, expectation, [], dir);
  revealTurn(replacement.id, 1, dir);
  db.exec("UPDATE turn_reviews SET expires=0");
  const pending = turnReviewSummary(dir).pending;
  assert.deepEqual(pending.map(r => [r.id, r.phase, r.expired]), [[replacement.id, "assessment", true]]);
  assert.equal(sampleTurn("random", dir), null);
  assert.equal(resumeTurn(replacement.id, dir).revealed, true);
});
