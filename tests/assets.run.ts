// Makes the pictures and the clip used by the README and the download site, from the app itself with the example open.
import { execFileSync } from 'child_process'
import { mkdirSync } from 'fs'
import { open } from './browser'
const only = process.argv.slice(2),
  want = (n: string) => !only.length || only.includes(n)
mkdirSync('test-out', { recursive: true })
const jpg = (from: string, to: string, w: number) =>
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', from, '-vf', `scale=${w}:-2:flags=lanczos`, '-q:v', '3', to])
if (want('pc') || want('demo')) {
  const { page, close } = await open('index.html', { width: 1600, height: 940 }),
    ea = (f: (e: any) => any) => page.evaluate(`(${f})(window.ea)`)
  await page.click('text=Pro style')
  await page.waitForSelector('.home')
  await page.click('text=Explore the example')
  await page.waitForSelector('.lib')
  await page.waitForTimeout(2500)
  if (want('pc')) {
    await ea(e => {
      e.set({ quality: 1 })
      e.set({ sel: [e.comp().layers.find((l: any) => l.name === 'Title').id], tab: 'fx' })
      e.seek(5.8)
    })
    await page.waitForTimeout(5000)
    await page.screenshot({ path: 'test-out/editor.png' })
    jpg('test-out/editor.png', 'site/img/editor.jpg', 1600)
    jpg('test-out/editor.png', 'docs/img/editor.jpg', 1600)
    await ea(e => {
      const l = e.comp().layers.find((l: any) => l.name === 'Camera')
      e.set({ sel: [l.id], graph: true, active: { layer: l.id, group: 'p', name: 'pos' } })
      e.seek(4.9)
    })
    await page.click('.lib .tabs button:has-text("Velocity")')
    await page.waitForTimeout(4000)
    await page.screenshot({ path: 'test-out/graph.png' })
    jpg('test-out/graph.png', 'site/img/graph.jpg', 1600)
  }
  if (want('demo')) {
    await page.keyboard.press('Control+m')
    await page.selectOption('.modal select[aria-label="Resolution"]', '720')
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 900000 }), page.click('text=Export MP4')])
    await d.saveAs('test-out/demo.mp4')
    execFileSync('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-i',
      'test-out/demo.mp4',
      '-an',
      '-vf',
      'scale=720:-2',
      '-c:v',
      'libx264',
      '-preset',
      'veryslow',
      '-crf',
      '27',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      'site/img/demo.mp4',
    ])
    execFileSync('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-ss',
      '6.4',
      '-i',
      'test-out/demo.mp4',
      '-frames:v',
      '1',
      '-q:v',
      '4',
      'site/img/demo.jpg',
    ])
  }
  await close()
}
if (want('phone')) {
  const { page, close } = await open('index.html', { width: 390, height: 800 }, true)
  await page.click('text=Mobile style')
  await page.waitForSelector('.m-home')
  await page.click('text=Explore the example')
  await page.waitForTimeout(3500)
  await page.evaluate(`window.ea.set({ sel: [] }); window.ea.seek(5.8)`)
  await page.waitForTimeout(3500)
  await page.screenshot({ path: 'test-out/phone-ed.png' })
  jpg('test-out/phone-ed.png', 'site/img/phone-ed.jpg', 585)
  await page.evaluate(
    `window.ea.seek(.7); window.ea.set({ sel: [window.ea.comp().layers.find(l => l.name === 'Night drive').id] }); import('/src/mobile/ops.ts').then(m => m.open('effects'))`,
  )
  await page.waitForTimeout(3500)
  await page.screenshot({ path: 'test-out/phone-fx.png' })
  jpg('test-out/phone-fx.png', 'site/img/phone-fx.jpg', 585)
  await close()
}
/** A finished poster in the photo editor: words behind a car, neon, a curve and some light. Every step uses the same commands the buttons do. */
const poster = `(async () => {
  const A = window.A = await photo.all(), O = photo.O, S = A.store, P = await import('/src/photo/presets/brushes.ts'), { STYLES } = await import('/src/photo/presets/styles.ts'), SM = await import('/src/photo/smart.ts'), X = await import('/src/photo/text.ts'), D = await import('/src/photo/doc.ts'), wait = async () => { await new Promise(r => setTimeout(r, 400)); while (photo.ps().busy) await new Promise(r => setTimeout(r, 100)) }
  await A.files.openFiles([new File([await (await fetch('/ex/nightcar.jpg')).blob()], 'Midnight.jpg', { type: 'image/jpeg' })]); A.tools.selectSubject(); await wait()
  const W = S.doc().w, name = n => S.edit('Name', d => O.patchAct(d, l => ({ ...l, name: n }))), look = n => O.setStyles(structuredClone(STYLES.find(s => s.name === n).fx)), word = async (text, y, st) => { const s = { ...X.TS0, ...st }; await document.fonts.load(s.weight + ' 40px "' + s.font + '"'); S.edit('Type', d => D.put(d, [SM.redo(D.mkLayer({ name: text, kind: 'text', text: { ...X.mkText(W / 2, y, s, undefined, 'center'), text, runs: [{ n: text.length, s }] } }), d)])) }
  O.dup('copy'); name('Car'); const car = S.act().id; S.pick([S.doc().layers.at(-1).id]); O.newAdjust('curves', { rgb: [[0, 0], [70, 46], [180, 196], [255, 255]] })
  await word('MIDNIGHT', W * .47, { font: 'Anton', weight: 400, size: W * .235, c: [1, .35, .6] }); look('Neon Pink'); const big = S.act().id; await word('late night drive', W * .13, { font: 'Pacifico', weight: 400, size: W * .085, c: [1, 1, 1] }); look('Neon Blue')
  S.pick([car]); O.newLayer({ name: 'Glow', blend: 'screen', op: 70 }); photo.pset({ fg: [1, .25, .55], bg: [.2, .6, 1] }); A.tools.setTool('brush'); const b = (n, v) => S.setBrush({ ...structuredClone(P.BRUSHES.find(q => q.name === n)), smoothing: 0, op: 100, ...v })
  b('Soft Round', { size: W * .8, flow: 24, op: 40 }); A.paint.paintStart(W * .5, W * .4, 1).end(); b('Bokeh Dots', { size: W * .16, op: 60 }); const p = A.paint.paintStart(W * .05, W * .72, 1, { seed: 4 }); for (let i = 1; i < 16; i++) p.go(W * (.05 + i * .06), W * (.78 + Math.sin(i) * .1), 1, 0); p.end()
  photo.pset({ fg: [1, .25, .55] }); S.pick([big]); A.tools.setTool('move'); O.deselect(); await wait()
})()`
if (want('photo')) {
  const { page, close } = await open('index.html', { width: 1600, height: 940 })
  await page.click('text=Pro style')
  await page.click('.photocta:has-text("Edit a photo")')
  await page.waitForSelector('.ph-hi')
  await page.evaluate(poster)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'test-out/photo.png' })
  jpg('test-out/photo.png', 'site/img/photo.jpg', 1600)
  jpg('test-out/photo.png', 'docs/img/photo.jpg', 1600)
  await close()
  const ph = await open('index.html', { width: 390, height: 800 }, true),
    q = ph.page
  await q.click('text=Mobile style')
  await q.waitForSelector('.m-home')
  await q.locator('.m-quickies button', { hasText: 'Edit a photo' }).tap()
  await q.waitForSelector('.ph-hi')
  await q.evaluate(poster)
  await q.locator('.ph-sheet header [aria-label=Close]').tap()
  await q.waitForTimeout(300)
  await q.locator('.ph-fab .ly').tap()
  await q.waitForTimeout(1200)
  await q.screenshot({ path: 'test-out/phone-ph.png' })
  jpg('test-out/phone-ph.png', 'site/img/phone-ph.jpg', 585)
  await q.locator('.ph-sheet header [aria-label=Close]').tap()
  await q.waitForTimeout(300)
  await q.locator('.cats button', { hasText: 'Filters' }).tap()
  await q.locator('.ph-sheet .hsc.tabs button', { hasText: 'Artistic' }).tap()
  await q.waitForTimeout(6000)
  await q.screenshot({ path: 'test-out/phone-pf.png' })
  jpg('test-out/phone-pf.png', 'site/img/phone-pf.jpg', 585)
  await ph.close()
}
if (want('studio')) {
  for (const phone of [false, true]) {
    const { page, close } = await open('index.html', phone ? { width: 390, height: 800 } : { width: 1600, height: 940 }, phone),
      nav = (t: string) => page.click(phone ? `.au-tabs button:has-text("${t}")` : `.au-dockt button:has-text("${t}")`)
    await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
    await page.click('button:has-text("Audio studio")')
    await page.click('.au-cards .b')
    await page.waitForSelector('.au-rows')
    await page.evaluate(
      `import('/src/studio/store.ts').then(m => { m.edit('demo', q => { const P = q.pats[0], c = q.chans.filter(c => c.kind !== 'drum'); c.forEach((x, i) => { P.notes[x.id] = (i ? [[0, 4, 60], [0, 4, 63], [0, 4, 67], [6, 3, 58], [6, 3, 62], [10, 4, 65], [10, 4, 68]] : [[0, 3, 36], [4, 2, 36], [7, 3, 39], [12, 4, 34]]).map(([t, d, k]) => ({ t, d, k, v: .8 })) }) }) })`,
    )
    if (phone) {
      await page.waitForTimeout(500)
      await page.screenshot({ path: 'test-out/phone-st.png' })
      jpg('test-out/phone-st.png', 'site/img/phone-st.jpg', 585)
      await nav('Song')
    }
    for (let i = 0; i < 4; i++) await page.click('.au-song .au-bar button.chip:has-text("Pattern 1")')
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.au-song button:has-text("Sound or video")')])
    await fc.setFiles('tests/media/look.mp4')
    await page.waitForSelector('.au-clip.sound')
    await page.waitForTimeout(800)
    if (phone) {
      await nav('Remix')
      await page.waitForSelector('.au-wave')
      await page.click('.au-pre button:has-text("Start from")')
      await page.click('.menu >> text=Slowed + reverb')
      await page.waitForTimeout(1200)
      await page.screenshot({ path: 'test-out/phone-rm.png' })
      jpg('test-out/phone-rm.png', 'site/img/phone-rm.jpg', 585)
    } else {
      await page.screenshot({ path: 'test-out/studio.png' })
      jpg('test-out/studio.png', 'site/img/studio.jpg', 1600)
    }
    await close()
  }
}
process.exit(0)
