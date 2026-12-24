# EditApp

A free layer-based video editor for velocity edits, shakes, 3D and motion graphics. No watermark, and up to 5 people can edit a project together.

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

- **Mobile style**: a main track, big tools and touch controls, in the spirit of CapCut, Blurrr and Alight Motion
- **Pro style**: layers, panels, a graph editor and shortcuts, laid out like After Effects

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

- **Find clips** picks the best short moments from a long video and cuts each into its own vertical comp with captions.
- **Clips from a link** (Windows and Android apps): paste a YouTube or Twitch link, optionally just part of it, and the video downloads straight to your device with yt-dlp and FFmpeg. The tools are fetched once from their official GitHub releases and checked against the published SHA-256 sums. Not in browsers, iPhone, Mac or Linux.
- **Auto captions**: word-by-word captions in any text look.
- **Cut to the beat**: your clips cut on a song's beats, as a new comp. Free, runs on your device.
- **Auto velocity** and **Cut out pauses**: one tap each, on your device.
- **Learn from an edit**: put in a clip you like and see its cuts, beats, flashes, zooms, shakes and speed changes, and which tool makes each one. It plays beside your project; it never builds the edit for you.
- **Remove background** and **Text behind subject**: U²-Net on ONNX Runtime, on your device, free.

**Which AI:** EditApp AI is built in. Sign in and get 30 free credits a day (a minute of audio costs 1, picking clips costs 1). Or use your own Google Gemini or OpenAI key, kept only on your device. The built-in AI runs on a Cloudflare Worker (`worker/ai.js`) that checks your credits in Supabase.

## Templates

A CapCut-style feed of edits shared by creators. **Use template** opens a copy with empty spots that you fill with your own clips, photos and song. Anyone signed in can **apply to be a creator**; approved creators share an edit with **Share as template** and earn 2 AI credits each time a new person uses it. Earned credits never run out. Templates can be saved for offline use and remixed, and every creator has a page. A **weekly challenge** has a new theme every Monday; the app owner checks each video before anyone sees it.

## Posting

The posting schedule uploads each clip to YouTube once, with YouTube's own scheduled publish, so nothing has to stay running. Connecting YouTube asks Google for upload permission; that permission lasts an hour, then it's one tap to reconnect. Until Google reviews EditApp's YouTube access, uploads stay private. TikTok has no open auto-post, so clips are exported for you to post.

## EditApp Plus

An optional monthly plan with more AI credits a day; everything else stays free. People pay on EditApp's own page (`site/plus/`), and Stripe handles the card. `worker/pay.js` talks to Stripe, checks that messages really come from it, and writes down how each plan stands. It's off until the owner turns it on in the app, under **Things to review**, **Plus**, after adding a restricted Stripe key to the worker as the secret `STRIPE_KEY`.

## Text looks

A CapCut-style menu of ready-made text looks (**Looks** tab on mobile, **Ready-made looks** in the Pro text controls). Each tile shows a live animated preview; tap one to apply the whole thing — font, colour, outline, glow and an in-animation — to your text at once. Looks like Neon, Caption, Punch, Comic, Typewriter and Wave are built from the engine's per-character animations (now including Bounce, Wave, Elastic and Roll), so they render and export the same as hand-made text. The typography-edit looks — **Chrome, Holo, Gold, Big Title, Kinetic** — use a new gradient/gloss text fill (icy chrome, holographic, metallic gold) for the big-bold-caps style popular in TikTok typography edits.

## Quick start (Pro style)

1. Pick a shape and press **Create**.
2. Drop in your clips and a song.
3. Open **Velocity** on the right, press **Find beats**, select your clip and press **Sync speed to beats**.
4. Add a preset or an effect by double-clicking it, or type in the search box and press Enter.
5. Press **Export**.

Press F1 in the app for all shortcuts. Many match After Effects.

## Build it yourself

Needs [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start          # run the app
npm test           # quick tests
npm run dist       # build the Windows installer into release/
npm run build:web      # build the web app into site/app/
npm run build:android  # prepare android/, then build it with Gradle or Android Studio
```

`npm run test:engine`, `npm run test:ui` and the other files in `tests/` drive a real browser and need Google Chrome and ffmpeg.

[How the design combines After Effects, CapCut, Alight Motion and Blurrr](docs/DESIGN.md)

## License

MIT. Bundled parts keep their own licenses: see [NOTICE](NOTICE.md). EditApp is an independent project and isn't affiliated with Adobe, CapCut, Alight Motion or Blurrr.
