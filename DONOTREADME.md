# EditApp

A free layer-based video editor for velocity edits, shakes, 3D and motion graphics, with a full photo editor inside. No watermark, and up to 5 people can edit a project together.

![The editor](docs/img/editor.jpg)

## Download

| | |
| --- | --- |
| **Windows** 10 or 11, 64-bit | [EditApp-Setup.exe](https://github.com/JuneJune3/editapp/releases/latest/download/EditApp-Setup.exe) |
| **Android** 10 or newer | [EditApp.apk](https://github.com/JuneJune3/editapp/releases/latest/download/EditApp.apk) |
| **iPhone** | Open [editapp.pages.dev/app](https://editapp.pages.dev/app/) in Safari, tap Share, then **Add to Home Screen** |

The Windows installer isn't signed with a paid certificate, so Windows may warn you. Choose **More info**, then **Run anyway**. Android asks before installing apps from outside the Play Store.

## Two styles

The app asks which one you want on first start. Switch any time from the menu; both open the same projects.

- **Mobile style**: a main track, big tools and touch controls, made for phones and quick edits
- **Pro style**: layers, panels, a graph editor and shortcuts, made for computers and bigger edits

## Editing together

Sign in with Google or Discord (you can add a password afterwards), open a project and pick **Together**. You get a 6-letter code, a link and a QR code; anyone who uses one joins the same timeline, on a computer or a phone. Up to 5 people, everyone can change anything, and you see each other's cursors and playheads.

- **Friends, messages and calls**: add someone by username, text them, or call them while you edit. Sound goes straight between the devices. Messages and calls arrive while EditApp is open.
- **Parts and notes**: give people a stretch of the edit, and leave notes at a moment on the timeline.
- **Versions**: go back to an earlier state at any time.
- **Offline**: keep working without a connection. Changes are sent when you're back; if two people changed the same thing, the newest wins and the other is kept under versions.
- **Every device**: your projects follow your account. Settings turns this off.

Clips are not uploaded. Each person adds their own copy of the footage, and a clip you don't have shows up as missing until you do. Editing on your own needs no account.

## AI tools

Everything is under the **AI** menu (Pro) or **AI tools** (Mobile).

- **Edit by typing**: write what you want (“zoom on every beat, shake it on the drop”). It turns into ordinary layers, and one tap takes it all back.
- **Find clips** picks the best short moments from a long video, gives each a score, and cuts it into its own vertical comp with captions. It can keep the speaker in the frame.
- **Clips from a link** (Windows and Android apps): paste a YouTube or Twitch link, optionally just part of it, and the video downloads straight to your device with yt-dlp and FFmpeg. The tools are fetched from their projects on GitHub the first time, and kept only if their SHA-256 sums match. Not in browsers, iPhone, Mac or Linux.
- **Write your own captions**: everything goes in one box and gets cut into one word at a time, a few words, or lines. Or it rolls up like a teleprompter. Without the AI they show one after another, for free. With it, each word lands where you say it.
- **Song captions**: type the song's name and the AI writes down what's sung, in time. It finds where the song starts and ends in your clip, and you can move both ends. Or paste the words yourself and it only times them. Make a text on your edit first and the captions look just like it. It never looks lyrics up anywhere, so singing can be misheard.
- **Auto captions**: in any text look, yours included, with the word being said lit up. Pick how they appear, the font, size, colors, outline, a box behind them, how many words at a time and where. Open it again to change all of them at once, or press **Same look for all captions** on one you styled by hand.
- **Edit by words**: strike words out of the transcript and the video closes up. Finds the ums and repeats for you. **Search your clips** jumps to where something is said.
- **Opening line**, **Emojis and zooms** and **Lyric video**: written and timed for you.
- **Face and object tracking**: stick text or a picture to it, blur it or everyone else, keep it in the frame, zoom in on the beat, big head, glowing eyes. YuNet and our own tracker, on your device, free.
- **Cut to the beat**: your clips cut on a song's beats, as a new comp. Free, runs on your device.
- **Auto velocity** and **Cut out pauses**: one tap each, on your device.
- **Beat effects**, **sound effects** and **voice effects**: zooms, shakes and light on every beat or the drop; whooshes and hits on your cuts; deep, high, robot, radio and cleaned-up voices. All made on your device.
- **Match colors**, **3D photo**, **Split screen**, **Before and after**, **Comment card**, **Countdown**, **Rough cut** and **Every size** (one edit in 9:16, 4:5, 1:1 and 16:9).
- **Your brand**: colors, a caption look and a logo that new clips use by themselves.
- **Learn from an edit**: put in a clip you like and see its cuts, beats, flashes, zooms, shakes and speed changes, and which tool makes each one. It plays beside your project; it never builds the edit for you.
- **Remove background** and **Text behind subject**: U²-Net on ONNX Runtime, on your device, free.

**Credits:** sign in to use the AI. A minute of audio costs 1 credit and picking clips costs 1. It runs on a Cloudflare Worker (`worker/ai.js`) that checks your credits in Supabase. Until EditApp Plus is for sale everyone gets 30 a day; after that the daily credits come with Plus, and the ones people earn keep working.

## 3D

Under **3D** in both styles. Everything in it is free and works offline.

- **Shapes** with photos and videos on their sides, shapes you draw, flat shapes made solid, and models from `.glb`, `.gltf`, `.obj` and `.stl` files (without compression, up to 500,000 triangles)
- **Scenes**: six ready-made ones with a camera move. Add your pictures first or after
- **Camera**: drag to go around, slide or look; two fingers or the wheel go nearer. **Save view** makes keyframes, **Record** writes down your moves while the edit plays, and **Tilt phone** makes the phone the camera

Solids and flat 3D layers share one space, so what's nearer hides what's behind it. A solid with effects, a blend mode or background blur is laid over the others instead.

## Templates

Twenty-six ready-made templates come with the app and work right away, offline and without an account. Below them are the ones people share. **Use template** opens a copy with empty spots: pick your clips and photos all at once or one by one, add a song if you like, and change the words. The ready-made ones are written in `src/templates/starters.ts`; `npx tsx scripts/starters.ts` draws their previews and the website's templates page. **Make a template** turns any edit into one: say what goes in each spot, pick which words people can change, and keep it on your device or share it with everyone. Shared ones are up right away. One that's reported, or has certain words or links in it, is hidden until the app owner has looked; all of that is decided in the database (`supabase/migrations/20261224080000_everyone_shares_templates.sql`). People can also **apply to be a creator** and earn 2 AI credits each time someone new uses one of theirs. Earned credits never run out. Templates can be saved for offline use and remixed, and everyone who shares has a page. A **weekly challenge** has a new theme every Monday; the app owner checks each video before anyone sees it. **Clip battles** put two friends' clips side by side for their friends to vote on, and **Top creators** lists whose templates people use most.

## Sounds

The sound library has songs, beats, sound effects and voices that people share, and eight beats made on your device. Search it from **Audio**, the **Sound** menu, the audio studio, or a template's empty song spot. Anyone can use a sound. Sharing needs an account and a tick that it's yours to share. A reported sound is hidden until the owner has listened to it.

## Photo editor

**Edit a photo** on the home screen opens a layered photo editor. It's free, works offline, and keeps your photos on your device.

![The photo editor](docs/img/photo.jpg)

- **Layers** of every kind: pixels, text, shapes, fills, 16 adjustments, groups and smart objects, with masks, clipping, 27 blend modes, Blend If and layer styles
- **57 tools** in one column with the usual keys: marquees, lassos, object and quick selection, healing, clone, patch, brushes, gradients, a pen, shapes and type
- **Selections** that find the subject by themselves, and Select and Mask for hair
- **123 filters**, a gallery to stack them, Push & Reshape, and Light & Color for whole photos. On a smart object they stay editable
- **86 brushes** (glass, cracks, smoke, splatter, watercolor, pixels), 49 styles, 87 shapes, 72 gradients, 38 patterns, and your own
- **Files**: opens and saves its own `.editphoto` files with layers, opens layered `.psd` files, exports PNG, JPG, WebP and animated GIF, or puts the picture into a video project
- **On a phone** the same editor sits at the bottom of the screen: sliders for size and opacity up the side, two fingers to undo or zoom, three to redo
- **Ten short guides** under Help, such as neon text, a shattered portrait, a double exposure and smooth skin that keeps its texture

**Ctrl+F** finds every tool and command by name.

## Clips and posting

**My clips** keeps every finished video on your device, with its title, caption and score. The schedule plans them: a gap between posts, days and times you pick, or the times that did best in [Buffer's 2026 studies](https://buffer.com/library/best-time-to-post-social-media/). Drag clips around a month view to move them.

You post them yourself: EditApp copies the caption and hands the video to the app or site you pick. The Android app reminds you with a notification, also when it's closed. Anywhere else, add the plan to your own calendar.

Uploading straight to YouTube is built, but only the owner can switch it on. YouTube locks videos as private for good when they come from an app it hasn't checked yet, so it stays off until Google has approved EditApp. TikTok has no open auto-post.

## EditApp Plus and tips

Both are optional and off until the owner turns them on in the app, under **Things to review**, **Payments**. Plus is a weekly, monthly or yearly plan with 22 extra effects, the transitions, animations and text looks made from them, and AI credits every day. The other effects and tools are free. A one-time tip gets people AI credits, an app color, a heart by their name, and money off Plus.

**Where the Plus effects are:** not in this repository. The app knows their names and settings (`src/plus/list.ts`) and can draw them from a recipe (`src/plus/run.ts`), but the recipes are in the database, and `plus_pack()` only gives them to someone with Plus. So there's nothing here to unlock. A copy stays on the device for up to a week, encrypted, so they work offline.

People pay on EditApp's own page (`site/plus/`), and Stripe handles the card. `worker/pay.js` talks to Stripe, checks that messages really come from it, and writes down how each plan stands. It needs a restricted Stripe key, added to the worker as the secret `STRIPE_KEY`, that may write Checkout Sessions, Customers, Subscriptions, Invoices, Products, Prices, Coupons, SetupIntents and Webhook Endpoints, and read Charges.

## Text looks

A menu of ready-made text looks (**Looks** tab on mobile, **Ready-made looks** in the Pro text controls). To color only some words, select them in the text box, or tap them under it, and pick a color. The color stays on those letters while you keep typing. Keep the look of your own text under **Yours**, and send it to anyone as a link; the whole look is in the link. Each tile shows a live animated preview; tap one to apply the whole thing — font, colour, outline, glow and an in-animation — to your text at once. Looks like Neon, Caption, Punch, Comic, Typewriter and Wave are built from the engine's per-character animations (now including Bounce, Wave, Elastic and Roll), so they render and export the same as hand-made text. The typography-edit looks — **Chrome, Holo, Gold, Big Title, Kinetic** — use a new gradient/gloss text fill (icy chrome, holographic, metallic gold) for the big-bold-caps style popular in TikTok typography edits.

## Quick start (Pro style)

1. Pick a shape and press **Create**.
2. Drop in your clips and a song.
3. Open **Velocity** on the right, press **Find beats**, select your clip and press **Sync speed to beats**.
4. Add a preset or an effect by double-clicking it, or type in the search box and press Enter.
5. Press **Export**.

Press F1 in the app for all shortcuts.

## Build it yourself

Needs [Node.js](https://nodejs.org) 22 or newer. The Windows app also needs [Rust](https://rustup.rs) and Microsoft's C++ build tools, and its installer needs [NSIS](https://nsis.sourceforge.io).

```
npm install
npm start          # run the Windows app
npm run dev        # or just the page, in a browser
npm test           # quick tests
npm run dist       # build the Windows installer into release/
npm run build:web      # build the web app into site/app/
npm run build:android  # prepare android/, then build it with Gradle or Android Studio
```

`npm run test:engine`, `npm run test:ui` and the other files in `tests/` drive a real browser and need Google Chrome and ffmpeg.

[How EditApp is designed and built](docs/DESIGN.md)

## License

MIT. Bundled parts keep their own licenses: see [NOTICE](NOTICE.md). EditApp is an independent project.

Made by JuneJune3 with help from Claude.
