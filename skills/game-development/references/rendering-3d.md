# 3D scenes, cameras and picking

For an existing scene, walk every accessible approach. Inspect backs, undersides, close views and routes outside the original camera. Trace one route from spawn to the objective and back after failure. Verify reach, clearance, alternate paths and camera occlusion with the actual player controller.

Give each interactive object a stable identity, dimensions, local frame, pivot and allowed motions. Derive geometry, collision and input targets from that definition. Let the game rules accept or reject an action. Use the resulting state and events for visuals, feedback and saves. A camera cut, skipped animation or quality change must preserve the outcome.

Compare shaded, wireframe and hit-target views from the player's camera at rest and during motion. Inspect the nearest, farthest and most obstructed positions. Rotate a small viewport and check labels, focus, target size and occlusion. Repeat with reduced motion.

In Three.js, derive normalized device coordinates from the canvas bounding rectangle in CSS pixels. Update camera projection and world transforms before raycasting. Compare the nearest eligible intersection with the visible surface. Check high pixel ratios, an offset canvas and overlapping parts.

In Three.js, sample renderer.info for draw calls, triangles, geometries and textures across the whole frame. Include all passes. Compare frame times and memory at the same camera pose before and after each change.

## Improve visual fidelity

Choose one view that exposes the problem during play. Separate soft edges from flat silhouettes, uniform materials and missing contact shadows. Check the source of softness before raising render resolution. If the user wants procedural art, generate shapes and surface detail in code. Keep authored layouts and game rules intact unless they also want variation in play.

Record a baseline. Replay the same inputs with the same game state, seed, camera, clock, exposure and viewport. Change one thing at a time. For repeated comparisons, give the development build controls to freeze time, adjust lighting and recall a pose without writing to player saves.

Work from the largest visible shapes down. Check silhouettes and depth at playing distance. At the nearest view, model edges that catch light, vary roughness with use and put wear where parts touch. Let atmospheric contrast fall with distance while keeping hazards and routes legible.

Inspect every playable angle under the brightest and darkest lighting. Separate base colour, roughness and fine relief so highlights move across a surface without obscuring its markings. Check that players can still distinguish active parts from decoration during motion.

Derive visible indicators and scale marks from the same mapping of game values to usable display bounds. Include any padding or perspective offset. Check the rendered result at both limits and an intermediate value. Keep tracking labels readable when their parent rotates.

For a heightfield, sample the same displacement function at the same simulation time for rendering and each support point, such as tyres on a track. For stacked platforms or overhangs, query the supporting collider and follow its local contact point as it moves. Cache static boundaries once and update moving effects against them. Keep decorative detail out of collision decisions. Replay extreme poses and transitions frame by frame to catch gaps, clipping and sliding.

For cached shadows, refresh when a light, caster or shadow projection changes. Update the projection matrix after editing camera bounds. Check motion after the main camera stops, then verify that an idle scene reuses its cache. Profile continuous motion before deciding which small details need to cast shadows.

For planar reflections, mirror the camera while preserving any off-centre framing. Clip geometry behind the reflective surface, exclude the reflector and restore render state after the pass. Check a cheaper fallback on devices that lack the preferred render target.

Compare the complete sequence against the frame budget, including extra passes and transitions. Capture slow frames with the device, motion mode and render settings. Frame callbacks in emulation cannot establish GPU time on a physical device. Check that the release build omits tuning controls and preserves the same cues at lower quality.
