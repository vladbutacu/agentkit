// @ts-check
/** @typedef {import("./turn-review.mjs").Expectation} Expectation */
/** @typedef {import("./turn-review.mjs").Assessment} Assessment */
/** @typedef {ReturnType<typeof import("./turn-review-store.mjs").sampleTurn>} Sample */
/** @typedef {NonNullable<ReturnType<typeof import("./turn-review-store.mjs").sampleTurn>>} Turn */
/** @typedef {ReturnType<typeof import("./turn-review-store.mjs").revealTurn>} Reveal */
/** @typedef {ReturnType<typeof import("./turn-review-store.mjs").resumeTurn>} Resume */
/** @typedef {ReturnType<typeof import("./turn-review-store.mjs").turnReviewSummary>} Summary */

/** @param {Document} doc @param {(path:string, predicate:(value:unknown)=>value is unknown, options?:RequestInit)=>Promise<unknown>} api */
export function startTurnReview(doc, api) {
  const root = doc.getElementById("turn-review");
  if (!root) return;
  /** @param {string} id */
  const node = id => { const n = doc.getElementById(id); if (!n) throw new Error("Missing review control."); return n; };
  /** @param {string} id */
  const field = id => /** @type {HTMLInputElement} */ (node(id));
  /** @param {string} tag @param {string} [text] */
  const make = (tag, text = "") => { const n = doc.createElement(tag); n.textContent = text; return n; };
  /** @param {string} id @param {string} text */
  const status = (id, text) => { node(id).textContent = text; };
  /** @param {string[]} values @param {string} [selected] */
  const select = (values, selected = "") => {
    const n = doc.createElement("select"); n.className = "sel";
    for (const value of values) { const opt = doc.createElement("option"); opt.value = value; opt.textContent = value; n.append(opt); }
    n.value = selected || values[0] || ""; return n;
  };
  /** @param {string} label @param {HTMLElement} control */
  const labeled = (label, control) => { const l = make("label", label); l.className = "field"; l.append(control); return l; };
  /** @param {string} label @param {()=>void} action */
  const button = (label, action) => { const b = doc.createElement("button"); b.type = "button"; b.className = "btn sm"; b.textContent = label; b.addEventListener("click",action); return b; };
  const roles = ["parent", ...Array.from({length:64},(_,i) => `subagent-${i+1}`), "unknown"];
  const actor = /** @type {HTMLSelectElement} */ (node("turn-actor"));
  actor.replaceChildren(...Array.from(select(roles).children));
  /** @type {string[]} */ let catalog = [];
  /** @type {Turn | null} */ let current = null;
  /** @type {Expectation | null} */ let expectation = null;
  let revision = 0, busy = false, readOnly = false;
  /** @type {Map<string,{role:HTMLSelectElement, verified:HTMLInputElement}>} */ const bindings = new Map();
  /** @type {Reveal["evidence"]} */ let recorded = [];
  /** @param {unknown} v @returns {v is unknown} */
  const accept = v => v !== undefined;
  /** @param {string} path @param {unknown} [body] @param {string} [method] */
  const call = (path, body, method = "POST") => api(`/api/turn-review/${path}`, accept,
    body === undefined ? {} : { method, headers: {"content-type":"application/json"}, body: JSON.stringify(body) });
  /** @param {()=>Promise<void>} fn */
  const run = async fn => {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (error) { status("turn-status", error instanceof Error ? error.message : "Could not review this turn."); }
    finally { busy = false; }
  };
  /** @param {string[]} values @param {string} [chosen] */
  const choice = (values, chosen) => select(["", ...values], chosen);
  /** @typedef {{root:HTMLElement, duty:HTMLSelectElement, actor:HTMLSelectElement, refs:HTMLSelectElement[], entry:HTMLSelectElement}} Group */
  /** @type {Group[]} */ let groups = [];
  /** @type {HTMLSelectElement[]} */ let optionals = [];
  /** @param {Expectation["groups"][number]} [g] */
  function addGroup(g) {
    if (groups.length >= 16) return;
    const r = make("fieldset"); r.className = "field";
    r.append(make("legend", "Duty"));
    const duty = select(["written","intended","pending"],g?.duty);
    const who = select(["default",...roles],g?.actor ?? "default");
    const entry = choice(catalog,g?.entry);
    const ref = choice(catalog,g?.refs[0]);
    const refs = [ref];
    const refRoot = make("div");
    refRoot.append(labeled("Required reference",ref));
    const group = {root:r,duty,actor:who,refs,entry};
    const alternative = (value = "") => {
      if (refs.length >= 16) return;
      const n = choice(catalog,value), line = labeled("Acceptable alternative",n);
      refs.push(n);
      line.append(button("Remove alternative",() => { refs.splice(refs.indexOf(n),1); line.remove(); }));
      refRoot.append(line);
    };
    r.append(labeled("Duty source",duty),labeled("Responsible actor",who),refRoot,
      button("Add alternative",() => alternative()),labeled("Intended entry point, for omitted duties",entry),
      button("Remove duty",() => { groups = groups.filter(x => x !== group); r.remove(); }));
    for (const value of g?.refs.slice(1) ?? []) alternative(value);
    groups.push(group); node("turn-groups").append(r);
  }
  /** @param {string} [value] */
  function addOptional(value = "") {
    if (optionals.length >= 16) return;
    const n = choice(catalog,value), line = labeled("Optional reference",n);
    optionals.push(n); line.append(button("Remove optional reference",() => { optionals = optionals.filter(x => x !== n); line.remove(); }));
    node("turn-optionals").append(line);
  }
  /** @param {Expectation | null} e */
  function fill(e) {
    groups = []; optionals = [];
    node("turn-groups").replaceChildren(); node("turn-optionals").replaceChildren();
    field("turn-none").checked = !!e && e.certainty === "known" && !e.groups.length;
    field("turn-certainty").value = e?.certainty ?? "known"; actor.value = e?.actor ?? "unknown";
    const version = e?.version?.split(".") ?? [];
    ["turn-major","turn-minor","turn-patch"].forEach((id,i) => { field(id).value = version[i] ?? ""; });
    for (const g of e?.groups ?? []) addGroup(g);
    for (const r of e?.optional ?? []) addOptional(r);
  }
  /** @param {Turn} t */
  function show(t) {
    current = t; revision = t.revision; node("turn-work").hidden = false;
    status("turn-heading",`${t.client} · ${new Date(t.localTime).toLocaleString()} · turn ${t.ordinal} · ${t.cohort} · ${t.id.slice(0,8)}`);
    /** @type {HTMLElement} */ (node("turn-heading")).focus();
  }
  node("turn-add").addEventListener("click",() => addGroup());
  node("turn-optional").addEventListener("click",() => addOptional());
  node("turn-sample").addEventListener("click",() => void run(async () => {
    catalog = /** @type {string[]} */ (await call("catalog"));
    const t = /** @type {Sample} */ (await call("sample",{cohort:field("turn-cohort").value}));
    if (!t) { status("turn-status","No unsampled retained turns are available."); return; }
    expectation = null; readOnly = false; fill(null); show(t);
    node("turn-expect").hidden = false; node("turn-reveal").hidden = true; node("turn-evidence").hidden = true;
    status("turn-status","Identify the task in its client before saving expectations.");
  }));
  node("turn-expect").addEventListener("submit",event => {
    event.preventDefault();
    void run(async () => {
      if (!current || readOnly) return;
      if (field("turn-certainty").value === "known" && !groups.length && !field("turn-none").checked) throw new Error("Add a duty or confirm that none were required.");
      if (groups.length && field("turn-none").checked) throw new Error("Remove duties or clear the no duties selection.");
      const version = ["turn-major","turn-minor","turn-patch"].map(id => field(id).value);
      if (version.some(Boolean) && !version.every(v => /^\d{1,5}$/.test(v))) throw new Error("Enter all three version numbers or leave them empty.");
      const e = /** @type {Expectation} */ ({
        certainty: field("turn-certainty").value, actor: actor.value,
        version: version.every(Boolean) ? version.join(".") : null,
        groups: groups.map(g => ({duty:g.duty.value, refs:g.refs.map(r => r.value), ...(g.actor.value === "default" ? {} : {actor:g.actor.value}),
          ...(g.entry.value ? {entry:g.entry.value} : {})})),
        optional: optionals.map(o => o.value)
      });
      const result = /** @type {{revision:number,blind:boolean}} */ (await call("expectation",{id:current.id,revision,expectation:e},"PUT"));
      revision = result.revision; expectation = e;
      node("turn-reveal").hidden = false; node("turn-evidence").hidden = true;
      status("turn-status",result.blind ? "Expectations saved. Activity can now be revealed." : "Edited after reveal. This review is outside the blind cohort.");
    });
  });
  /** @param {Reveal | Resume} r */
  function displayEvidence(r) {
    const expectation = /** @type {Expectation} */ (r.expectation);
    node("turn-evidence").hidden = false;
    const list = node("turn-evidence-list"); list.replaceChildren();
    for (const e of r.evidence) list.append(make("li",`${e.reference ?? "Unresolved reference"} · ${e.evidence} · ${/^[a-f0-9]{64}$/.test(e.actor) ? `child ${e.actor.slice(0,8)}` : e.actor} · ${e.version ?? "version unknown"}`));
    if (r.truncated) list.append(make("li","Activity is truncated. Use an independent complete trace to confirm absence."));
    if ("boundaryKnown" in r && r.boundaryKnown === false) list.append(make("li","Turn boundaries are unclear. Verify activity independently."));
    if (!r.evidence.length) list.append(make("li","No recorded reference reads. Absence is unknown without an independent trace."));
    const checks = node("turn-checks"); checks.replaceChildren(); bindings.clear();
    const tokens = [...new Set(r.evidence.map(e => e.actor).filter(a => /^[a-f0-9]{64}$/.test(a)))];
    for (const token of tokens) {
      const saved = r.assessment?.bindings?.find(b => b.token === token)?.actor;
      const bind = select(["", ...roles.filter(a => a.startsWith("subagent-"))],saved);
      const verified = doc.createElement("input"); verified.type = "checkbox"; verified.checked = !!saved;
      bindings.set(token,{role:bind,verified});
      const box = make("fieldset"); box.className = "field"; box.append(make("legend",`Recorded child ${token.slice(0,8)}`),
        labeled("Match recorded child to responsible actor",bind),labeled("I verified this child in the client",verified));
      checks.append(box);
    }
    expectation.groups.forEach((g,i) => {
      const box = make("fieldset"); box.className = "field"; box.append(make("legend",`${g.refs.join(" or ")} · ${g.duty} · ${g.actor ?? expectation?.actor}`));
      const saved = r.assessment;
      const c = select(["unknown","observed","reuse","missing"],saved?.checks[i]); c.dataset.check = String(i);
      const cause = select(["unknown","skipped","trigger","link","ignored"],saved?.groupCauses?.[i] ?? saved?.cause); cause.dataset.cause = String(i);
      box.append(labeled("Result",c),labeled("Cause of confirmed gap",cause));
      for (const [key,label] of /** @type {[string,string][]} */ ([["complete","I verified a complete trace for this missing duty"],["reused","I independently verified applicable guidance was available"],
        ["defect","I independently verified access missing from telemetry"],["actor","I independently verified the responsible actor in the client"]])) {
        const input = doc.createElement("input"); input.type = "checkbox"; input.dataset[key] = String(i);
        input.checked = key === "actor" ? !!saved?.verifiedActors?.includes(g.actor ?? expectation.actor) :
          !!(key === "defect" ? saved?.defects : saved?.[key === "complete" ? "complete" : "reused"])?.includes(i);
        box.append(labeled(label,input));
      }
      checks.append(box);
    });
    const readRoot = node("turn-read-judgments"); readRoot.replaceChildren();
    const seen = new Set();
    for (const e of r.evidence) {
      if (!e.reference || e.evidence !== "access" || expectation.version && e.version !== expectation.version ||
          e.actor !== "parent" && !tokens.includes(e.actor)) continue;
      const role = bindings.get(e.actor)?.role.value || e.actor;
      const key = JSON.stringify([e.actor,e.reference]); if (seen.has(key)) continue; seen.add(key);
      const saved = r.assessment?.reads?.find(x => x.actor === role && x.reference === e.reference);
      const choices = expectation.optional.includes(e.reference)
        ? ["unclassified","helpful","optional"] : ["unclassified","helpful","unnecessary","optional"];
      const c = select(choices,saved?.judgment);
      c.dataset.reference = e.reference; c.dataset.actor = e.actor;
      readRoot.append(labeled(`${e.reference} · ${/^[a-f0-9]{64}$/.test(e.actor) ? `child ${e.actor.slice(0,8)}` : e.actor}`,c));
    }
    recorded = r.evidence;
    updateReadChoices();
    field("turn-outcome").value = r.assessment?.outcome ?? "unclear";
    field("turn-usefulness").value = r.assessment?.usefulness ?? "unknown";
    node("turn-assess").hidden = false;
    for (const control of node("turn-assess").querySelectorAll("input,select,button")) {
      const element = /** @type {HTMLInputElement} */ (control);
      element.disabled = readOnly;
    }
    node("turn-save-assess").hidden = readOnly;
  }
  function updateReadChoices() {
    if (!expectation) return;
    const checks = [...node("turn-checks").querySelectorAll("select[data-check]")].map(n => /** @type {HTMLSelectElement} */ (n).value);
    const roleFor = (/** @type {string} */ actor) => bindings.get(actor)?.role.value || actor;
    const required = new Set();
    expectation.groups.forEach((g,i) => {
      if (checks[i] !== "observed") return;
      const match = recorded.find(e => e.evidence === "access" && (!expectation?.version || e.version === expectation.version) &&
        e.reference && g.refs.includes(e.reference) &&
        roleFor(e.actor) === (g.actor ?? expectation?.actor));
      if (match) required.add(JSON.stringify([match.actor,match.reference]));
    });
    for (const select of node("turn-read-judgments").querySelectorAll("select")) {
      const field = /** @type {HTMLSelectElement} */ (select);
      if (field.parentElement) field.parentElement.hidden = required.has(JSON.stringify([field.dataset.actor,field.dataset.reference]));
    }
  }
  node("turn-assess").addEventListener("change",updateReadChoices);
  node("turn-reveal").addEventListener("click",() => void run(async () => {
    if (!current) return;
    const r = /** @type {Reveal} */ (await call("reveal",{id:current.id,revision}));
    revision = r.revision; expectation = r.expectation; displayEvidence(r);
    node("turn-reveal").hidden = true;
    status("turn-status","Activity revealed. Changes to expectations leave the blind cohort.");
    /** @type {HTMLElement} */ (node("turn-evidence-title")).tabIndex = -1;
    /** @type {HTMLElement} */ (node("turn-evidence-title")).focus();
  }));
  node("turn-assess").addEventListener("submit",event => {
    event.preventDefault();
    void run(async () => {
      if (!current || !expectation || readOnly) return;
      const area = node("turn-checks");
      const selects = (/** @type {string} */ selector) => [...area.querySelectorAll(selector)].map(n => /** @type {HTMLInputElement} */ (n));
      const list = (/** @type {string} */ key) => selects(`input[data-${key}]:checked`).map(n => Number(n.dataset[key]));
      const matched = [...bindings].filter(([,b]) => b.role.value && b.verified.checked)
        .map(([token,b]) => ({actor:b.role.value,token}));
      if ([...bindings.values()].some(b => !!b.role.value !== b.verified.checked)) throw new Error("Verify each child assignment or clear it.");
      if (new Set(matched.map(b => b.actor)).size !== matched.length) throw new Error("Assign each child to a different actor.");
      const expected = expectation;
      const verifiedActors = [...new Set([...list("actor").map(i => expected.groups[i]?.actor ?? expected.actor),
        ...matched.map(b => b.actor)])].filter(a => a !== "unknown");
      const classified = [...node("turn-read-judgments").querySelectorAll("select")].map(n => /** @type {HTMLSelectElement} */ (n))
        .filter(n => n.value !== "unclassified" && !n.parentElement?.hidden).map(n => ({reference:n.dataset.reference,
          actor:matched.find(b => b.token === n.dataset.actor)?.actor ?? n.dataset.actor,judgment:n.value}));
      if (classified.some(r => r.actor !== "parent" && !matched.some(b => b.actor === r.actor)))
        throw new Error("Match and verify the child before saving its read judgment.");
      const assessment = {
        bindings:matched,
        checks: selects("select[data-check]").map(n => n.value), groupCauses: selects("select[data-cause]").map(n => n.value),
        cause:"unknown", outcome:field("turn-outcome").value, usefulness:field("turn-usefulness").value,
        complete:list("complete"), reused:list("reused"), defects:list("defect"), verifiedActors,
        reads:classified
      };
      const r = /** @type {{revision:number}} */ (await call("assessment",{id:current.id,revision,assessment},"PUT"));
      revision = r.revision; status("turn-status","Assessment saved.");
    });
  });
  node("turn-refresh").addEventListener("click",() => void run(async () => {
    const summary = /** @type {Summary} */ (await call("summary"));
    const rows = summary.references;
    const out = node("turn-summaries"); out.replaceChildren();
    const percent = (/** @type {number | null} */ n) => n === null ? "unknown" : `${Math.round(n*100)}%`;
    const counts = (/** @type {Record<string,number>} */ values) => Object.entries(values).map(([name,n]) => `${name} ${n}`).join(", ");
    if (summary.excluded) out.append(make("p",`Excluded after edits: ${summary.excluded}`));
    for (const row of summary.reads) {
      out.append(make("p",`${row.reference} · ${row.client} · ${row.role} · ${row.cohort} · ${row.version ?? "version unknown"} · ${row.required} required · ${row.helpful} helpful · ${row.unnecessary} unnecessary · ${row.optional} optional · ${percent(row.unnecessaryRate)} unnecessary · ${row.repeats} repeats`));
    }
    /** @param {string} id */
    const open = id => void run(async () => {
      catalog = /** @type {string[]} */ (await call("catalog"));
      const r = /** @type {Resume} */ (await call(`resume?id=${id}`));
      readOnly = r.expired; expectation = r.expectation; fill(expectation); show(r);
      node("turn-expect").hidden = readOnly; node("turn-reveal").hidden = r.revealed || !expectation;
      node("turn-evidence").hidden = true;
      if (r.revealed) displayEvidence(r);
      status("turn-status",readOnly ? (r.assessment ? "This review is read only." : "This unfinished review expired and is read only.") : "Review opened.");
    });
    for (const revealed of [false,true]) {
      const pending = summary.pending.filter(row => (row.phase === "assessment") === revealed);
      if (!pending.length) continue;
      out.append(make("h3",revealed ? "Revealed reviews awaiting assessment" : "Unfinished blind reviews"));
      for (const row of pending) {
        const line = make("p",`${row.client} · ${new Date(row.localTime).toLocaleString()} · turn ${row.ordinal} · ${row.cohort} · ${row.phase}${row.expired ? " · expired, read only" : ""} `);
        line.append(button(`Resume ${row.id.slice(0,8)}`,() => open(row.id)));
        out.append(line);
      }
    }
    for (const row of summary.cohorts) {
      const line = make("p",`${row.client} · ${row.role} · ${row.cohort} · ${row.version ?? "version unknown"} · ${row.duty} · ${row.tasks} task${row.tasks === 1 ? "" : "s"}`);
      const { found, missing, unknown } = row.score;
      if (found + missing) line.append(` · ${found} of ${found + missing} found`);
      if (found + missing + unknown) line.append(` · ${unknown} unknown · possible ${percent(row.score.min)} to ${percent(row.score.max)}`);
      if (row.duty === "none" || row.duty === "uncertain") {
        for (const id of row.turns) line.append(button(`Review ${id.slice(0,8)}`,() => open(id)));
      }
      out.append(line);
    }
    for (const row of rows) {
      const section = make("section"); section.className = "sect";
      section.append(make("h3",`${row.reference} · ${row.client} · ${row.role} · ${row.duty} · ${row.cohort} · ${row.version ?? "version unknown"}`),
        make("p",`Resolved ${percent(row.score.resolved)} · possible ${percent(row.score.min)} to ${percent(row.score.max)} · ${row.fresh} fresh · ${row.reuse} reused · ${row.score.missing} missing · ${row.score.unknown} unknown · ${row.defects} collection defects`),
        make("p",`Entry: ${row.entry}${row.alternatives.length ? ` · alternatives: ${row.alternatives.join(", ")}` : ""} · outcomes: ${counts(row.outcomes)} · usefulness: ${counts(row.usefulness)}`));
      for (const [cause,ids] of Object.entries(row.causeTurns)) {
        const line = make("p",`${cause}: ${ids.length} · `);
        for (const id of ids) line.append(button(`Review ${id.slice(0,8)}`,() => open(id)));
        section.append(line);
      }
      const links = make("p","Reviewed turns: ");
      for (const id of row.turns) links.append(button(`Review ${id.slice(0,8)}`,() => open(id)));
      section.append(links); out.append(section);
    }
    status("turn-status",summary.cohorts.length || summary.pending.length ? "Review summaries loaded." : "No blind assessments yet.");
  }));
}
