# Codebase design

Use the repository's names. Start with one real caller and the behavior it needs. For a local cleanup, keep the current API and test the behavior that must survive. Stop there if ownership and callers stay the same.

## Principles

For a change of ownership, trace one real caller through the proposed interface. Identify which domain enforces the rule, the allowed direction of dependencies and what the language can enforce at compile time versus what the adapter must validate at runtime. Apply [architecture and code hygiene](../../engineering/references/architecture-hygiene.md) when moving, combining or removing responsibilities.

When a caller gains access to a resource or input crosses a trust boundary, apply [secure design](../../engineering/references/secure-design.md) before choosing the interface.

- What must callers know about inputs, ordering, state, failures and cost? Which callers, including external consumers, change?
- Who maintains the invariant if a dependency times out, returns invalid data or succeeds twice? Keep transport details with the code that handles them.
- Can an existing operation express the contract? Add a layer only to solve a demonstrated problem, such as two consumers implementing the same policy differently. Compare the cost of changing callers with the cost of the new dependency.
- How will a caller observe success and failure? Exercise the public operation and a realistic failing dependency. Preserve checks for guarantees that a substitute cannot exercise.

For competing designs, compare alternatives against the same caller and failure case. State the recommendation, migration risk and evidence that would change the decision. For a requested independent exploration use [alternative interfaces](codebase-design/DESIGN-IT-TWICE.md). Before consolidating related code, check [dependency and test choices](codebase-design/DEEPENING.md).
