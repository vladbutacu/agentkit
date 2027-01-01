# Frontend design

For a plan, use only existing local resources, stop at the brief and make no changes. For implementation, stay within the approved scope.

Infer technical choices from the repository. Ask only for missing product or brand facts that materially change the outcome.

### First pass

Before design work, inspect enough context to identify:

1. repository instructions (`AGENTS.md`, `CLAUDE.md`, README, relevant docs)
2. framework/runtime, package manifests, and build tooling
3. styling system, component library, shared layout primitives
4. design tokens, CSS variables, themes, Tailwind/config, typography, icon set
5. official brand assets/guidelines
6. target route/component plus neighboring screens
7. real copy/data/assets already present
8. tests/lint/build commands and browser/screenshot tooling

Never assume React, Next.js, Tailwind, shadcn/ui, or any other stack when the project can answer it.

### Authority order

1. explicit user requirements
2. repository/project instructions
3. documented brand identity and official design tokens
4. accessibility/usability requirements
5. established product interaction conventions
6. selected primary visual specialist
7. implementation/performance guidance
8. motion/polish guidance

Repeated undocumented legacy styling is evidence, not law.

### Classify the surface

Choose one primary class:

- **Marketing/public page**: landing/product/portfolio/campaign/public content.
- **Product/app screen**: dashboard/settings/admin/analytics/inbox/editor/workflow/console/tool.
- **Isolated component**: one component, section, form, dialog, navigation element, selector, empty state, etc.
- **Standalone interactive prototype**: no production repo; the artifact itself is the deliverable.

Mixed products are allowed. A marketing page that shows product UI uses page rules outside and app-screen rules inside the product fragment.

### Specialist loading

After the first pass, consult [specialist map](../specialist-map.md) when the work calls for visual judgment or a targeted specialist. Infer the fit from the request, surface, project constraints, and current stage. The agent resolves and reads the relevant upstream `SKILL.md` when needed. A plain-language frontend request is enough to start this discovery.

Use exactly one primary visual authority for each surface. Apply each upstream skill within the job assigned to it.

### 1. Establish constraints

Internally capture mode, surface class, stack, brand constraints, behavior/content to preserve, target files, and visual tooling.

When the user asks to match a supplied reference, inspect it before choosing the layout or loading a visual specialist. Use its composition, panel order, controls, typography, and colors as the target wherever the request covers them. Record the requested adaptations and any required differences. If a panel is out of scope, fit the remaining panels to the reference grid. For a live reference, inspect its key controls without changing data so the brief includes what they do. When the user supplies a reference for inspiration, carry over the qualities they asked for.

### 2. Choose the primary visual authority

When the surface needs new art direction, choose the visual authority from the selection matrix in [specialist map](../specialist-map.md).

For a reference match or a tiny mechanical change, skip new art direction. Use specialists for specific implementation or review questions.

### 3. Set the visual direction

Add only the bounded supporting specialists the selection matrix allows for the surface class.

For a new screen or substantial visual redesign, settle a short visual brief before writing UI code:

- Name the primary user task and what the first screen should let the user find or do.
- Sketch the placement and reading order of the main regions at an intended viewport. Decide how much content belongs in view, whether it calls for a table, list, chart, or grouped panels, and where the primary action belongs.
- Choose typography roles, spacing density, and color roles using project tokens where available. Tie one visible choice to the product or its content.
- Pick representative data and states for the first render, including a realistic dense state when relevant. Use the viewport targets established by the project or the user.

Use a sketch or static prototype when a visual decision needs a comparison. If the user asks to see the direction before proceeding, show the preview and wait for their response. When the direction feels off, change one major visual choice at a time and inspect the result at the same viewport.

The brief and iteration approach draw on [MengTo’s Design First UI Prompting](https://github.com/MengTo/Skills/blob/ce62413effcfca620acaa36b983bb97732c562b8/agent-skills/ui/design-first-ui-prompting/SKILL.md).

### 4. Build the static interface before decorative motion

Apply the [interface copy check](../qa-gates.md#interface-copy) to the first render, including text generated from data. The UI must look complete with non-essential motion off. Fix composition, hierarchy, typography, density, spacing, responsive structure, imagery, color, and states first.

### 5. Add purposeful motion

Before implementing animated typography, an interactive background, a pointer effect or another component or effect covered by [React Bits](https://reactbits.dev/), inspect a matching demo. Use the technique only if it fits the project's stack and visual direction. Check accessibility, mobile performance and dependency cost before reusing component code.

Use Transitions.dev (`transitions-dev`) when interaction motion genuinely communicates state or materially improves interaction. Then use Transitions Polish if existing/new motion needs timing/easing/distance/blur/scale consistency. Respect `prefers-reduced-motion`.

### 6. Verify the design

Apply the quality gates. Correct material issues within the approved brief and inspect again. If a material issue remains in scope, report the issue and blocker and leave the work open.

### Vague aesthetic feedback

For "it doesn't look good," "make this premium," "feels generic," or equivalent:

1. inspect the current result
2. identify the highest-impact visual/UX issues
3. route to the correct primary specialist
4. address those within the requested scope
5. inspect again

Do not reflexively add centered heroes, rounded card grids, purple gradients, random shadows, floating ornaments, decorative eyebrow labels, or fade-up animations.
