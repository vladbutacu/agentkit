# Frontend quality gates

Apply relevant checks within the requested scope. During review or planning, observe and report only. Leave files, caches and application data unchanged. During implementation, exercise data writes only in an authorized test environment.

## Evidence

Inspect the rendered interface in a browser with representative data. Compare the first screen to the brief or existing design. When implementing material layout changes, capture the primary view when permitted. For a reference match, compare both renders at the same viewport and theme with comparable content, including sections below the fold and controls in populated and empty states.

If browser access is unavailable, inspect code and available artifacts. Mark visual evidence and any untested interactions as unverified. Report material findings or changes, constraints preserved, checks performed and remaining gaps. For changes, use [engineering verification](../../engineering/references/verification.md) for project checks and completion claims.

## Functional

- Existing behavior/data flows remain intact unless intentionally changed.
- Links, controls, forms, dialogs, menus, navigation, and critical states remain usable.

For controls that load or save asynchronously, inspect existing evidence in review. During implementation, test the affected transition through the mounted control. Delay a result past a selection change, then reject or complete it. Only the current request may change the new view. Keep the draft and surface a failed save. Show success only after confirmation, distinguish a failed refresh from a failed write and roll back only the failed optimistic operation. Where subscriptions change, remount and verify one action per event. Skip these checks for purely visual edits.

## Responsive

- Inspect the intended viewport sizes. For a desktop-only surface, check a typical desktop window and a narrower supported window. Include touch and mobile checks when those targets are in scope.
- Check that primary controls remain reachable as the window resizes and horizontal scrolling stays within regions that need it, such as wide tables.
- Check long labels, realistic data, and dense states. Inspect relevant interactive states, including menus, dialogs, focus and hover, and empty, loading, and error states.

## Accessibility

- Keyboard navigation and visible focus remain viable.
- Interactive controls have meaningful accessible names.
- Color is not the only state indicator and contrast is appropriate.
- Reduced-motion preference is respected.
- Form errors are associated with fields and understandable.

## Visual quality

- On the first screen, identify the primary task and action. Check that heading weight, alignment, and placement give them priority over supporting metadata.
- Inspect typography, measure, spacing, alignment, and density using actual content lengths. Related records should be easy to scan and compare.
- Question each repeated panel, badge, and decorative effect. Flag elements that add no information, grouping, or useful feedback. Preserve visual choices grounded in the brand or subject.
- Empty, loading, and error states keep the user oriented and make the next available action clear.

The rendered removal check draws on [MengTo’s No AI Design Slop](https://github.com/MengTo/Skills/blob/ce62413effcfca620acaa36b983bb97732c562b8/agent-skills/ui/no-ai-design-slop/SKILL.md).

## Interface copy

Check whether the task remains clear without section introductions and helper paragraphs. Flag redundant copy and unclear headings, control labels, units or placement. A button labeled “Import results.json” gives the action and file format together.

Inspect the full rendered page, including text generated from data, below-the-fold sections, disclosures, and dialogs. Check for repeated metrics across the overview and its disclosures, ambiguous zero or unavailable states, and missing denominators or scope that change the meaning. Keep validation errors, irreversible consequences, and instructions necessary to act or use assistive technology.

## Performance/engineering

For a final interface audit, use Frontend Design Audit (`frontend-design-audit`) when available. For React/Next.js, apply relevant Vercel React rules. Avoid obvious waterfalls, unnecessary client code/oversized imports, needless rerenders, and layout-shifting/unnecessarily heavy assets introduced by the change.

## Motion

- Motion communicates state/change or creates one deliberate focal moment.
- Dismissals feel quicker than entrances where appropriate.
- Staggers do not make the UI wait for itself.
- Content remains understandable with motion disabled.
