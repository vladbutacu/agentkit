# Architecture and code hygiene

Follow one changed responsibility through its callers, runtime dependencies and tests. Limit the review to the affected path. Use the repository's language versions, conventions and supported runtimes.

## Choose an owner

- Identify who owns each rule, mutable value and resource lifetime. Follow imports in both directions. Separate runtime cycles from type-only references. Keep transport, persistence and platform decisions at the relevant adapter. Compose dependencies where their lifetime begins.
- Give repeated rules that must change together one owner. For example, classify records once through a shared contract if both import and export must agree. Keep coincidentally similar policies separate. Test each real consumer with the same counterexample.
- Split a large module only when responsibilities have different reasons to change or different lifetimes. Prefer deleting a forwarding layer when it hides no decision. Preserve callers' error, ordering and performance contracts.

## Check the language boundary

Look for actual ways a caller can bypass the contract. In typed code, compare assertions, handwritten duplicate types and ignored results with the implementation. For example, an async function accepted by a void callback can announce success before persistence. In dynamic code, check unrestricted keyword arguments, mutable defaults, coercion and silent fallbacks. For resource-owning code, check lifetime, ownership transfer and cleanup on every exit. Prefer an existing type, standard library facility or validated boundary over another abstraction.

## Prove removal

Trace from real entry points and search the whole tree for aliases, strings, generated clients, plugin manifests, reflection, packaging, public consumers and tests. A formatter registered by name can have no static caller. Keep the export and exercise the packaged loader. If callers outside the repository are unknown, report that uncertainty.

Before deleting a test-only path, move useful assertions to the live interface and prove a broken implementation fails them. Remove obsolete exemptions, dependency declarations and action claims with the path. Use the smallest existing import, type, lint or contract check that would catch the same regression.
