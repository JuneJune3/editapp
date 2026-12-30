// Filters, adjustments, single colors, curves and wheels on a clip, on a text and on the whole video, by hand, on both layouts.
import { mkdirSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const phone = process.argv.includes('phone'),
  { page, close } = await open('index.html', phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, phone),
  w = (t: number) => page.waitForTimeout(t)
page.setDefaultTimeout(15000)
const S = phone ? '-p' : ''
const ea = (f: string) => page.evaluate(`(e => ${f})(window.ea)`) as Promise<any>,
  pic = async () => {
    await w(500)
    return page.evaluate(
      `(() => { const s = window.ea.preview.view, c = document.createElement('canvas'); c.width = 40; c.height = 70; const x = c.getContext('2d'); x.drawImage(s, 0, 0, 40, 70); const d = x.getImageData(0, 0, 40, 70).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] } return [r, g, b].map(v => v / 2800) })()`,
    ) as Promise<number[]>
  }
const far = (a: number[], b: number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]),
  fx = (t: string) =>
    ea(
      `e.comp().layers.flatMap(l => l.effects.filter(f => f.type === '${t}').map(f => ({ l: l.type, p: Object.fromEntries(Object.entries(f.p).map(([k, v]) => [k, v.k ? 'k' + v.k.length : v.v])) })))`,
    )
const slide = async (name: string, to: number) => {
  const el = page.locator(`input[type=range][aria-label="${name}"]`).first()
  await el.scrollIntoViewIfNeeded()
  await w(250)
  const b = (await page.locator(`input[type=range][aria-label="${name}"]`).first().boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * (0.5 + to / 2), b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
  await w(120)
}
await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
await page.waitForSelector(phone ? '.m-home' : '.home')
if (phone) {
  await page.click('.m-new')
  const [c] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('text=Create').then(() => page.locator('.m-first, .m-add').first().click()),
  ])
  await c.setFiles('tests/media/look.mp4')
} else {
  await page.click('button:has-text("Create")')
  await page.waitForSelector('.tl')
  await w(500)
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+i')])
  await c.setFiles('tests/media/look.mp4')
  await page.dblclick('.it:has-text("look.mp4")')
}
await page.waitForFunction(`window.ea.comp().layers.some(l => l.type === 'video')`)
await w(600)
const pick = (t: string) => ea(`e.set({ sel: [e.comp().layers.find(l => l.type === '${t}').id] })`),
  tab = (n: string) => page.click(phone ? `.m-sheet .m-chips button:text-is("${n}")` : `.cl-tabs button:text-is("${n}")`),
  adj = async (id: string) => {
    if (phone) await page.click(`.cl-icons button:has-text("${id}")`)
  }
await pick('video')
if (phone) {
  await page.click('.m-tools button:has-text("Adjust")')
  await w(700)
} else {
  await w(600)
  await page.click('text=Layer controls')
  await tab('Adjust')
  await page.locator('.cl-sec').first().scrollIntoViewIfNeeded()
}
ok('looking adds nothing', (await fx('grade')).length === 0)
const p0 = await pic()
await adj('Exposure')
await slide('Exposure', 0.7)
let g = (await fx('grade'))[0]
ok('one drag makes it and moves it', g?.p.exp > 55 && g.p.con === 0, g?.p.exp)
const p1 = await pic()
ok('the picture gets brighter', p1[0] + p1[1] + p1[2] > p0[0] + p0[1] + p0[2] + 30, `${p0.map(Math.round)} ${p1.map(Math.round)}`)
for (const [n, id, v] of [
  ['Saturation', 'sat', 0.5],
  ['Whites', 'wh', -0.6],
  ['Blacks', 'bl', -0.6],
  ['Temperature', 'temp', 0.5],
  ['Sharpen', 'shp', 0.4],
  ['Vignette', 'vig', 0.5],
] as [string, string, number][]) {
  await adj(n)
  await slide(n, v)
  g = (await fx('grade'))[0]
  ok(n, v < 0 ? g.p[id] < -20 : g.p[id] > 20, g.p[id])
}
await page.screenshot({ path: `test-out/adjust${S}.png` })
await page.locator('.cl-key:not(:disabled)').first().click()
ok('keyframes work on it', Object.values((await fx('grade'))[0].p).includes('k1'))
await tab('HSL')
await page.click('.cl-dots button[aria-label="Blue"]')
await page.locator('.cl-line input[type=range]').nth(1).scrollIntoViewIfNeeded()
await slide('Blue saturation', -0.9)
ok('one color by itself', (await fx('hslx'))[0]?.p.bs < -70)
await page.screenshot({ path: `test-out/hsl${S}.png` })
await tab('Curves')
await page.locator('.cl-cv>svg').scrollIntoViewIfNeeded()
{
  const b = (await page.locator('.cl-cv>svg').boundingBox())!,
    before = await pic()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.25, { steps: 6 })
  await page.mouse.up()
  ok('the curve bends', Math.abs((await fx('curves'))[0]?.p.m2 - 75) < 3, (await fx('curves'))[0]?.p.m2)
  ok('and brightens the middle', far(await pic(), before) > 20)
}
await page.screenshot({ path: `test-out/curves${S}.png` })
await tab('Color wheels')
await page.locator('.cl-wheel .w').first().scrollIntoViewIfNeeded()
{
  const b = (await page.locator('.cl-wheel .w').first().boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * 0.9, b.y + b.height / 2, { steps: 5 })
  await page.mouse.up()
  const v = (await fx('wheels'))[0]?.p.lift
  ok('a wheel pulls toward its color', v?.[0] > 0.6 && v[1] < 0.5, v)
  const d = (await page.locator('.cl-wheel .w i').first().boundingBox())!
  ok(
    'and the dot is where it was put',
    Math.abs(d.x + d.width / 2 - b.x - b.width * 0.9) < 4 && Math.abs(d.y + d.height / 2 - b.y - b.height / 2) < 4,
  )
}
await page.screenshot({ path: `test-out/wheels${S}.png` })
await tab('Filters')
await page.click('.cl-cats button:has-text("Mono")')
await page.click('.cl .m-tile:has-text("Charcoal")')
const m = await pic()
ok('a filter turns it black and white', Math.abs(m[0] - m[2]) < 14 && (await fx('look')).length === 1, m.map(Math.round))
await page.click('.cl .m-tile:has-text("Mist")')
ok('another takes its place', (await fx('look')).length === 1)
await page.screenshot({ path: `test-out/filters${S}.png` })
// a text takes the same
if (phone) {
  await page.click('.m-sheet .ok')
  await ea('e.set({ sel: [] })')
  await page.click('.m-tools button:has-text("Text")')
  await page.click('.m-tools button:has-text("Add text")')
  await page.fill('#textbox', 'HELLO')
  await page.click('.m-sheet .m-chips button:text-is("More")')
  await w(500)
  await page.screenshot({ path: 'test-out/textmore-p.png' })
  ok('a text lists what overlays can do', (await page.locator('.m-also button').count()) === 8)
  await page.click('.m-also button:has-text("Adjust")')
} else {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+t')
  await w(300)
  if (!(await ea(`e.comp().layers.some(l => l.type === 'text')`))) await page.mouse.click(760, 330)
  await w(400)
  await page.keyboard.press('Escape')
  ok(
    'one text was added',
    (await ea(`e.comp().layers.filter(l => l.type === 'text').length`)) === 1,
    await ea(`JSON.stringify([e.comp().layers.map(l => l.name), e.get().past.map(x => x.label)])`),
  )
  await pick('text')
  await tab('Adjust')
}
await adj('Exposure')
await slide('Exposure', -0.6)
ok(
  'adjust works on a text',
  (await fx('grade')).some((x: any) => x.l === 'text' && x.p.exp < -30),
)
await tab('Filters')
await page.click('.cl-cats button:has-text("Two tones")')
await page.click('.cl .m-tile:has-text("Pink and Blue")')
ok(
  'and so do filters',
  (await fx('look')).some((x: any) => x.l === 'text'),
)
await page.screenshot({ path: `test-out/textcolor${S}.png` })
if (phone) {
  await page.click('.m-sheet .ok')
  const names = async () => page.locator('.m-tools>div button').allInnerTexts()
  const t = await names()
  await page.click('.m-tools button:has-text("Animation")')
  ok(
    'text animation has letters and the moves clips have',
    (await page.locator('.m-sheet .m-chips button').allInnerTexts()).join() === 'Letters,In,Out,Loop',
  )
  await page.click('.m-chips >> text=Loop')
  await page.click('.m-tile:has-text("Handheld")')
  ok(
    'a move goes on a text',
    (await fx('shake')).some((x: any) => x.l === 'text'),
  )
  await page.click('.m-sheet .ok')
  ok(
    'text and overlays share their tools',
    ['Split', 'Animation', 'Effects', 'Filters', 'Adjust', 'Move', 'Mask', 'Blend', 'Curve', '3D', 'Order', 'Copy'].every(n =>
      t.includes(n),
    ),
    t.join(),
  )
}
// on every other one like it
await ea(
  `e.editComp('x', c => { const t = c.layers.find(l => l.type === 'text'); c.layers.unshift({ ...JSON.parse(JSON.stringify(t)), id: 'second', effects: [] }) })`,
)
await ea(`e.set({ sel: [e.comp().layers.find(l => l.type === 'text' && l.id !== 'second').id] })`)
if (phone) await page.click('.m-tools button:has-text("Filters")')
await page.click('button:has-text("Use on all")')
ok(
  'use on all reaches the other texts and not the clip',
  (await ea(`e.comp().layers.find(l => l.id === 'second').effects.map(f => f.type).sort().join()`)) === 'grade,look' &&
    (await fx('look')).length === 3,
)
// the whole video, with nothing picked
await ea(`e.edit('clear', p => { for (const l of p.comps[p.order[0]].layers) l.effects = [] })`)
if (phone) {
  await page.click('.m-sheet .ok')
  await ea('e.set({ sel: [] })')
  await w(200)
  const bk = page.locator('.m-tools .bk')
  if (await bk.count()) await bk.click()
  await page.click('.m-tools button:has-text("Adjust")')
  await adj('Brightness')
  await slide('Brightness', 0.6)
  const a = await ea(`e.comp().layers.filter(l => l.type === 'adjust').map(l => [l.in, l.out >= e.comp().dur - .01, l.effects[0].p.bri.v])`)
  ok(
    'with nothing picked it’s for the whole video, in one drag',
    a.length === 1 && a[0][0] === 0 && a[0][1] && a[0][2] > 35,
    JSON.stringify(a),
  )
  await page.click('.m-sheet .ok')
}
// a project from before the new settings
await ea(
  `e.edit('old', p => { const l = p.comps[p.order[0]].layers.find(l => l.type === 'video'); l.effects = [{ id: 'old1', type: 'grade', on: true, open: true, p: Object.fromEntries(['temp', 'tint', 'con', 'hi', 'sh', 'wh', 'bl', 'vib', 'sat'].map(k => [k, { v: 0 }])) }] })`,
)
await pick('video')
if (phone) await page.click('.m-tools button:has-text("Adjust")')
else await tab('Adjust')
await adj('Clarity')
await slide('Clarity', 0.5)
ok(
  'older projects get the new settings',
  (await fx('grade')).some((x: any) => x.l === 'video' && x.p.cla > 25),
)
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
