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

## Editing together

| | Where | How |
| --- | --- | --- |
| Accounts | `src/cloud/supa.ts` | Supabase Auth with Google and Discord. The desktop app and the Android app send people to their real browser and catch the answer on `editapp://auth`; the web app comes straight back to the page |
| Shared projects | `src/cloud/room.ts` | Each project is a row holding the project itself. Row-level rules mean only the people invited can read or change it, and a trigger keeps a project to 5 |
| Live changes | `src/ui/store.ts` | Every edit already runs through one function, so while a project is shared it also hands out the list of changes Immer worked out. They go over a Realtime channel and are applied on the other side without becoming an undo step. Everyone's undo history gets them too, so undoing your own work can't wipe out someone else's |
| Cursors and playheads | Realtime presence | Name, colour, playhead and pointer, about eight times a second |
| Chat and notes | `notes` table | Sent straight to the database, and arrives live. A note can point at a moment on the timeline |

Clips are never uploaded. A project carries which files it uses, so a co-editor sees them as missing until they add their own copy. That keeps a free plan free and means nobody's footage leaves their device.

## AI clip finder

| | Where | How |
| --- | --- | --- |
| Key, on device | `src/ai/key.ts` | Provider (Gemini or OpenAI), key and model, kept in the same private per-device store as settings. Never written into a project, broadcast to a shared room, or sent anywhere but to the chosen AI service |
| Audio | `src/ai/wav.ts` | Pulls the sound a second at a time and down-mixes to 16 kHz mono WAV on the way, so a long video never holds more than a second of 48 kHz audio at once |
| Finding moments | `src/ai/providers.ts` | Gemini takes the audio directly (inline under ~18 MB, else the Files API) and returns start/end/title/captions as JSON against a schema. OpenAI transcribes with Whisper, then a chat model picks the ranges; captions come from the transcript. A sanitizer clamps and drops junk ranges |
| Making clips | `src/ai/clips.ts` | Pure: each moment becomes its own comp holding the source video, windowed to the moment (`layer.start = -start`) and reframed to cover a 9:16 frame, plus caption text layers. Returns the new comp ids |
| UI | `src/ai/AI.tsx` | A sheet shared by both layouts: connect-a-key screen, then pick a video, count, length, what you're after, vertical and captions, then a reviewable list of found clips |

People can use EditApp's own AI with daily credits (`worker/ai.js`), or their own key, which costs the project nothing.

## Text looks

| | Where | How |
| --- | --- | --- |
| Presets | `src/core/textPresets.ts` | Each look is a style (font, weight, caps, fill, stroke, optional glow/shadow effect) plus an in/out animation. Pure data; `previewStyle` turns one into CSS |
| Menu | `src/ui/textfx.tsx` + `textfx.css` | A grid of tiles, each a live CSS preview of the look animating per letter (stagger from `animation-delay`). Tapping one applies the whole look to the text layer in a single edit, so it syncs to co-editors and is one undo |
| Engine animations | `src/engine/raster.ts` | Per-character in/out animations, now with Bounce, Wave, Elastic and Roll alongside the originals. Previews approximate them in CSS; the real render uses these |

## Posting

| | Where | How |
| --- | --- | --- |
| My clips | `src/ai/myclips.ts`, `src/ai/ClipsTab.tsx` | A list with captions, scores and times, and the finished videos in the browser's own file store. Nothing is uploaded. A clip remembers the edit it came from |
| Making them | `src/ai/posting.ts` | One at a time in the background, so a phone never encodes two videos at once |
| When | `src/ai/schedtime.ts` | Pure functions: a gap, chosen days and times, or the best times from Buffer's 2026 studies. They skip moments that are taken |
| Reminders | `Reminders.java`, `calendarFile()` | On Android the plan is handed to the phone's alarm clock, which also rings with the app closed and after a restart. Everywhere else a calendar file does the same job |
| YouTube | `src/ai/youtube.ts` | Built and tested, behind a switch only the owner has. YouTube locks uploads as private for good when they come from an API project that hasn't passed its audit |

TikTok has the same rule, so clips are handed over to its own app. Posting for people from a server would mean holding their tokens, which a public project shouldn't.

## Things made on the device

Everything here looks at small pictures or short stretches of sound, one at a time, so it works on a phone.

| | Where | How |
| --- | --- | --- |
| Faces | `src/ai/face.ts` | YuNet (230 KB) on ONNX Runtime, on frames shrunk to a few hundred pixels |
| Anything else | `src/ai/track.ts` | Follows a patch by comparing brightness patterns, ignoring changes of light. Paths are smoothed with a local straight-line fit, which doesn't lag behind, then thinned to a few keyframes |
| Matching colors | `src/ai/match.ts` | Compares how dark, middle and bright parts are spread in red, green and blue, and solves for the Color Wheels settings that bring them together. The result is an ordinary effect |
| 3D photo | `src/ai/photo3d.ts` | The subject is cut out, the hole behind it is filled by shrinking the picture until it closes and growing it back, and a camera moves past the two |
| Rough cut | `src/ai/rough.ts` | Scores tiny frames for movement, sharpness and light. A shaky blur scores low |
| Every size | `src/ai/layouts.ts` | Clips that filled the frame still fill it; words and stickers keep their place and are shrunk only if they'd hang over the edge |
| Beats | `src/engine/audio.ts` | The kick counts as much as everything else together, so a loud hi-hat can't pull the beat off |
| Sounds and voices | `src/ai/sounds.ts`, `src/engine/voicefx.ts` | Written as formulas, so there's nothing to download or license |
| Edit by typing | `worker/prompts.js`, `src/ai/command.ts` | The AI may only answer with steps from a fixed list. The app checks each one and builds it itself |

## Clip battles

A battle is a row nobody can read directly; database functions decide who may see it. The friend who's asked can't see the other clip until theirs is in. After that, friends of either person can watch and vote for two days, and the score stays hidden until you've voted. The videos sit in a private bucket with the same rules, and each person's app removes its own when nobody needs them.

## Working offline and on several devices

| | Where | How |
| --- | --- | --- |
| Changes | `src/cloud/ops.ts` | Each edit is a small list of "this thing now has this value". The same list goes to co-editors, waits on the device while offline, and is replayed on top of whatever others did. The newest change to a thing wins; the one that lost is kept as a version |
| Projects in the account | `src/cloud/sync.ts` | The edit is saved with a revision number. A device that has fallen behind merges first, so an old copy never overwrites a newer one |
| Versions | `src/ui/history.ts` | A copy every so often and before anything drastic |

## Friends, messages and calls

Texting is a table with rules: only friends can write to each other, and only the two of them can read it. A call is a row that rings the other person; the sound is WebRTC between the devices, up to 5 at once. The two find each other through Realtime, with STUN servers and, if a relay key is set on the worker, TURN.

## Updates

The Windows app and the APK look at the latest GitHub release. On Android the APK is checked against the published size and SHA-256, has to carry the same signature, downloads on Wi-Fi and installs while the app isn't in use.

## EditApp Plus and tips

Stripe is the only truth about who has paid. Whatever happens (a webhook, someone returning to the page, a cancel button), the worker asks Stripe how that customer's subscription stands and writes the answer down, so messages can arrive twice or out of order without harm. The app gets a one-time pass for the payment page, so people don't sign in a second time in the browser.

## Tests with a real backend

`tests/stack` starts Postgres with our own migrations and rules, PostgREST, and a gateway that speaks sign-in, files and live updates. The `*.run.ts` tests drive several browsers against it as different people, including someone trying what they shouldn't.
