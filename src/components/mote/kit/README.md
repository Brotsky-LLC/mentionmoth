# Mote · MentionMoth mascot
Six transparent, editable SVGs: hello, hover, search, found, think, sleep. Every pose uses the same 320 × 320 coordinate system, silhouette, palette and component names.
- Use a static SVG as an image or inline it for CSS, GSAP or Web Animations. Inline copies in the same document should get unique ID prefixes; update CSS selectors when prefixing the animated example.
- Groups: mote, wings, wing-left, wing-right, body, feet, foot-left, foot-right, torso, ruff, head, antennae, eye-left, eye-right, mouth, arm-left and arm-right. Optional props: magnifier, alert, thought and dream. The right wing is mirrored from the left.
- Sample motion is in mote-animated.svg: hover, flutter, blink, wave. It honors prefers-reduced-motion. Open it directly or use it as an img; no scripts, fonts or remote assets required.
- For independent wing flaps, apply motion to `wing-left` and `wing-right`; the inner `wing-right-mirror` retains its own SVG transform. For a pose change, switch SVGs or crossfade. The differing paths are not authored for direct path morphing.
