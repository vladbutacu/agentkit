# Frontend workflow

Lead UI work below the feature-work trigger in `instructions/global.md`. When [feature-work](../../design/references/feature-work.md) coordinates a complex feature, use the relevant frontend steps within its current stage and carry their findings into that stage.

## Prime directive

**Do not make the user act as the frontend engineer.** Inspect the repository, infer technical constraints, choose the specialists, execute, validate visually when possible, fix material findings, and report the result.

**Inspect before asking technical questions.** Do not ask the user to choose frameworks, CSS methodology, breakpoints, component libraries, animation libraries, state libraries, font scales, spacing scales, accessibility techniques, rendering strategies, or performance patterns when the repository or standard practice can answer them. Ask only for missing product/brand facts that materially change the outcome and cannot be inferred.

## Mode

Infer the mode from the request and the current repository:

- `CREATE`: new page/screen/component/system or a redesign where existing composition is not authoritative.
- `IMPROVE`: default for an existing interface that should look/work substantially better while preserving product behavior and real content.
- `REVIEW`: audit only. Do not modify source unless the user also asks to fix findings.

When the request is ambiguous: existing frontend + improvement language → IMPROVE; no existing surface/build from scratch → CREATE; critique/audit language → REVIEW.

## Mandatory first pass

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

## Authority order

1. explicit user requirements
2. repository/project instructions
3. documented brand identity and official design tokens
4. accessibility/usability requirements
5. established product interaction conventions
6. selected primary visual specialist
7. implementation/performance guidance
8. motion/polish guidance

Repeated undocumented legacy styling is evidence, not law.

## Classify the surface

Choose one primary class:

- **Marketing/public page**: landing/product/portfolio/campaign/public content.
- **Product/app screen**: dashboard/settings/admin/analytics/inbox/editor/workflow/console/tool.
- **Isolated component**: one component, section, form, dialog, navigation element, selector, empty state, etc.
- **Standalone interactive prototype**: no production repo; the artifact itself is the deliverable.

Mixed products are allowed. A marketing page that shows product UI uses page rules outside and app-screen rules inside the product fragment.

## Specialist loading

After the first pass, consult `specialist-map.md` when the work calls for visual judgment or a targeted specialist. Infer the fit from the request, surface, project constraints, and current stage. The agent resolves and reads the relevant upstream `SKILL.md` when needed. A plain-language frontend request is enough to start this discovery.

Use exactly one primary visual authority for each surface. Apply each upstream skill within the job assigned to it.

## Execution

### 1. Establish constraints

Internally capture mode, surface class, stack, brand constraints, behavior/content to preserve, target files, and visual tooling.

When the user asks to match a supplied reference, inspect it before choosing the layout or loading a visual specialist. Use its composition, panel order, controls, typography, and colors as the target wherever the request covers them. Record the requested adaptations and any required differences. If a panel is out of scope, fit the remaining panels to the reference grid. For a live reference, exercise its key controls so the brief includes what they do. When the user supplies a reference for inspiration, carry over the qualities they asked for.

### 2. Choose the primary visual authority

When the surface needs new art direction, choose the visual authority from the selection matrix in `specialist-map.md`.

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

Apply the [interface copy check](qa-gates.md#interface-copy) to the first render, including text generated from data. The UI must look complete with non-essential motion off. Fix composition, hierarchy, typography, density, spacing, responsive structure, imagery, color, and states first.

### 5. Add purposeful motion

Use Transitions.dev (`transitions-dev`) when interaction motion genuinely communicates state or materially improves interaction. Then use Transitions Polish if existing/new motion needs timing/easing/distance/blur/scale consistency. Respect `prefers-reduced-motion`.

### 6. Visual QA

Inspect the interface in a browser against [the frontend quality gates](qa-gates.md). For CREATE/IMPROVE, compare the rendered first screen with the brief or existing design direction. Use representative data and capture the primary view when the change materially affects the layout and screenshots are available. Fix material problems and inspect again.

For a reference match, compare both renders at the same viewport and theme with comparable content. Check the first screen and the sections below it. Verify the matched controls with realistic populated and empty states. Resolve unintended differences before handoff.

If visual tooling is unavailable, perform the strongest code-level review possible and explicitly state that pixel-level inspection was unavailable.

### 7. Final quality gates

Use Frontend Design Audit (`frontend-design-audit`) for the final interface/accessibility/UX review. On React/Next.js, also apply relevant React best-practice review. Review motion when motion changed. Use [engineering verification](../../engineering/references/verification.md) for the project test gate and completion evidence.

Do not declare CREATE/IMPROVE complete while material findings remain unfixed unless a fix would violate explicit requirements or needs unavailable product information.

## Vague aesthetic feedback

For "it doesn't look good," "make this premium," "feels generic," or equivalent:

1. inspect the current result
2. identify the 3–5 highest-impact visual/UX issues
3. route to the correct primary specialist
4. fix those issues
5. inspect again

Do not reflexively add centered heroes, rounded card grids, purple gradients, random shadows, floating ornaments, decorative eyebrow labels, or fade-up animations.

## Reporting

Return a concise lead-level summary: what materially changed/found, resulting direction in plain language, important constraints preserved, validation performed, and any remaining limitation. Do not dump frontend theory unless asked.
