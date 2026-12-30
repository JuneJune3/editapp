import { mkdirSync, existsSync, statSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
const { page, close } = await open('index.html', { width: 1600, height: 920 })
page.on('filechooser', () => {}) // ask for file choosers from the start, so the first one can't slip by
const shot = (n: string) => page.screenshot({ path: `test-out/${n}.png` }),
  ea = <T>(f: (e: any) => T) => page.evaluate(`(${f})(window.ea)`) as Promise<T>,
  wait = (n: number) => page.waitForTimeout(n)
let bad = 0
const ok = (n: string, v: unknown, info: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, info)
}
const layers = () =>
  ea(e => e.comp().layers.map((l: any) => ({ n: l.name, t: l.type, i: +l.in.toFixed(3), o: +l.out.toFixed(3), fx: l.effects.length })))
await page.click('text=Pro style')
await page.waitForSelector('.home')
await wait(300)
await shot('ui-home')
await page.click('button:has-text("16:9")')
await page.click('button:has-text("Create")')
await page.waitForSelector('.tl')
ok('comp is 16:9', await ea(e => e.comp().w === 1920 && e.comp().h === 1080))
const imp = async (files: string[]) => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+i')])
  await fc.setFiles(files)
  await page.waitForFunction(`!window.ea.get().busy && Object.keys(window.ea.get().project.assets).length >= ${files.length}`)
}
await imp(['test-media/clip.mp4', 'test-media/fractal.mp4', 'test-media/pic.png', 'test-media/beat.wav'])
ok('four files imported', (await ea(e => Object.keys(e.get().project.assets).length)) === 4)
await page.dblclick('.it:has-text("beat.wav")')
await page.dblclick('.it:has-text("clip.mp4")')
await wait(1500)
let L = await layers()
ok('song and clip placed', L.length === 2 && L[0].t === 'video' && L[1].t === 'audio', JSON.stringify(L))
ok('comp grew to the song', (await ea(e => e.comp().dur)) === 16)
await page.click('.lib .tabs button:has-text("Velocity")')
await page.click('button:has-text("Find beats")')
await page.waitForFunction('window.ea.comp().markers.length > 0')
ok('beats marked from the song', (await ea(e => e.comp().markers.length)) > 28, await ea(e => e.comp().markers.length))
await page.click('.ln:text-is("clip")')
await page.click('button:has-text("Sync speed to beats")')
ok(
  'synced clip ends inside its footage',
  await ea(e => {
    const l = e.comp().layers[0],
      k = l.p.speed.k
    let s = 0
    for (let t = 0; t < l.out; t += 0.005) {
      let i = k.findIndex((q: any) => q.t > t)
      if (i < 0) i = k.length - 1
      const a = k[Math.max(0, i - 1)],
        b = k[i]
      s += (0.005 * (a.v + (b.v - a.v) * Math.min(1, Math.max(0, (t - a.t) / Math.max(1e-6, b.t - a.t))))) / 100
    }
    return s <= 6.15
  }),
)
ok('speed keys made', (await ea(e => e.comp().layers[0].p.speed.k?.length)) > 5)
await wait(800)
await shot('ui-velocity')
await page.keyboard.press('Shift+F3')
await wait(300)
await page.click('.gl .prop')
await wait(300)
await shot('ui-graph')
await page.keyboard.press('Shift+F3')
await page.keyboard.press('Control+z')
ok('undo removes velocity', await ea(e => !e.comp().layers[0].p.speed.k))
// split with the keyboard, then a transition on the cut
await ea(e => e.seek(3))
await page.keyboard.press('Control+Shift+D')
L = await layers()
ok('split at 3s', L.length === 3 && L[0].i === 3 && L[1].o === 3, JSON.stringify(L.slice(0, 2)))
await page.click('.lib .tabs button:has-text("Transitions")')
await page.dblclick('.lt:has-text("Zoom through")')
L = await layers()
ok('transition on both clips', L[0].fx === 1 && L[1].fx === 1)
await ea(e => e.seek(2.95))
await wait(900)
await shot('ui-transition')
// drag a bar, trim its edge
const bar = page.locator('.lr').nth(0).locator('.bar'),
  b = (await bar.boundingBox())!,
  before = (await layers())[0]
await page.mouse.move(b.x + b.width / 2, b.y + 10)
await page.mouse.down()
await page.mouse.move(b.x + b.width / 2 + 60, b.y + 12, { steps: 6 })
await page.mouse.up()
let after = (await layers())[0]
ok('drag moves the clip', after.i > before.i && Math.abs(after.o - after.i - (before.o - before.i)) < 1e-3, `${before.i} -> ${after.i}`)
await page.keyboard.press('Control+z')
ok('one undo reverts the whole drag', (await layers())[0].i === before.i)
const b2 = (await bar.boundingBox())!
await page.mouse.move(b2.x + b2.width - 2, b2.y + 10)
await page.mouse.down()
await page.mouse.move(b2.x + b2.width - 40, b2.y + 10, { steps: 5 })
await page.mouse.up()
after = (await layers())[0]
ok('trim end', after.o < before.o, `${before.o} -> ${after.o}`)
// text tool on the canvas
await page.keyboard.press('Control+t')
const st = (await page.locator('.stage').boundingBox())!
await page.mouse.click(st.x + st.width / 2, st.y + st.height * 0.4)
await wait(250)
await page.keyboard.type('HELLO')
await wait(300)
ok('typed text', (await ea(e => e.comp().layers[0].text?.text)) === 'HELLO')
await page.keyboard.press('Escape')
await page.selectOption('select[aria-label="Text animation in"]', 'Pop')
await page.click('.lib .tabs button:has-text("Effects")')
await page.fill('#fxsearch', 'bloom')
await page.keyboard.press('Enter')
ok('search adds effect by tag', (await ea(e => e.comp().layers[0].effects[0]?.type)) === 'dglow')
await page.fill('#fxsearch', '')
await page.keyboard.press('Escape')
await wait(700)
await shot('ui-text')
// move on canvas with autokey
await ea(e => {
  const l = e.comp().layers[0]
  e.toggleAnim({ layer: l.id, group: 'p', name: 'pos' })
  e.seek(4)
})
await wait(500)
await page.mouse.move(st.x + st.width / 2, st.y + st.height * 0.4)
await page.mouse.down()
await page.mouse.move(st.x + st.width / 2 + 90, st.y + st.height * 0.4 + 50, { steps: 6 })
await page.mouse.up()
ok('dragging adds a keyframe', (await ea(e => e.comp().layers[0].p.pos.k.length)) === 2)
// select keys with a box in the timeline, ease, delete
await page.keyboard.press('u')
await wait(200)
const kr = (await page.locator('.sr2').first().boundingBox())!
await page.mouse.move(kr.x + kr.width - 10, kr.y + 2)
await page.mouse.down()
await page.mouse.move(kr.x + 1, kr.y + 18, { steps: 8 })
await page.mouse.up()
ok('box select finds both keys', (await ea(e => e.get().keys.length)) === 2, await ea(e => e.get().keys.length))
await page.keyboard.press('F9')
ok('easy ease', await ea(e => e.comp().layers[0].p.pos.k[0].e.join() === '0.33,0,0.67,1'))
await shot('ui-keys')
// mask, 3d, precompose
await page.click('.ln:text-is("clip") >> nth=0')
await ea(e => e.toggle3D())
await page.click('button[title="Add mask"]')
await page.click('.menu >> text=Ellipse')
await wait(600)
await shot('ui-mask')
ok('mask added', await ea(e => e.selected()[0].masks.length === 1))
await page.keyboard.press('Control+Shift+C')
ok('precomposed', await ea(e => e.get().project.order.length === 2 && e.selected()[0].type === 'comp'))
await wait(600)
// playback
await page.keyboard.press('Home')
await ea(e => e.seek(2))
await page.keyboard.press('Space')
await wait(2500)
const t = await ea(e => e.get().time)
await page.keyboard.press('Space')
ok('plays and pauses', t > 2.5 && (await ea(e => !e.get().playing)), `t=${t.toFixed(2)}`)
// save and reopen
const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Shift+S')])
await dl.saveAs('test-out/p.editapp')
ok('saved file', statSync('test-out/p.editapp').size > 2000)
const n0 = (await layers()).length
await page.click('.logo')
await page.waitForSelector('.home')
const [fc] = await Promise.all([
  page.waitForEvent('filechooser'),
  page.click('.hl button:has-text("Open")').then(() => page.click('button:has-text("Choose files")')),
])
await fc.setFiles('test-out/p.editapp')
await page.waitForSelector('.tl')
ok('reopened', (await layers()).length === n0)
// export through the dialog
await ea(e =>
  e.editComp('w', (c: any) => {
    c.work = [2.5, 3.5]
  }),
)
await page.keyboard.press('Control+m')
await page.selectOption('.modal select[aria-label="Resolution"]', '480')
await shot('ui-export')
const [d2] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('text=Export MP4')])
await d2.saveAs('test-out/ui.mp4')
await wait(300)
await shot('ui-exported')
ok('exported', existsSync('test-out/ui.mp4') && statSync('test-out/ui.mp4').size > 20000, statSync('test-out/ui.mp4').size)
await page.click('.modal >> text=Done')
await page.keyboard.press('F1')
await wait(200)
await shot('ui-shortcuts')
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
