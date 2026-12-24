# Build a playable encounter

Start with what the player can do, what decision makes it interesting and what changes when they act. Inspect existing rules, controls and performance targets. Keep the requested scope. For a targeted fix, reproduce the failing action and change the smallest responsible layer.

## Test the decision

- Identify the choices that can change an outcome. Count viable alternatives and consequences separately from clicks, distance or elapsed time. A long sequence can have only one viable continuation.
- To test whether something matters, remove one cue, resource or ability at a time in a test build. Keep the rest of the rules intact. Compare which choices are viable or preferred and how players recover. A changed choice alone does not establish a benefit. Measure outcomes such as survival, score or time to recover against the baseline. Check for substitute cues before calling a feature redundant. Repetition can support accessibility or learning.
- When comparing designs, pick the measure and the behavior to preserve first. Run the existing version and a small variant on the same starting states, seeds and goals. Replay matched inputs for mechanical checks. Let players choose freely for decision tests and vary which version they see first. Report gains, regressions and unchanged cases. Confirm player preference through playtesting.
- Build a complete loop with a visible opportunity, an action and a consequence. Include failure and retry where appropriate. In open play, check that the result creates another interesting choice. Test it with simple geometry before multiplying content. Preserve the chosen behavior when adding detail.
- For an existing scene, walk every accessible approach. Inspect backs, undersides, close views and routes outside the original camera. Trace one route from spawn to the objective and back after failure. Verify reach, clearance, alternate paths and camera occlusion with the actual player controller.

## Match the test to the game

Use the relevant comparison. Keep the player’s choices visible in each result.

- In combat, replay an enemy attack from different distances. Measure the interval between a readable cue and damage. Try a dodge just before and just after the cutoff. Check that the animation, hit volume and damage event agree.
- In a race, drive the same corner at several entry speeds. Compare braking points, grip loss and time to regain steering. Check that leaving the track and respawning cannot skip a sector.
- In exploration, approach a landmark from an unexpected direction. Turn away and try to find it again using terrain, light or sound. Check whether a shortcut changes the value of an earlier route.
- In a builder or strategy game, trace production, upkeep and spending over several cycles. Compare two plausible opening choices, then remove a supply line. Look for runaway advantages, idle stretches and ways to adapt.

## Keep the world editable

Give each interactive object a stable identity, dimensions, local frame, pivot and allowed motions. Derive geometry, collision and input targets from that definition. Let the game rules accept or reject an action. Use the resulting state and events for visuals, feedback and saves. A camera cut, skipped animation or quality change must preserve the outcome.

Separate generation, surface appearance, motion, lighting and camera parameters. For procedural work, use independent random streams for layout and decoration. Change the palette or detail density and replay a fixed input sequence. Check that the route, collisions and outcome still match.

For repeated tuning, expose the few relevant parameters through existing engine controls. Compare the same action and camera pose before and after the edit. Keep the effective settings reproducible. Build a custom editor only when repeated adjustments justify its cost.

Verify this encounter with [playtesting](verification.md) before scaling the pattern to the rest of the requested game.
