# Repository audit

Audit the requested folder or package, or the whole repository when no scope is given. Report findings without changing files.

## Map the repository

Read the README, build and deployment configuration, dependencies, entry points, and relevant tests. Identify the expected load, from a single local user to multiple users and processes. Judge concurrency and scale against that load.

Trace the main flows from input through storage to output. Read the full paths that handle user input, money, authentication, data writes, background jobs, or shared state. On large repositories, go deepest where a failure would have the biggest impact and disclose what you did not read.

## Inspect in order

1. **Correctness.** Look for wrong results, crashes, overlooked edge cases, caller contract mismatches, and the same rule applied inconsistently.
2. **Safety.** Look for security and data integrity risks such as missing validation, injection, weak randomness, exposed secrets, swallowed errors, and partial writes.
3. **Load.** Check for races, repeated work across processes, unbounded growth, per-item queries, quadratic work, and state that workers need to share.
4. **Tests.** Find risky behavior without a test that would fail when it breaks. Prefer a focused regression test to a coverage target.
5. **Speed.** Identify material slowdowns under the expected workload. Rank small improvements as suggestions.
6. **Simplicity.** Delete dead code, unused flags and options, and speculative features. Point to the existing helper to keep when logic duplicates. Check whether the standard library or a platform feature can replace custom code or a dependency. Flag single-implementation interfaces, single-product factories, and pass-through wrappers. Merge near-copies that must change together. Split code only when it has separate responsibilities.

## Verify findings

Give every finding a concrete case that demonstrates the problem. Read connected callers and tests and cite the relevant file and line. Before declaring code unused, search the whole tree for callers, tests, fixtures, configuration, and string or dynamic references. Respect a `shortcut:` or legacy `ponytail:` comment that states its limit unless the expected load crosses that limit.

Propose the smallest fix that works. Prefer deletion and flag style differences only when they cause a concrete problem. Keep security findings defensive.

## Report

Use short, plain sentences and explain unfamiliar terms. Open with **What this repo does** and the assumed load. Group findings by consequence:

- **Must fix** for bugs, security or data loss risks, and failures under expected load.
- **Should fix** for missing tests on risky behavior, material slowdowns, duplication, and code with unnecessary or mixed responsibilities.
- **Nice to have** for small speed or simplification wins.

Put the most important findings first. Skip empty groups and number findings continuously. Report at most 20 and say how many lower-priority findings you left out.

Give each finding a title and a file and line, then cover four points:

- **What this is** explains what the cited code does.
- **Problem** describes the concrete failure or unnecessary work.
- **Fix** gives the smallest viable change.
- **If we skip it** explains the consequence.

Close with **Verdict**, **Lean** when there are defensible estimates of lines or dependencies that could be removed, and **Not checked** for gaps in reading or verification. If no findings hold up, say so and state what you checked.
