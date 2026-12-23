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

Sign in with Google or Discord, open a project and pick **Edit together**. You get a 6-letter code; anyone who types it joins the same timeline. Up to 5 people, everyone can change anything, and you see each other's cursors, playheads and chat as you work.

Clips are not uploaded. Each person adds their own copy of the footage, and a clip you don't have shows up as missing until you do. Editing on your own needs no account.

## AI clip finder

**File → Find clips with AI** picks the best short moments out of a long video and cuts each one into its own vertical comp with auto captions, ready to tweak and export for Shorts, Reels or TikTok.

It runs on your own AI key, so it's free on the app's side. **Google Gemini** has a free tier that needs no card; **OpenAI** works too (it charges your account, and takes videos up to ~13 minutes). Paste the key once under the dialog's **Connect an AI key** screen. The key is kept only on your device — never saved in a project, shared with co-editors, or sent anywhere but to the AI service itself.

**Posting:** YouTube Shorts upload (with scheduling) is next. TikTok has no simple sign-in-and-post path — an app has to pass TikTok's audit before posts can be public, so for now the clip is exported for you to post. See `docs/DESIGN.md`.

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
