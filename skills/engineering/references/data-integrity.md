# Data integrity and concurrency

Follow the changed operation from caller to durable state and back. Identify the invariant, competing writers, scope, commit point and recovery owner. Use only the checks relevant to that operation.

## Writes and conflicts

- Distinguish omitted fields from explicit null, false, zero and empty values. Validate allowed changes. For independent fields use an atomic partial update. For coupled fields enforce the invariant in one transaction or use a version check with explicit conflict handling. Guard concurrent first creation with a storage constraint.
- Test the actual storage guarantee with independent clients. Pause an edit after reading, commit a second edit, then release the first. Reverse the order. For example, changing a workspace must preserve a concurrent refusal of sharing. Check a fresh read, derived views and the response. A process-local lock cannot cover a second process.
- Bind operations to the originating identity and revision. Recheck permissions before delayed writes. Reject stale results after a scope change. Roll back only the failed operation's effects.

## Interrupted or repeated work

- Define what happens when the same message arrives twice, success is lost after commit, a worker crashes, or cancellation comes before the first result. Choose the smallest sufficient transaction, idempotency key, durable handoff or reconciliation step. Bound retries and give acquired resources one cleanup owner.
- For multi-store replacement, keep the last valid revision visible until its replacement is complete. Exercise interruption between writes and restart. Verify both authoritative and derived state, including indexes, caches, cleanup and deletion. Check that replay cannot resurrect removed data.
- For migrations, test supported old data and mixed versions on disposable copies. Verify counts, identities, units and semantic invariants before and after. Demonstrate resumability and a viable restore or forward repair. Never rehearse on user or production records.

Force ordering with barriers, deferred responses or explicit events. Avoid sleeps. An assertion that only counts successful requests will miss a lost update.
