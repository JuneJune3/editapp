// Following faces and things. Needs a clip with two people in it at $FACES (or /tmp/face/walk.mp4); it's not in the repository because it shows a real person.
import { existsSync, mkdirSync } from 'fs'
import { open } from './browser'
const CLIP = process.env.FACES ?? '/tmp/face/walk.mp4'
if (!existsSync(CLIP)) {
  console.log('skipped: no test clip')
  process.exit(0)
}
mkdirSync('/tmp/shots', { recursive: true })
const { page, close } = await open('index.html', { width: 1500, height: 920 }),
  wait = (n: number) => page.waitForTimeout(n)
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : typeof i === 'string' ? i : JSON.stringify(i))
}
const comp = () => page.evaluate(`JSON.parse(JSON.stringify(window.ea.get().project.comps[window.ea.get().comp]))`) as Promise<any>
const fresh = async (shape: string) => {
  await page.evaluate(`window.ea.set({ view: 'home' })`)
  await page.waitForSelector('.home')
  await page.click(`button:has-text("${shape}")`)
  await page.click('button:has-text("Create")')
  await page.waitForSelector('.tl')
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+i')])
  await fc.setFiles([CLIP])
  await page.waitForFunction(`!window.ea.get().busy && Object.keys(window.ea.get().project.assets).length >= 1`)
  await page.evaluate(
    `(() => { const s = window.ea.get(), a = Object.values(s.project.assets)[0]; if (!window.ea.get().project.comps[s.comp].layers.length) window.ea.placeAssets([a.id]); const c = window.ea.get().project.comps[window.ea.get().comp]; window.ea.set({ sel: [c.layers.find(l => l.type === 'video').id], time: 0 }) })()`,
  )
}
const panel = async (at = 0) => {
  await page.evaluate(
    `(() => { const c = window.ea.get().project.comps[window.ea.get().comp]; window.ea.set({ time: ${at}, sel: [c.layers.find(l => l.type === 'video').id] }) })()`,
  )
  await page.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools('track'))`)
  await page.waitForSelector('.tr-pic .f', { timeout: 30000 })
}
const run = async (name: string) => {
  await page.click(name)
  await page.waitForFunction(`!document.querySelector('.ai-tools') || !!document.querySelector('.ai-err')`, null, { timeout: 90000 })
  const e = await page.evaluate(`document.querySelector('.ai-err')?.textContent ?? ''`)
  if (e) console.log('   error:', e)
  return !e
}
const at = (k: any, t: number) => {
  if (!k.k) return k.v
  const i = k.k.findLastIndex((x: any) => x.t <= t)
  if (i < 0) return k.k[0].v
  const a = k.k[i],
    b = k.k[i + 1]
  if (!b) return a.v
  const u = (t - a.t) / (b.t - a.t),
    f = (p: number, q: number) => p + (q - p) * u
  return Array.isArray(a.v) ? a.v.map((v: number, j: number) => f(v, b.v[j])) : f(a.v, b.v)
}
/** Where the big face's middle really is: the clip was made from these numbers, and the face sits a little below the middle of the pasted picture. */
const truth = (t: number) => {
  const k = 1.2 + 0.25 * t
  return [120 + 260 * t + (160 * k) / 2, 230 + 60 * Math.sin(t * 2) + (200 * k) / 2, 160 * k]
}
await page.click('text=Pro style')
await page.waitForSelector('.home')
try {
  await fresh('16:9')
  const t0 = Date.now()
  await panel()
  ok('both faces are found', (await page.locator('.tr-pic .f').count()) === 2, await page.locator('.tr-pic .f').count())
  await wait(300)
  await page.screenshot({ path: '/tmp/shots/track-pick.png' })
  await page.waitForSelector('.ai-card:not([disabled]):has-text("Hide it")')
  ok('the bigger face is picked first', await run('.ai-card:has-text("Hide it")'))
  console.log('   took', ((Date.now() - t0) / 1000).toFixed(1), 's')
  let c = await comp(),
    a = c.layers.find((l: any) => l.type === 'adjust'),
    W = c.w,
    K = W / 1280
  const off = [0.1, 0.8, 1.5, 2.2, 2.9].map(t => {
      const o = at(a.masks[0].p.offset, t - a.start),
        [x, y, w] = truth(t),
        e = Math.hypot(o[0] + c.w / 2 - x * K, o[1] + c.h / 2 - y * K) / (w * K)
      return +e.toFixed(3)
    }),
    miss = Math.max(...off) - Math.min(...off)
  ok('the blocks stay on the face', Math.max(...off) < 0.28 && miss < 0.12, off)
  ok('with only a few keyframes', a.masks[0].p.offset.k.length < 25, a.masks[0].p.offset.k.length)
  for (const t of [0.4, 2.4]) {
    await page.evaluate(`window.ea.set({ time: ${t}, sel: [] })`)
    await wait(1200)
    await page
      .locator('.view, .stage, canvas')
      .first()
      .screenshot({ path: `/tmp/shots/track-hide-${t}.png` })
      .catch(() => {})
  }
  await page.screenshot({ path: '/tmp/shots/track-hide.png' })
  await panel(0.5)
  ok('everyone else can be hidden', await run('.ai-card:has-text("Hide everyone else")'))
  c = await comp()
  const els = c.layers.filter((l: any) => l.type === 'adjust')
  const o2 = at(els.find((l: any) => l.id !== a.id).masks[0].p.offset, 1)
  ok('and it’s the other one', els.length === 2 && o2[0] + c.w / 2 > 1050 * K, o2)
  await panel(1)
  ok('text sticks to a face', await run('.ai-card:has-text("Stick text")'))
  c = await comp()
  let t = c.layers.find((l: any) => l.type === 'text')
  const up = [0.5, 2.5].map(q => {
    const p = at(t.p.pos, q - t.start),
      [x, y] = truth(q)
    return [Math.abs(p[0] - x * K) / (truth(q)[2] * K), (p[1] - y * K) / (truth(q)[2] * K)]
  })
  ok(
    'above the head, all the way',
    up.every(([x, y]) => x < 0.25 && y < -0.6),
    up,
  )
  const g = [at(t.p.scale, 0.1), at(t.p.scale, 2.9)]
  ok('and grows as they come closer', g[1][0] > g[0][0] * 1.3, g)
  await panel(1)
  await page.click('.tr-emoji button:nth-child(5)')
  await page.waitForFunction(`!document.querySelector('.ai-tools')`, null, { timeout: 60000 })
  await panel(1)
  ok('glowing eyes', await run('.ai-card:has-text("Glowing eyes")'))
  await panel(1)
  ok('big head', await run('.ai-card:has-text("Big head")'))
  await page.evaluate(`window.ea.set({ time: 1.2, sel: [] })`)
  await wait(1800)
  await page.screenshot({ path: '/tmp/shots/track-fun.png' })
  // a thing, not a face
  await panel(1.5)
  const b = (await page.locator('.tr-pic canvas').boundingBox())!,
    bx = 600 + 60 * Math.sin(3.3),
    P = (x: number, y: number) => [b.x + (x / 1280) * b.width, b.y + (y / 720) * b.height]
  const [x0, y0] = P(bx - 8, 52),
    [x1, y1] = P(bx + 48, 108)
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2)
  await page.mouse.move(x1, y1)
  await page.mouse.up()
  ok('anything can be picked with a box', /in the box/.test((await page.textContent('.ai-tools .c-body'))!))
  await page.screenshot({ path: '/tmp/shots/track-box.png' })
  ok('and followed', await run('.ai-card:has-text("Blur it")'))
  c = await comp()
  a = c.layers.find((l: any) => l.name === 'Blurred')
  const th = [0.1, 0.7, 1.5, 2.3, 2.9].map(q => {
    const o = at(a.masks[0].p.offset, q - a.start)
    return Math.abs(o[0] + c.w / 2 - (620 + 60 * Math.sin(q * 2.2)) * K)
  })
  ok('forward and backward', Math.max(...th) < 14 * K && a.in < 0.15 && a.out > 2.85, [th, a.in, a.out])
  const undo = c.layers.length
  await page.keyboard.press('Control+z')
  ok('one undo takes it off', (await comp()).layers.length === undo - 1)
  // keep in frame, in a vertical edit
  await fresh('9:16')
  await panel(1)
  ok('keep in frame', await run('.ai-card:has-text("Keep it in frame")'))
  c = await comp()
  const v = c.layers.find((l: any) => l.type === 'video'),
    k = v.p.scale.v[0] / 100
  const mid = [0.3, 1, 1.7, 2.6].map(q => {
    const p = at(v.p.pos, q),
      x = p[0] + (truth(q)[0] - 640) * k
    return x / c.w
  })
  ok(
    'the face stays in the middle part',
    mid.every(m => m > 0.2 && m < 0.8),
    mid,
  )
  ok(
    'no empty edges',
    v.p.pos.k.every((x: any) => x.v[0] - 640 * k <= 1 && x.v[0] + 640 * k >= c.w - 1),
  )
  ok('and the camera is calm', v.p.pos.k.length < 9, v.p.pos.k.length)
  await page.evaluate(`window.ea.set({ time: 2.4, sel: [] })`)
  await wait(1200)
  await page.screenshot({ path: '/tmp/shots/track-frame.png' })
} catch (e) {
  ok('ran to the end', false, String((e as Error).stack).slice(0, 700))
  await page.screenshot({ path: '/tmp/shots/stop-0.png' })
}
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
