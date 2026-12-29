# How EditApp is designed and built

## What it's for

| Idea | In EditApp |
| --- | --- |
| Keyframes on anything, on layers | The Pro layout, the layer timeline and nested projects |
| One tap gets a result | Transitions find the nearest cut by themselves, and adjustment layers act as effect blocks |
| A curve you can bend, next to ready-made ones | Ease presets sit under the graph editor |
| Editing to the beat | The Velocity panel: find beats, sync, curves, time remap, freeze and smooth slow motion |

## Problems it sets out to solve

| Problem | Answer in EditApp |
| --- | --- |
| A crash loses hours of work | Unsaved work is copied to disk every few seconds and offered back on the next start |
| Motion blur only works on simple moves | Blur is made by drawing each layer many times inside one frame, effects included, so shakes blur too |
| Speed ramps are hard to make | Speed is an ordinary animated property with presets, beat sync and built-in frame interpolation |
| Almost everything costs money | 91 effects, 60 filters, their presets and transitions are free, and presets are plain files you can send to anyone. Only the 22 Plus effects and what's made from them, and the AI, come with Plus |
| Watermarks on free exports | None |
| Simple tools don't lead to advanced ones | Presets and transitions build ordinary keyframes, so they can be opened up and learned from |

## Deliberate differences

- **Presets are never baked in.** Applying one adds visible effects and keyframes you can change.
- **Speed curves fit the footage.** A curve that would run past the end of a clip is slowed as a whole instead of freezing on the last frame.
- **Shakes restart on every cut.** Their decay counts from the start of the layer, so cutting on beats gives a hit on every beat.
- **Preview equals export.** Both use the same renderer, and random motion comes from a seed, so a shake looks the same every time and on every computer.
- **Own look.** The icons, logo, colors and code are original. Buttons and cards have two round and two sharp corners, like an eased keyframe, and the marks on tabs and sliders are keyframe diamonds.
- **Buttons are a choice.** People can hide, add and move them and change every shortcut (`src/account/custom.ts`).

## How it is built

| Part | Where | Notes |
| --- | --- | --- |
| Project model, animation, presets | `src/core` | Plain JSON with stable ids. No screen or graphics code, so mobile and live co-editing can share it |
| Renderer, effects, slow motion, sound, export | `src/engine` | WebGL 2 and WebCodecs |
| Pro style interface | `src/ui` | React. Also holds the project store and saving, which both styles use |
| Mobile style interface | `src/mobile` | React. A main track that keeps clips end to end, keyframes and easing panels, beat and speed tools |
| Android app | `android` | Capacitor, with a small plugin for saving to the gallery, sharing and keeping the screen on |
| Web app | `site/app` when built | Works offline once opened. Clips are stored in the browser |
| Windows shell | `shell` | A small Rust program around WebView2, the browser engine Windows already has. The page has no direct file access; it can only read files the person picked |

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
| Audio | `src/ai/wav.ts` | Pulls the sound a second at a time and down-mixes to 16 kHz mono WAV on the way, so a long video never holds more than a second of 48 kHz audio at once |
| Finding moments | `src/ai/providers.ts` | The sound is sent a minute at a time and comes back as a transcript with the time of every word, then a language model picks the ranges and titles. Captions come from the transcript. A sanitizer clamps and drops junk ranges |
| Making clips | `src/ai/clips.ts` | Pure: each moment becomes its own comp holding the source video, windowed to the moment (`layer.start = -start`) and reframed to cover a 9:16 frame, plus caption text layers. Returns the new comp ids |
| UI | `src/ai/AI.tsx` | A sheet shared by both layouts: pick a video, count, length, what you're after, vertical and captions, then a reviewable list of found clips |

The AI runs on Cloudflare (`worker/ai.js`) and costs credits. The worker decides, not the app: it spends the credits in the database first, prices sound by its real length, and gives credits back when something fails.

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

## The offline AI

Without a connection, or always for people who choose that in Settings, the same tools use what's on the device.

| | Where | How |
| --- | --- | --- |
| Listening | `src/ai/local/hear.ts`, `speech.worker.ts` | A small speech model (81 MB, an optional download) on ONNX Runtime, in a worker. It listens 30 seconds at a time, and the time of each word comes from where in the sound the model was looking when it wrote it |
| The model | `scripts/speech` | Made from an open one: its word table is stored in 8 bits, which halves the download, and the decoder also gives out where it looks. It lives on the `speech` branch and next to the website, and every piece is checked against its SHA-256 |
| Thinking | `src/ai/local/think.ts` | Picking clips, opening lines, emojis and edit by typing are plain rules. They answer in the same form as the online AI, so everything after them is the same code. They know less, and the app says so |

Who may use it is what the server said last, so being offline is no way around needing an account.

## Audio studio

Everything is in `src/studio`, loaded when someone opens it.

| | Where | How |
| --- | --- | --- |
| Song | `song.ts` | Patterns of steps and notes, clips on tracks, and a mixer. Plain data, like a project |
| Sound | `drums.ts`, `synth.ts`, `fx.ts` | The drums and instruments are formulas, so there's nothing to download or license. Playing and exporting use the same code |
| Slower and faster | `slow.ts`, `stretch.ts` | "Auto" lets the pitch drop a little with the speed, as a tape would, and makes up the rest by stretching with the phases kept together around each peak. Then it clears the mud and gives back some brightness, as much as the change calls for |
| Bass booster | `fx.ts` | Lifts the low end, adds a little warmth above it so small speakers show it too, and holds the peaks so it can't crackle |
| Any file | `extract.ts`, `scripts/sound` | FFmpeg's sound decoders, built to WebAssembly with nothing else in it, read files the browser can't. It also finds sounds inside packages |
| In a project | `start.ts` | A clip's sound opens as a song. Coming back, it's one sound under the clip that remembers the song, so it can be opened again |

## Files from other places

`src/bring` reads scene XML and draft JSON into an ordinary project. What has no match here is left out and listed, never guessed at silently. The package with a project and its clips is a ZIP written as it goes, so a big one doesn't have to fit in memory.

## Photo editor

Everything is in `src/photo`, loaded only when someone opens it.

| | Where | How |
| --- | --- | --- |
| Pixels | `surface.ts` | A layer is a set of 256 by 256 tiles that never change once made. A brush stroke makes new tiles only where it went, so an undo step costs almost nothing and going back is instant |
| Showing it | `gpu.ts`, `engine.ts`, `fx.ts` | The layers are put together on the graphics chip, and only the part that changed is drawn again. Blend modes, masks, clipping, Blend If and layer styles are shaders |
| Painting | `brush.ts`, `paintops.ts` | The brush runs on the processor, dab by dab, so a stroke looks the same everywhere. Healing, clone, smudge and the background eraser are the same brush with another rule for what a dab does |
| Smart objects | `smart.ts` | A document inside the document. Moving, bending or filtering starts from what's inside every time, so nothing wears out |
| Filters | `filters/` | Each is a small description: its settings and the steps it draws. They run on a layer, a mask, a smart object or the preview tiles alike |
| Heavy tools | `algo/` | Selections, edges, healing, filling and content-aware scaling run in a worker, so the page never stands still. If a browser can't do that, they run on the page |
| Presets | `presets/` | Brush tips, patterns, shapes, gradients and styles are written as formulas and paths. There's nothing to download or license |
| Layouts | `ui/`, `mobile/` | One set of panels and windows. On a phone the windows become sheets that push the picture up instead of covering it |
| Files | `io/` | Work is saved tile by tile as you go. `.editphoto` is the same thing in one file. `.psd` files are read for their layers, groups, masks and blend modes |

`tests/photo.run.ts` uses it with a real mouse, keys and fingers. With `all` it runs every menu command, filter and tool once.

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

### Beta updates

People with Plus can switch on beta updates. A beta is an ordinary GitHub release marked as a pre-release, which the normal update check never sees. When it turns out well the mark comes off, so everyone gets the very same files. If it doesn't, the next number fixes it.

1. Give `package.json` a new version, write `docs/releases/vX.md`, put the version in `.github/beta.json`, and push to `next`.
2. Put the signed Android app on `signed-android`, then run the build on `next` again. It publishes the beta.
3. For the web app, put the version and the SHA-256 of `EditApp-web.tgz` in `.github/beta.json` on `main`. The website then has it at `/beta/`, next to the one everyone uses. Both share projects, settings and the sign-in.
4. To release it for everyone, bring `main` up to `next`.

A beta may only add things to the database, because everyone else is still on the old version. The offer is made only to people with Plus, but the files are on a public release page, like the source code, so this is an early look and not a lock.

## EditApp Plus and tips

The Plus effects are data, not code: a list of drawing steps that `src/plus/run.ts` carries out. That list isn't in the app or this repository. It's in the `private.plus_pack` table, and the `plus_pack()` function returns it only when the signed-in person has Plus. The app checks its fingerprint, uses it, and keeps a copy encrypted with a key the browser won't export, tied to the account and valid for a week at most. Turning the clock back, editing the app's state or copying the file to another account gives nothing.

Reaching for something from Plus without having it shows why, right away (`src/plus/gate.ts`). The buttons ask first, and `edit()` in the store checks every change once more, so pasting, dropping, links, captions and typed edits can't slip one in. A project that already has Plus effects opens for everyone; they just aren't drawn, and exporting says so first. The honest limit: someone who has Plus has the effects on their device, and no app can stop a determined person from copying what's on their own device.

Stripe is the only truth about who has paid. Whatever happens (a webhook, someone returning to the page, a cancel button), the worker asks Stripe how that customer's subscription stands and writes the answer down, so messages can arrive twice or out of order without harm. The app gets a one-time pass for the payment page, so people don't sign in a second time in the browser.

## Tests with a real backend

`tests/stack` starts Postgres with our own migrations and rules, PostgREST, and a gateway that speaks sign-in, files and live updates. The `*.run.ts` tests drive several browsers against it as different people, including someone trying what they shouldn't.

## Preview pictures

The pictures on the effect, transition, text and template tiles are made by the app's own renderer, on scenes we built and rendered in Blender (`scripts/plates`, credits in `NOTICE.md`). So what a tile shows is what the effect does.

| Pictures | Made with |
| --- | --- |
| Effects, presets and transitions | `npx tsx tests/thumbs.run.ts` |
| Templates | `npx tsx scripts/starters.ts` |
| Site and README screenshots, and the clip on the home page | `npx tsx tests/assets.run.ts` |

The moving ones for Plus are made next to the Plus effects, outside this repository.
