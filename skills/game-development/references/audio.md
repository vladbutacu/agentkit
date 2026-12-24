# Game audio

Identify what the player needs to hear, when it matters and which sounds can yield. Separate feedback for an action from ambience that establishes a place and music that shapes pace. Keep essential information available through another channel, such as a visual beat or directional indicator.

## Choose the source

Inventory project assets and their permitted uses. For requested generation, use the host's approved audio tool (Sound in Codex) when available. Specify the source, action, perspective, duration and tail for effects. For a loop, describe the texture, intensity and seam. For instrumental music, specify pacing, arrangement and transitions. Audition results in context. If generation is unavailable, report the missing assets and keep the game playable in silence.

## Connect playback to play

- Trigger a discrete effect once per accepted event. Detect the start of contact separately from its duration. Vary intensity by impact and cap overlapping voices so repeated actions cannot mask a warning.
- For continuous movement, start one loop, smooth changes in level or pitch with speed or load, and fade on stop, cancellation or scene exit. Test rapid reversals.
- For timing-critical play, schedule against the audio clock. Map input timestamps, scoring windows and visual beats to the same timeline. Measure input and output latency on target devices. Check drift after a long run and resynchronize after suspension.
- Balance effects, ambience and music separately under a master mute. Leave headroom for the busiest combination. Listen across repeated loop boundaries and transitions for gaps, clicks and competing cues.

## Verify the packaged build

Check asset paths, decoding and first interaction on the target platform. In browsers, unlock playback from a permitted user gesture and handle a suspended audio context. Try muted startup, focus loss, pause, resume, scene reload and missing files. Verify retained preferences where supported. Listen for doubled loops and delayed bursts. Report separately what automated event checks established and what someone actually heard.
