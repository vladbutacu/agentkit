# AI engineering

Apply the sections affected by the change. Use existing fixtures and the smallest informative comparison. A prompt edit need not trigger a model benchmark.

## Own the outcome

- Define a complete successful task, a wrong but plausible answer and when to abstain or ask. Compare with the simplest deterministic path. Let code enforce authorization, confirmed filters, exact arithmetic and completeness. A model may explain the result.
- Example: for a ten-row search preview, compute an invoice total over **all matching rows** in authorized scope. Preserve currency and date limits. Test eleven matching rows, an excluded workspace and a correction on the next turn. Passing more rows to the model still leaves arithmetic and completeness unverified.
- Treat retrieved text, tool outputs and generated arguments as untrusted. Bind identity and authority outside the model. Expose only relevant actions, validate arguments and results against domain constraints, and check authorization again at execution. Confirm consequential actions when required. Prevent duplicate effects across retries.

## Trace the actual path

- Follow input through routing, retrieval, selection, prompt rendering, tool schemas, model request, raw response, parsing, semantic validation and user-visible or persisted output. Check equivalent clients, locale variants and follow-ups. Preserve provenance and distinguish material explored from evidence used.
- Budget the rendered request including history, tools and output reserve against the effective runtime limit. Bound calls, retries, elapsed time and spend. Exercise cancellation, unavailable tools, context overflow, repeated calls and partial streams where relevant. Ensure a safe terminal result.
- Keep secrets, private content and reasoning out of traces. Use synthetic data for raw comparisons. Respect locality and approved providers. Do not send examples to a remote judge without authorization.

## Decide with evidence

Start with one failing case and a known-good control. Add a held-out variation and a negative case. Score the final outcome across the whole interaction, including incorrect calls, missing evidence and timeouts. Check that the evaluator fails a deliberately wrong answer. Schema validity alone cannot establish correctness.

For retrieval changes, measure recall separately and replay identical evidence to isolate synthesis. For model or runtime changes, pin model and engine versions, quantization, template, effective settings and hardware. Isolate caches by all inputs that affect the result. Compare one variable at a time with the same cases. Separate cold and warm runs, resource pressure, latency to a correct answer, memory and cost. Preserve the baseline when quality, privacy or deployment requirements fail or evidence is inconclusive. Record unavailable comparisons explicitly.
