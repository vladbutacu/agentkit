# Verify the playable build

Select checks that exercise the changed behavior. Record the build, seed or starting state, device, inputs, expected outcome and observed result. Preserve a minimal failing replay when possible.

## Input and cameras

Replay one interaction using mouse, touch and keyboard where supported. Include cancellation, a held key across a transition and a release outside the initial target. For a camera with linear drag and no acceleration, the same straight swipe should end at the same yaw under dense or sparse sampling. Test a final displacement delivered only at release. For held controls, compare equal time intervals across frame rates. Check that cancellation leaves no stale capture or selection.

Compare shaded, wireframe and hit-target views from the player's camera at rest and during motion. Inspect the nearest, farthest and most obstructed positions. Rotate a small viewport and check labels, focus, target size and occlusion. Repeat with reduced motion.

In Three.js, derive normalized device coordinates from the canvas bounding rectangle in CSS pixels. Update camera projection and world transforms before raycasting. Compare the nearest eligible intersection with the visible surface. Check high pixel ratios, an offset canvas and overlapping parts.

## State and rendering

Replay accepted actions through the public rules. Validate incoming saves and reject impossible transitions. Compare uninterrupted play with reload during a reveal, undo after a reset, and restart after completion. Simulate storage failure. If tabs share progress, verify that a stale tab cannot overwrite a newer save.

Measure frame times during the busiest interaction on the target hardware. Compare the 95th percentile with the frame budget, such as 16.7 ms at 60 Hz. In Three.js, sample renderer.info for draw calls, triangles, geometries and textures across the whole frame. Include all passes. Repeat load, reset and teardown after warm-up. Investigate sustained growth. Report emulation separately from hardware results.

## Independent checks

When authorized, give a fresh player the runnable build, task and controls without source or solutions. Ask what they expected before a failure, which cue they missed and whether they could recover. Keep assisted and unassisted completions distinct.

Follow the project's verification workflow. When authorized, give a separate technical reviewer the changes and acceptance criteria. Check rule ownership, save validation, resource lifetime, input transitions and test coverage. If an independent reviewer or device is unavailable, perform the accessible checks and disclose the gap. After fixes, repeat the failing interaction and a neighboring case in the delivered build.
