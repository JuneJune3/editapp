# How EditApp combines the four apps

What each app does best, what its users complain about, and what EditApp does with that. Based on store pages and reviews, comparison articles, and the tutorial videos the project started from (checked December 2026).

## What was taken from where

| App | Best idea | In EditApp |
| --- | --- | --- |
| After Effects | Layers with keyframes on anything, precomps, a graph editor, and shortcuts editors already know | The desktop layout, the layer timeline, and the same shortcuts: P S R T, U, F9, Ctrl+Shift+D, Ctrl+Shift+C |
| CapCut | One tap gets a result: transitions on the cut, effects as blocks on the timeline | Transitions find the nearest cut by themselves; adjustment layers act as effect blocks |
| Alight Motion | Curve presets next to a curve you can bend; project shape picked first | Ease presets under the graph; ratio, size, frame rate and background on the start screen |
| Blurrr | Beat marks, three kinds of speed control, frame interpolation, 3D camera | The Velocity panel: find beats, sync, curves, time remap, freeze, smooth motion |

## What people complain about, and the answer

| Complaint | Where it comes from | Answer in EditApp |
| --- | --- | --- |
| Crashes lose hours of work | [Alight Motion reviews](https://apps.apple.com/ca/app/alight-motion/id1459833443) | Unsaved work is copied to disk every few seconds and offered back on the next start |
| Motion blur only works on basic movement | [Alight Motion reviews](https://apps.apple.com/PK/app/id1459833443) | Blur is made by drawing each layer many times inside one frame, effects included, so shakes blur too |
| No velocity tool, or smooth slow motion missing | [MakeUseOf comparison](https://www.makeuseof.com/capcut-vs-video-star-vs-alight-motion-best-mobile-video-editor/) | Speed is an ordinary animated property with presets, beat sync and built-in frame interpolation |
| Presets cost coins | [Blurrr reviews](https://apps.apple.com/pk/app/blurrr-new-gen-video-editor/id1591007143) | Every preset is free, and presets are plain files you can send to anyone |
| Watermark on free exports | [Alight Motion store page](https://apps.apple.com/za/app/id1459833443) | None |
| The jump from CapCut to After Effects is too steep | [AutoAE article](https://autoae.online/blog/autoae-vs-capcut-pro-motion-not-basic-edits) | Presets and transitions build ordinary keyframes, so they can be opened up and learned from |

## Deliberate differences

- **Presets are never locked.** Applying one adds visible effects and keyframes. Nothing is baked in.
- **Speed curves fit the footage.** A curve that would run past the end of a clip is slowed as a whole instead of freezing on the last frame.
- **Shakes restart on every cut.** Their decay counts from the start of the layer, so cutting on beats gives a hit on every beat.
- **Preview equals export.** Both use the same renderer, and random motion comes from a seed, so a shake looks the same every time and on every computer.
- **Own look.** The layout is familiar; the icons, logo, colors and code are original.

## How it is built

| Part | Where | Notes |
| --- | --- | --- |
| Project model, animation, presets | `src/core` | Plain JSON with stable ids. No screen or graphics code, so mobile and live co-editing can share it |
| Renderer, effects, slow motion, sound, export | `src/engine` | WebGL 2 and WebCodecs |
| Pro style interface | `src/ui` | React. Also holds the project store and saving, which both styles use |
| Mobile style interface | `src/mobile` | React. CapCut's main track, Alight Motion's keyframes and easing panels, Blurrr's beat and speed tools |
| Android app | `android` | Capacitor, with a small plugin for saving to the gallery, sharing and keeping the screen on |
| Web app | `site/app` when built | Works offline once opened. Clips are stored in the browser |
| Windows shell | `electron` | The page has no direct file access; it can only read files the person picked |

**Smooth slow motion** estimates how the picture moves between two frames, from coarse to fine, directly on the grid of the in-between frame. On a test pattern the made-up frame scores 46 dB against the true one; plain blending scores 17 dB. Around scene cuts it switches off so two shots never melt together.

## Next

1. Accounts and editing together, up to 5 people
2. AI helper with free daily credits
3. A shared feed for templates and presets
