# To Tickets

Convert an approved plan into **tickets** with acceptance criteria and blocking edges. Consume an approved plan here rather than starting another planning workflow; `instructions/skill-composition.md` in the agentkit repository names the planning owner.

Use local Markdown by default in the feature workflow. For standalone ticket requests, follow the project's existing tracker and label conventions, or use local Markdown if none are established. Confirm the destination before publishing externally.

Do not include specific file paths or code snippets in a ticket: they go stale fast. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it and note briefly that it came from a prototype. Trim it to the decision-rich parts.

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

Give each ticket its **blocking edges**: the other tickets that must complete before it can start. A ticket with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own ticket blocked by the expand, keeping CI green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a ticket blocked by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them share an integration branch that all block a final integrate-and-verify ticket; green is promised only there.

### 4. Quiz the user

For a feature-work handoff, save the local draft tickets and capture the proposal using the [ticket handoff](../../engineering/references/executing-plans.md#ticket-handoff) before presenting the breakdown.

Present the proposed breakdown as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **What it delivers**: the end-to-end behaviour this ticket makes work

Ask the user:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?

Iterate until the user approves the breakdown.

### 5. Publish the tickets to the configured tracker

Publish the approved tickets. **How** depends on the agreed project tracker; the tickets are the same either way, only the shape of the blocking edges changes:

- **Local files** → write one file per ticket under `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` in dependency order (blockers first). Each file's "Blocked by" lists the ticket numbers it depends on, such as `01, 03`. Use the per-ticket file template below: one ticket per file, never a single combined file. Then run `node scripts/to-tickets/validate-tickets.mjs <project>/.scratch/<feature-slug>/issues` from this skill's folder, where `<project>` is the absolute path of the project root, and fix every problem it reports. It rejects file paths and code fences, so a prototype snippet inlined under the exception above needs a manual check instead. Reuse the [feature workflow's ignore convention](feature-work.md).
- **A real issue tracker (GitHub, Linear, …)** → publish one issue per ticket in dependency order (blockers first) so each ticket's blocking edges can reference real identifiers. Use the platform's native blocking relationship where it has one; otherwise set each ticket's "Blocked by" to the blocking issues. If the source was an existing issue, make each ticket its sub-issue using the tracker's native relationship. Apply the established agent-ready label when one exists; the tickets are agent-grabbable by construction.

`executing-plans.md` in the `engineering` skill works the **frontier**: for a purely linear chain that means top to bottom.

Leave any parent issue unchanged. Its status is outside what this skill publishes.

<local-ticket-template>

# <NN>: <Ticket title>

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective, not a layer-by-layer implementation list.

**Blocked by:** the numbers of the tickets that gate this one, or "None (can start immediately)".

**Status:** ready-for-agent

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

**Done:** _appended by the executor: the commits, and one line on what landed_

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
