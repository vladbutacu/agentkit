# Specialist map

The frontend router uses upstream specialist skills verbatim. `upstream.lock.json`, beside this skill's `SKILL.md`, pins the repository, exact commit, and source path. For review, planning or local-only requests, use the selection tables and already available guidance. Skip setup, fetches and repairs. Otherwise ensure the needed specialist locally with the bundled manager. Never rewrite cached upstream files.

## Resolve upstream paths

From this skill's folder, run only the specialist(s) you need:

```bash
node scripts/upstreams/upstreams.mjs ensure <skill-id> [<skill-id> ...]
node scripts/upstreams/upstreams.mjs path <skill-id>
```

The manager fetches the exact Git commit and verifies `HEAD` before returning a path. Do not ask the user for the path.

## Setup and repair

After installing or upgrading, or when a specialist cannot be loaded, run `node scripts/upstreams/upstreams.mjs doctor` from this skill's folder. If Git is available, run `ensure <skill-id>` followed by `verify <skill-id>` for each specialist needed. Report the exact pinned specialist versions and any failure; never modify cached upstream files.

| Concern | Skill id | Role |
|---|---|---|
| Marketing/public art direction; anti-generic design; screenshot critique | `taste-skill` | Primary visual authority for public pages |
| UX, accessibility, responsive layout, forms, charts, design-system intelligence | `ui-ux-pro-max` | Primary for app screens; targeted specialist elsewhere |
| Compact visual doctrine for bounded component/section changes | `frontend-design` | Primary for isolated visual changes |
| Complex self-contained interactive artifact | `web-artifacts-builder` | Prototype-only; never dictate an existing production stack |
| Semantic UI transitions | `transitions-dev` | Motion implementation specialist |
| Timing/easing/distance/blur/scale refinement | `transitions-polish` | Motion QA/polish specialist |
| React/Next.js rendering and performance | `vercel-react-best-practices` | Engineering specialist for React/Next only |
| Final interface/accessibility/UX audit | `frontend-design-audit` | Final review specialist |

## MengTo specialists by task

Match the work to the triggers below as it progresses. Load a specialist when its job fits the brief. The selection matrix still governs who owns the visual direction. Use individual techniques within that direction. Apply a full visual recipe only when it matches the chosen direction and the project permits it.

| Skill id | When to load |
|---|---|
| `design-first-ui-prompting` | Choose when defining a new visual direction and a brief or variant needs more structure. |
| `no-ai-design-slop` | Choose when a rendered interface feels generic or visually crowded. Use it during cleanup and keep the final design audit. |
| `framed-grid-layout` | Choose when the selected direction calls for visible guides and crisp editorial alignment. Apply it to the layout under design. |
| `light-mode-paper-technical` | Choose for a new visual direction that calls for warm paper surfaces and restrained accents. |
| `editorial-tech` | Choose when the selected direction calls for asymmetric composition, precise technical details, and strong media. |
| `product-proof-saas` | Choose when a real workflow or clearly labeled sample should anchor the page. |
| `image-to-code` | Choose only for a requested image-first workflow with image-generation tooling available. |

## Selection matrix

**Marketing/public page:** Taste is primary. Add UI/UX Pro Max only for targeted UX/accessibility/responsive concerns. Add React best practices when the repo is React/Next. Add transitions only after static design is strong. Finish with Frontend Design Audit.

**Product/app screen:** UI/UX Pro Max is primary. Taste may be used in app-screen mode when stronger identity is genuinely needed, but it must not override established product usability conventions. Add React guidance for React/Next. Add semantic motion only when useful. Finish with Frontend Design Audit.

**Isolated component:** Frontend Design is primary when visual judgment is required. Add UI/UX Pro Max for the exact interaction/accessibility issue. Add transition guidance only if the component state change benefits from motion.

**Standalone prototype:** Web Artifacts Builder is allowed when there is no production architecture to preserve. Establish visual direction first with Taste or UI/UX Pro Max depending on page vs app semantics.

Never load all specialists as a design committee. One owns the visual direction; the rest have bounded jobs.
