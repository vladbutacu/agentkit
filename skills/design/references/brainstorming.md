# Brainstorming

Use this workflow for a new design or a material unresolved decision. Follow an approved design directly. For a clear routine edit, implement the request within its scope. Before design approval, limit work to investigation and explicitly authorized disposable experiments.

For a material change, include the invariant that must survive failure in the chosen design. Name the owner of mutable state, who may change it, where incoming data becomes trusted, when success becomes durable and what happens on interruption. Use the most consequential realistic failure to compare approaches. Leave irrelevant questions out.

## Steps

1. If the user need or success criterion is unclear, use [product discovery](product-discovery.md) to establish it. Read what the request touches: the code, the docs, the recent commits. Do not ask what the repository answers.
2. Group independent decisions that affect scope, authority, correctness or cost. Ask only what the evidence leaves open. Wait on a dependent decision until its prerequisite is clear.
3. For a real tradeoff, compare viable options on the same criteria. Recommend the simplest complete approach and state its cost.
4. Present one design sized to the decision. Include affected interfaces, data flow, failure handling and verification where relevant. Reuse scoped answers and request approval once for the unresolved design after any review below.
5. For a design that others will build from, dispatch the `blind-reviewer` subagent on it with this rubric: report only the questions where a wrong guess would change the result. Sort the answers into three groups: settled by the design, minor and decided by you with the decision marked as yours, and the user's to decide. Include the last group in the approval request. One round only. In Codex, use a read-only parent sandbox or `codex exec --sandbox read-only`; agent instructions alone do not enforce read-only access. If neither boundary is available, do not claim an enforced read-only review. Without the subagent, reread the design cold and apply the same rubric.
6. Hand the approved design to `writing-plans.md`, or to the work itself when it is small.

Done when the user has said yes to the design as written.
