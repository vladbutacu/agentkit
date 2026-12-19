# Frontend workflow

Lead UI work below the feature-work trigger in `instructions/global.md`. When [feature-work](../../design/references/feature-work.md) coordinates a complex feature, use the relevant frontend steps within its current stage and carry their findings into that stage.

## Mode

Choose from the request before using tools. Read only the matching section and the [quality gates](qa-gates.md). If authority to edit is unclear, stay in review. Specialist advice never expands scope.

- **Review** for critique, audit, planning or a proposal. For a plan, consult only the [design guidance](workflow/design.md) through the visual brief. Stop at the proposal without implementing or prototyping.
- **Repair** for a bounded fix. For a review with selected fixes, review first and repair only the authorized findings.
- **Design** for a new interface, redesign or broader improvement. Preserve existing behavior and content unless the brief changes them.

## Review

Inspect the target, neighboring patterns and available evidence without changing files or application data. Use existing tools and safe observations only. Report each finding with the location, observed behavior, impact and suggested remedy. Separate inferred risks from reproduced defects. Stop here for review-only requests.

## Repair

Inspect the affected component, callers and local conventions. Reproduce the issue and follow [TDD](../../engineering/references/tdd.md) for behavior changes. Make the smallest authorized correction. Recheck the failing state and affected interactions against the quality gates. Report unrelated findings separately. Stop here.

## Design

Follow [the design steps](workflow/design.md) and check the result against the shared quality gates.
