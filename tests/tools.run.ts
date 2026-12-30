import { mkdirSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
const { page, close } = await open('index.html', { width: 1500, height: 920 })
const wait = (n: number) => page.waitForTimeout(n)
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
await page.click('text=Pro style')
await page.waitForSelector('.home')
await wait(200)
await page.click('button:has-text("16:9")')
await page.click('button:has-text("Create")')
await page.waitForSelector('.tl')
const imp = async (f: string[]) => {
  const n = await page.evaluate('Object.keys(window.ea.get().project.assets).length')
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+i')])
  await fc.setFiles(f)
  await page.waitForFunction(`!window.ea.get().busy && Object.keys(window.ea.get().project.assets).length >= ${(n as number) + f.length}`)
}
await imp(['test-media/subject.mp4'])
// place it
await page.evaluate(`(() => { const s = window.ea.get(), a = Object.values(s.project.assets)[0]; window.ea.placeAssets([a.id]) })()`)
const placed = await page.evaluate(`window.ea.get().project.comps[window.ea.get().comp].layers.length`)
if (!placed) {
  await page.dblclick('.proj li:has-text("subject.mp4"), [data-asset]:has-text("subject.mp4")').catch(() => {})
  await wait(400)
}
const lid = await page.evaluate(
  `(() => { const c = window.ea.get().project.comps[window.ea.get().comp]; const l = c.layers.find(l => l.type === 'video'); if (l) window.ea.set({ sel: [l.id] }); return l?.id })()`,
)
ok('clip on timeline', !!lid)

// AI menu opens the hub
await page.click('nav button:has-text("AI")')
await page.click('.menu >> text=AI tools…')
await wait(300)
ok('hub opens', (await page.locator('.ai-tools:has-text("Auto captions")').count()) === 1)
await page.screenshot({ path: 'test-out/tools-home.png' })
await page.click('.ai-card:has-text("Remove background")')
await wait(200)
console.log('sel now', await page.evaluate(`JSON.stringify(window.ea.get().sel)`))
await page.screenshot({ path: 'test-out/tools-cut0.png' })
ok('cutout panel names the clip', (await page.locator('.ai-tools b:has-text("subject")').count()) >= 1)
const t0 = Date.now()
await page.click('.ai-card:has-text("Remove background")')
for (let i = 0; i < 40; i++) {
  await wait(5000)
  const t: string = await page.evaluate(`document.querySelector('.ai-tools')?.innerText.replace(/\\s+/g,' ').slice(0,160)`)
  console.log('  ', t)
  if (!t || /Frame 9\d of|couldn/.test(t)) break
}
await page.waitForFunction(
  `(() => { const c = window.ea.get().project.comps[window.ea.get().comp]; return c.layers.some(l => l.matte) || !!document.querySelector('.ai-err') })()`,
  null,
  { timeout: 240000 },
)
console.log('  err:', await page.evaluate(`document.querySelector('.ai-err')?.textContent || 'none'`))
console.log('cutout took', ((Date.now() - t0) / 1000).toFixed(1), 's for 90 frames')
const info: any = await page.evaluate(
  `(() => { const c = window.ea.get().project.comps[window.ea.get().comp], l = c.layers.find(l => l.matte), m = c.layers.find(x => x.id === l.matte.layer); return { mode: l.matte.mode, hidden: !m.visible, parent: m.parent === l.id, n: c.layers.length } })()`,
)
ok('luma matte on a hidden parented mask', info.mode === 'luma' && info.hidden && info.parent, JSON.stringify(info))
// render a frame and check the background is now transparent while the ball stays
await page.evaluate(`window.ea.set({ time: 1.5 })`)
await wait(600)
await page.screenshot({ path: 'test-out/tools-cutout.png' })
const px = await page
  .evaluate(
    `(async () => {
  const { Renderer } = await import('/src/engine/renderer.ts')
  const s = window.ea.get(), c = s.project.comps[s.comp], cv = new OffscreenCanvas(c.w, c.h), r = new Renderer(cv, 4096)
  await r.render(s.project, s.comp, 1.5, { scale: 1, samples: 1, bg: false })
  const bm = await createImageBitmap(await cv.convertToBlob())
  const g = new OffscreenCanvas(c.w, c.h), x = g.getContext('2d'); x.drawImage(bm, 0, 0)
  const at = (u, v) => Array.from(x.getImageData(Math.round(u * c.w), Math.round(v * c.h), 1, 1).data)
  return { ball: at((120 + 150 + 80) / 640, (100 + 80) / 360), bg: at(0.05, 0.9) }
})()`,
  )
  .catch(e => ({ err: String(e) }))
console.log('pixels', JSON.stringify(px))

// text behind subject
await page.click('nav button:has-text("AI")')
await page.click('.menu >> text=Text behind subject…')
await wait(200)
await page.click('.ai-card:has-text("Text behind subject")')
await wait(800)
const order = await page.evaluate(
  `window.ea.get().project.comps[window.ea.get().comp].layers.map(l => l.type + (l.matte ? '*' : '') + (l.visible === false ? '-' : ''))`,
)
ok(
  'subject copy above text above clip',
  JSON.stringify(order).includes('"video*","text","video"') || JSON.stringify(order).includes('"video*","text","video-"'),
  JSON.stringify(order),
)
await page.screenshot({ path: 'test-out/tools-behind.png' })

// cut to the beat
await imp(['test-media/beat.wav'])
await page.click('nav button:has-text("AI")')
await page.click('.menu >> text=Cut to the beat…')
await wait(300)
await page.screenshot({ path: 'test-out/tools-beat.png' })
await page.click('button:has-text("Make the edit")')
await page.waitForFunction(`window.ea.get().project.comps[window.ea.get().comp].name === 'Beat edit'`, null, { timeout: 30000 })
const cuts = await page.evaluate(`window.ea.get().project.comps[window.ea.get().comp].layers.length`)
ok('beat edit made', (cuts as number) > 3, cuts)

// captions panel opens with the clip (no network call here)
await page.click('nav button:has-text("AI")')
await page.click('.menu >> text=Auto captions…')
await wait(300)
ok('captions shows sign-in / AI choice or panel', (await page.locator('.c-sheet').count()) === 1)
await page.screenshot({ path: 'test-out/tools-captions.png' })
console.log(bad ? `FAILED ${bad}` : 'all passed')
await close()
if (bad) process.exit(1)
