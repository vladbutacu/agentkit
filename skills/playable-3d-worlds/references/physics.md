# Motion, material and contact

Choose what the player must predict. A vehicle needs steering response, traction and braking distance. A falling bridge needs support constraints, mass and collision. Keep cosmetic motion separate from outcomes.

- Use the engine's physics clock. For a custom simulation, step at fixed intervals, bound catch-up after a stall and interpolate presentation. Test the same action at different render rates and after suspension.
- Define pivots and constraints in local coordinates. Transform input into that frame before calculating torque, angle or travel. Verify friction, speed limits, contact and settling at the smallest and largest playable scales. Preserve velocity when releasing an object from a moving support.
- Drive deformation from forces or contact points. For a responsive environment, bend nearby grass with distance from the actor and let it recover over time. Ensure visual reactions agree with traversable space.
- When a prop fractures, map grain in the intact object's coordinate system and keep those coordinates attached to each piece. Generate the newly exposed cut faces. Group fragments by scale, use simple collision proxies and cap active debris. Remove the intact collider as support disappears. Test crossing the gap and resetting the object.
- Inspect immediately before impact, at contact and after release. Trigger particles, haptics and any available sound from the same accepted contact event. Vary intensity by impact and material. Suppress duplicate cues during sustained contact. Respect mute, reduced motion and asset permissions. Keep essential feedback available visually.

Compare shaded geometry with collision overlays. If changing rendering quality changes a trajectory or whether the player can pass, isolate the simulation from the presentation budget.
