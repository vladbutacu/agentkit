# Build and compare gameplay loops

Start with what the player can do, what decision makes it interesting and what changes when they act. Inspect existing rules, controls and performance targets. Keep the requested scope. For a targeted fix, reproduce the failing action and change the smallest responsible layer.

## Test the decision

- Identify the choices that can change an outcome. Count viable alternatives and consequences separately from clicks, distance or elapsed time. A long sequence can have only one viable continuation.
- To test whether something matters, remove one cue, resource or ability at a time in a test build. Keep the rest of the rules intact. Compare which choices are viable or preferred and how players recover. A changed choice alone does not establish a benefit. Measure outcomes such as survival, score or time to recover against the baseline. Check for substitute cues before calling a feature redundant. Repetition can support accessibility or learning.
- When comparing designs, pick the measure and the behavior to preserve first. Run the existing version and a small variant on the same starting states, seeds and goals. Replay matched inputs for mechanical checks. Let players choose freely for decision tests and vary which version they see first. Report gains, regressions and unchanged cases. Confirm player preference through playtesting.
- Build a complete loop with a perceptible opportunity, an action and a consequence. Include failure and retry where appropriate. In open play, check that the result creates another interesting choice. For turn-based play, trace who acts next and when costs apply. For real-time play, check anticipation, response and recovery. Try the loop with minimal content first. Preserve the chosen behavior when adding detail.

## Follow the consequences

- For timed actions, measure the interval between a readable cue and the outcome. Try inputs just before and after the cutoff. Compare the feedback with the actual acceptance window.
- For resource decisions, compare two plausible openings over several cycles of income, upkeep and spending. Interrupt one supply and check whether either opening leaves a way to adapt.
- For generated spaces, sample different starts and boundary values. Check that the player can act immediately and reach essential resources. Keep a reproducible example of each failure.

## Keep rules testable

Define the state that makes an action legal. Use accepted actions to drive feedback and saved progress. Skipping presentation or changing quality must preserve the outcome. For open-ended play, let players choose their own goals and check whether they can change course.

For procedural content, separate randomness that affects play from decoration. Replay the same actions after changing visual detail. Check that the available choices and outcomes still match. For tuning, expose the few relevant parameters through existing engine controls and record the effective settings.

Verify the loop with [playtesting](verification.md) before scaling it up.
