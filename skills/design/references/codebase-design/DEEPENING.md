# Consolidating related behavior

Use the [design principles](../codebase-design.md#principles) to decide whether shared ownership simplifies the caller's job. Preserve the project's vocabulary and boundaries.

| Dependency | Useful check |
| --- | --- |
| Local computation | Exercise the result directly with a boundary input. |
| Local storage | Use a disposable instance for transactions, ordering or locking. A substitute can check logic that needs none of those guarantees. |
| Remote service you own | Reuse the existing client. Where the application owns a port, exercise the production HTTP or queue adapter and use an in-memory adapter to drive failure paths. Check the real transport contract separately. |
| Third-party service | Inject a controlled response through the existing client boundary. Verify payload and failure mapping without contacting the provider. |

Test the combined behavior before retiring redundant tests. Keep distinct failure cases. Avoid exposing internals solely for tests.
