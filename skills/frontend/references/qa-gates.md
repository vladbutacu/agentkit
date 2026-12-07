# Frontend quality gates

Apply the gates relevant to the task. In CREATE and IMPROVE modes, material findings are fix-now items. In REVIEW, report them instead of editing unless the user asked for fixes.

## Functional

- Existing behavior/data flows remain intact unless intentionally changed.
- Links, controls, forms, dialogs, menus, navigation, and critical states remain usable.

## Responsive

- Inspect the intended viewport sizes. For a desktop-only surface, check a typical desktop window and a narrower supported window. Include touch and mobile checks when those targets are in scope.
- Keep primary controls reachable as the window resizes. Contain horizontal scrolling to regions that need it, such as a wide table.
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
- Question each repeated panel, badge, and decorative effect. Remove it if it adds no information, grouping, or useful feedback. Preserve visual choices grounded in the brand or subject.
- Empty, loading, and error states keep the user oriented and make the next available action clear.

The rendered removal check draws on [MengTo’s No AI Design Slop](https://github.com/MengTo/Skills/blob/ce62413effcfca620acaa36b983bb97732c562b8/agent-skills/ui/no-ai-design-slop/SKILL.md).

## Interface copy

Hide section introductions and helper paragraphs on the rendered screen. Delete copy that adds no information the user needs. If the task becomes unclear, first fix the heading, control label, unit, or placement. A button labeled “Import results.json” gives the action and file format together.

Inspect the full rendered page, including text generated from data, below-the-fold sections, disclosures, and dialogs. Give each metric one home across the overview and its disclosures. Use distinct states for zero and unavailable, and attach denominators or scope to the value when they change its meaning. Keep validation errors, irreversible consequences, and instructions necessary to act or use assistive technology.

## Performance/engineering

For React/Next.js, apply relevant Vercel React rules rather than rewriting indiscriminately. Avoid obvious waterfalls, unnecessary client code/oversized imports, needless rerenders, and layout-shifting/unnecessarily heavy assets introduced by the change.

## Motion

- Motion communicates state/change or creates one deliberate focal moment.
- Dismissals feel quicker than entrances where appropriate.
- Staggers do not make the UI wait for itself.
- Content remains understandable with motion disabled.
