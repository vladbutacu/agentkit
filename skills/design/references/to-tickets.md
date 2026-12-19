# To Tickets

Convert an approved plan into **tickets** with acceptance criteria and blocking edges. Consume an approved plan here rather than starting another planning workflow; `instructions/skill-composition.md` in the agentkit repository names the planning owner.

Use local Markdown by default in the feature workflow. For standalone ticket requests, follow the project's existing tracker and label conventions, or use local Markdown if none are established. Confirm the destination before publishing externally.

Do not include specific file paths or code snippets in a ticket. Describe the behavior and acceptance criteria in prose so the ticket remains independent of implementation details.

## Process

### 1. Gather context

Work from whatever is already in the conversation context. If the user passes a reference (a spec path, an issue number or URL) as an argument, fetch it and read its full body and comments.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, hand the exploration to the `scout` subagent, which returns only the current state of the area, the prefactoring opportunities, and the glossary terms and ADRs that apply. When the subagent is not installed, explore yourself. Ticket titles and descriptions should use the project's domain glossary vocabulary, and respect ADRs in the area you're touching.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft vertical slices

Break the work into **tracer bullet** tickets.

<vertical-slice-rules>

- Each slice cuts a narrow, complete path through every layer (schema, API, UI, tests). A horizontal slice of one layer cannot be demoed or verified alone, so it is not a tracer bullet
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- A slice that cannot fail on its own is too small: merge it into its neighbour
- Any prefactoring should be done first

</vertical-slice-rules>

Separate work prerequisites from integration order using the [ticket contract](#ticket-contract).

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own ticket blocked by the expand, keeping CI green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a ticket blocked by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them share an integration branch that all block a final integrate-and-verify ticket; green is promised only there.

Carry the plan's failure and recovery cases into the responsible ticket. If a change spans a producer and consumer, assign one owner the integrated check and make its prerequisites explicit. Name the [integration owner and handoff order](../../engineering/references/executing-plans.md#coordinate-writers) for shared outputs. Keep independent work unblocked.

### 4. Quiz the user

For a feature-work handoff, save the local draft tickets and capture the proposal using the [ticket handoff](../../engineering/references/executing-plans.md#ticket-handoff) before presenting the breakdown.

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Dependencies and priority**: what gates implementation, what gates only integration and which ready work takes priority
- **What it delivers**: the end-to-end behaviour this ticket makes work

Ask for one decision on the breakdown, including any unresolved questions about granularity and dependencies. Reuse explicit approval for the identical captured breakdown. Follow the [ticket handoff](../../engineering/references/executing-plans.md#ticket-handoff) for changes.

### 5. Publish the tickets to the configured tracker

Publish the approved tickets. **How** depends on the agreed project tracker; the tickets are the same either way, only the shape of the blocking edges changes:

- **Local files** follow the [ticket contract](#ticket-contract) and the [feature workflow’s ignore convention](feature-work.md).
- **External trackers** get one issue per ticket. Record the mapping to local IDs, then link blockers using native relationships or the issue body. Preserve integration order separately. Use the project's agent-ready label when available. If the source was an issue, make the tickets its sub-issues.

Leave any parent issue unchanged. Its status is outside what this skill publishes.

## Ticket contract

Save one ticket per file in `.scratch/<feature-slug>/issues/<ID>-<slug>.md`. Use lowercase letters and digits separated by single hyphens for the slug. Keep IDs stable across edits and removals. Use `01` through `99`, then `100` onward. Gaps are valid. Match the heading exactly to the ID. Reserve `README.md` and `notes.md` for notes. Other Markdown and all names starting with a number must be valid tickets.

- **Blocked by** lists tickets that must be complete before implementation. Use `None (can start immediately)` for no blockers.
- **Integrate after** lists additional tickets that gate integration only. Omit the line if empty. For example, ticket `09` can start before `72` and `84` if it lists them only under `Integrate after`.
- Separate IDs with commas, semicolons or `and`. References can point in either numeric direction. Reject missing or repeated IDs, self references and cycles across both lists.
- **Priority** is optional. Order each ready queue by `P0`, `P1`, and so on, then unranked work. Break ties by numeric ID.

Use each field once. Keep criteria above the final **Done** entry. The [approval snapshot](../../engineering/references/executing-plans.md#ticket-handoff) allows status changes, checkbox progress and appended completion evidence. Other changes require renewed approval.

From this skill’s folder, run `node scripts/to-tickets/validate-tickets.mjs <issues-folder>` before handoff. Fix every reported problem. For scheduling, pass `--ready <issues-folder>` and supply reconciled evidence on standard input as JSON, for example `{"09":"completed","72":"integrated"}`. Use `completed` for accepted work and `integrated` once that work is verified in the target checkout. Omit unverified IDs. The command trusts this input. It returns `implement` for uncompleted tickets whose blockers are complete and `integrate` for completed tickets whose predecessors in both lists are integrated.

<local-ticket-template>

# <ID>: <Ticket title>

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective, not a layer-by-layer implementation list.

**Blocked by:** the numbers of the tickets that gate this one, or "None (can start immediately)".

**Integrate after:** 72, 84

**Priority:** P1

**Status:** ready-for-agent

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

**Done:** _append only after acceptance, with evidence and the result_

</local-ticket-template>

<issue-template>

## Parent

A reference to the parent issue on the tracker (if the source was an existing issue, otherwise omit this section).

## What to build

The end-to-end behaviour this ticket makes work, from the user's perspective, not layer-by-layer implementation.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2

## Blocked by

- A reference to each blocking ticket, or "None (can start immediately)". Omit this section when blockers were set as native edges.

</issue-template>
