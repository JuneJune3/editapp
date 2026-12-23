# EditApp

A free layer-based video editor for velocity edits, shakes, 3D and motion graphics. No watermark and no account.

![The editor](docs/img/editor.jpg)

## Download

**[Download for Windows](https://github.com/JuneJune3/editapp/releases/latest/download/EditApp-Setup.exe)** (Windows 10 or 11, 64-bit)

The installer isn't signed with a paid certificate, so Windows may say it doesn't recognize the publisher. Choose **More info**, then **Run anyway**.

## Quick start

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
```

`npm run test:engine`, `npm run test:ui` and the other files in `tests/` drive a real browser and need Google Chrome and ffmpeg.

[How the design combines After Effects, CapCut, Alight Motion and Blurrr](docs/DESIGN.md)

## License

MIT. Bundled parts keep their own licenses: see [NOTICE](NOTICE.md). EditApp is an independent project and isn't affiliated with Adobe, CapCut, Alight Motion or Blurrr.
