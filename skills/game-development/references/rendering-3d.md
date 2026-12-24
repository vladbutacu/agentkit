# 3D scenes, cameras and picking

For an existing scene, walk every accessible approach. Inspect backs, undersides, close views and routes outside the original camera. Trace one route from spawn to the objective and back after failure. Verify reach, clearance, alternate paths and camera occlusion with the actual player controller.

Give each interactive object a stable identity, dimensions, local frame, pivot and allowed motions. Derive geometry, collision and input targets from that definition. Let the game rules accept or reject an action. Use the resulting state and events for visuals, feedback and saves. A camera cut, skipped animation or quality change must preserve the outcome.

Compare shaded, wireframe and hit-target views from the player's camera at rest and during motion. Inspect the nearest, farthest and most obstructed positions. Rotate a small viewport and check labels, focus, target size and occlusion. Repeat with reduced motion.

In Three.js, derive normalized device coordinates from the canvas bounding rectangle in CSS pixels. Update camera projection and world transforms before raycasting. Compare the nearest eligible intersection with the visible surface. Check high pixel ratios, an offset canvas and overlapping parts.

In Three.js, sample renderer.info for draw calls, triangles, geometries and textures across the whole frame. Include all passes. Compare frame times and memory at the same camera pose before and after each change.
