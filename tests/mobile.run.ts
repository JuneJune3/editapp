import { mkdirSync, statSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
const { page, close } = await open('index.html', { width: 390, height: 844 }, true)
const cdp = await page.context().newCDPSession(page),
  shot = (n: string) => page.screenshot({ path: `test-out/m-${n}.png` }),
  ea = <T>(f: (e: any) => T) => page.evaluate(`(${f})(window.ea)`) as Promise<T>,
  wait = (n: number) => page.waitForTimeout(n)
let bad = 0
const ok = (n: string, v: unknown, i: unknown = '') => {
  if (!v) bad++
  console.log(v ? 'ok  ' : 'FAIL', n, i)
}
const touch = (type: string, pts: number[][]) =>
  cdp.send('Input.dispatchTouchEvent', { type: type as any, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) })
const swipe = async (a: number[], b: number[], hold = 0, n = 10) => {
  await touch('touchStart', [a])
  if (hold) await wait(hold)
  for (let i = 1; i <= n; i++) {
    await touch('touchMove', [[a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]])
    await wait(16)
  }
  await touch('touchEnd', [])
  await wait(120)
}
const pinch = async (c: number[], r0: number, r1: number, turn = 0) => {
  const P = (r: number, a: number) => [
    [c[0] - Math.cos(a) * r, c[1] - Math.sin(a) * r],
    [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r],
  ]
  await touch('touchStart', [P(r0, 0)[0]])
  await touch('touchStart', P(r0, 0))
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', P(r0 + ((r1 - r0) * i) / 10, (turn * i) / 10))
    await wait(16)
  }
  await touch('touchEnd', [])
  await wait(150)
}
const mid = async (s: string, i = 0) => {
  const b = (await page.locator(s).nth(i).boundingBox())!
  return [b.x + b.width / 2, b.y + b.height / 2]
}
const pick = async (tap: () => Promise<unknown>, files: string[]) => {
  const [f] = await Promise.all([page.waitForEvent('filechooser'), tap()])
  await f.setFiles(files)
  await wait(300)
  await page.waitForFunction('!window.ea.get().busy')
}
const tool = (n: string) => page.locator(`.m-tools button:has(span:text-is("${n}"))`).tap(),
  done = () => page.tap('.m-sheet button[aria-label="Done"]'),
  back = () => page.tap('.m-tools .bk')
const L = () =>
  ea(e => e.comp().layers.map((l: any) => ({ id: l.id, n: l.name, t: l.type, m: !!l.main, i: +l.in.toFixed(2), o: +l.out.toFixed(2) })))
await page.waitForSelector('.m-choose')
await wait(300)
await shot('choose')
await page.tap('text=Mobile style')
await page.waitForSelector('.m-home')
await page.tap('text=New project')
await wait(200)
await shot('new')
await page.tap('.m-newp >> text=Create')
await page.waitForSelector('.m-ed')
await ea(e => e.set({ quality: 0.12, blur: false }))
await wait(300)
await shot('empty')
await pick(() => page.tap('text=Add clips'), ['test-media/clip.mp4', 'test-media/fractal.mp4', 'test-media/pic.png'])
await wait(1500)
let l = await L()
ok(
  'three clips end to end',
  l.length === 3 &&
    l.every((x: any) => x.m) &&
    l
      .map((x: any) => x.i)
      .sort((a: number, b: number) => a - b)
      .join() === '0,6,10',
  JSON.stringify(l.map((x: any) => [x.n, x.i, x.o])),
)
ok('length follows content', (await ea(e => e.comp().dur)) === 13)
await ea(e => e.set({ sel: [] }))
await wait(400)
await shot('clips')
const tl = await mid('.m-tl')
await swipe([300, tl[1] - 40], [120, tl[1] - 40])
await wait(700)
const t1 = await ea(e => e.get().time)
ok('swiping the timeline moves time', t1 > 1, t1.toFixed(2))
await pinch([195, tl[1]], 40, 90)
ok('pinch zooms the timeline', (await ea(e => e.get().pps)) > 90, await ea(e => Math.round(e.get().pps)))
await ea(e => e.set({ pps: 40 }))
await ea(e => e.seek(3))
await wait(300)
await page.tap('.m-clip.main')
ok('tap selects', (await ea(e => e.selected()[0]?.name)) === 'clip')
await tool('Split')
l = await L()
ok('split', l.length === 4 && l.some((x: any) => x.i === 3))
await page.tap('button[aria-label="Undo"]')
ok('undo', (await L()).length === 3)
// trim the end of the first clip: everything after closes up
await ea(e => {
  e.set({ sel: [e.comp().layers.find((l: any) => l.name === 'clip').id] })
  e.seek(5.5)
})
await wait(300)
const hr = await mid('.m-h.r')
await swipe(hr, [hr[0] - 80, hr[1]])
l = await L()
const c0 = l.find((x: any) => x.n === 'clip')!,
  c1 = l.find((x: any) => x.n === 'fractal')!
ok('trim ripples', c0.o < 5 && c1.i === c0.o, `${c0.o} / ${c1.i}`)
// hold and drag to reorder
await ea(e => {
  e.set({ sel: [], pps: 25 })
  e.seek(1)
})
await wait(300)
const f = await mid('.m-clip.main')
await swipe(f, [f[0] + 170, f[1]], 420, 16)
l = (await L()).filter((x: any) => x.m).sort((a: any, b: any) => a.i - b.i)
ok('hold and drag reorders', l[0].n !== 'clip' && l[0].i === 0, l.map((x: any) => x.n).join())
await wait(300)
// transition
await ea(e => e.set({ sel: [] }))
await page.locator('.m-cut').first().tap()
await page.tap('.m-tile:has-text("Spin")')
await wait(1700)
await shot('transition')
ok('transition set', await ea(e => e.comp().layers.filter((l: any) => l.effects.some((x: any) => x.tr)).length === 2))
await page.tap('.m-tile:has-text("Blur")')
ok(
  'transition replaced, not stacked',
  await ea(e =>
    e
      .comp()
      .layers.flatMap((l: any) => l.effects)
      .filter((x: any) => x.tr)
      .every((x: any) => x.trId === 't-blur'),
  ),
)
await wait(1600)
await done()
// sound and beats
await tool('Audio')
await wait(250)
await shot('audio-tools')
await tool('Songs')
await wait(150)
await shot('sound')
await pick(() => page.tap('text=Song from this device'), ['test-media/beat.wav'])
await wait(500)
ok(
  'song added below',
  (await L()).some((x: any) => x.t === 'audio'),
)
await tool('Beats')
await page.tap('.m-chips >> text=Beat sync')
await page.tap('text=Find beats')
await page.waitForFunction('window.ea.comp().markers.length > 10')
ok('beats found', true, await ea(e => e.comp().markers.length))
await done()
// speed curve on a video clip
await ea(e => {
  const l = e.comp().layers.find((l: any) => l.name === 'clip')
  e.set({ sel: [l.id], pps: 60 })
  e.seek(l.in + 1)
})
await wait(200)
await tool('Speed')
await page.tap('.m-chips >> text=Curve')
await page.tap('.m-vel:has-text("Hero")')
await wait(500)
await shot('speed')
ok('speed curve', await ea(e => e.selected()[0].p.speed.k.length === 6))
await page.tap('.m-chips >> text=Beat sync')
await page.tap('text=Sync speed')
ok('beat sync', await ea(e => e.selected()[0].p.speed.k.length > 6))
await done()
// effects as a block, with sliders
await ea(e => e.set({ sel: [] }))
ok('the way back is there', (await page.locator('.m-tools .bk').count()) === 1)
await back()
await tool('Effects')
await tool('Video effects')
await wait(400)
await shot('effects')
await page.tap('.m-chips >> text=Motion')
await page.tap('.m-tile:has-text("Shake")')
await wait(400)
await shot('fx')
ok(
  'effect block',
  (await L()).some((x: any) => x.t === 'adjust'),
)
await done()
await ea(e => e.set({ sel: [] }))
await back()
await tool('Filters')
await page.tap('.m-tile:has-text("Neon night")')
await wait(400)
await shot('filters')
await done()
// text, keyframes by touch on the picture
await ea(e => {
  e.set({ sel: [] })
  e.seek(1)
})
await tool('Text')
await tool('Add text')
await wait(300)
await page.fill('#textbox', 'JUNE')
await wait(300)
await shot('text')
await page.tap('.m-chips >> text=Style')
await page.tap('.m-look:has-text("Pop")')
await page.tap('.m-chips >> text=Animation')
await page.locator('.m-pill:text-is("Rise")').first().tap()
await wait(1400)
ok(
  'text styled',
  await ea(e => {
    const l = e.selected()[0]
    return l.text.text === 'JUNE' && l.text.animIn === 'Rise' && l.p.strokeW.v === 8
  }),
)
await page.tap('.m-chips >> text=Looks')
await wait(250)
ok('looks open on Trending', (await page.locator('.tp-cats button[aria-selected=true]').innerText()) === 'Trending')
await page.locator('.tp-cats button:text-is("All")').tap()
await page.locator('.tp-tile:has-text("Neon")').tap()
await wait(1200)
ok(
  'ready-made look applied',
  await ea(e => {
    const l = e.selected()[0]
    return l.text.font === 'Bebas Neue' && l.text.animIn === 'Elastic' && l.effects.some((x: any) => x.type === 'dglow')
  }),
)
await shot('text-looks')
await done()
await ea(e => e.seek(2))
await wait(500)
const st = await mid('.m-stage')
await swipe(st, [st[0] + 60, st[1] - 90])
ok(
  'drag moves the text',
  await ea(e => {
    const v = e.selected()[0].p.pos.v
    return v[0] > 560 && v[1] < 900
  }),
  await ea(e => e.selected()[0].p.pos.v.join()),
)
const p2 = [st[0] + 60, st[1] - 90]
await pinch(p2, 40, 80, 0.5)
ok(
  'pinch scales and turns',
  await ea(e => {
    const l = e.selected()[0]
    return l.p.scale.v[0] > 150 && l.p.rot.v > 15
  }),
  await ea(e => e.selected()[0].p.scale.v[0] + ' ' + e.selected()[0].p.rot.v),
)
await page.tap('button[aria-label="Add keyframe"]')
await ea(e => e.seek(3))
await wait(200)
await tool('Move')
await wait(200)
const pd = await mid('.m-tf .pad')
await swipe(pd, [pd[0] - 90, pd[1] + 40])
ok('pad adds a second keyframe', await ea(e => e.selected()[0].p.pos.k.length === 2))
await wait(300)
await shot('move')
await page.tap('.m-tf button[aria-label="Curve"]')
await page.tap('.m-ez >> text=Snap')
await wait(200)
await shot('curve')
ok('curve applied', await ea(e => e.selected()[0].p.pos.k[0].e.join() === '0.85,0,0.15,1'))
await done()
await wait(300)
await shot('editor')
// mask with fingers
await ea(e => {
  const l = e.comp().layers.find((l: any) => l.name === 'clip')
  e.set({ sel: [l.id] })
  e.seek(l.in + 0.5)
})
await tool('Mask')
await page.tap('.m-sheet >> text=Circle')
await wait(300)
const w0 = await ea(e => {
  const p = e.selected()[0].masks[0].pts
  return p[1].x - p[3].x
})
await pinch(st, 80, 50)
ok(
  'pinch resizes the mask',
  (await ea(e => {
    const p = e.selected()[0].masks[0].pts
    return p[1].x - p[3].x
  })) <
    w0 * 0.8,
)
await wait(300)
await shot('mask')
await done()
// animations: trying another one takes the last one off again
await ea(e => {
  const l = e.comp().layers.find((l: any) => l.name === 'clip')
  e.set({ sel: [l.id] })
})
await tool('Animation')
const moves = () => ea(e => e.selected()[0].effects.filter((x: any) => x.type === 'transform' && !x.tr).length),
  m0 = await moves()
await page.tap('.m-tile:has-text("Spin in")')
await wait(300)
await page.tap('.m-tile:has-text("Drop in")')
await wait(300)
await shot('anim')
ok('one animation at a time', (await moves()) === m0 + 1, [m0, await moves()])
await page.tap('.m-tile:has-text("None")')
ok('and it comes off', (await moves()) === m0)
await wait(1300)
await done()
// a cover, and how the video comes out
await ea(e => {
  e.set({ sel: [] })
  e.seek(1)
})
await wait(500)
const bk = page.locator('.m-tools .bk')
if (await bk.count()) await bk.tap()
await page.evaluate(() => {
  document.querySelector('.m-tl')!.scrollLeft = 0
})
await wait(400)
await page.tap('.m-side.cov')
await page.tap('text=Use this frame')
await wait(400)
ok('a cover for the project', await ea(e => /^data:image/.test(e.comp().cover?.pic ?? '')))
await shot('cover')
await done()
await page.tap('.m-top .res')
await wait(200)
await shot('out')
await page.tap('.m-steps >> text=720p')
await page.keyboard.press('Escape')
ok('the pill says 720p', (await page.innerText('.m-top .res')).trim() === '720p')
// rows nobody is working on fold up, and open when they're needed
const rowH = (k: string) => page.evaluate(k => document.querySelector('.m-row.' + k)?.clientHeight, k)
ok('other rows are slim', (await rowH('text')) === 12, await rowH('text'))
await tool('Text')
await wait(200)
ok('and open with their tools', (await rowH('text')) === 30, await rowH('text'))
await back()
// playback, switching layouts, reopening
await ea(e => {
  e.set({ sel: [] })
  e.seek(0)
})
await page.tap('.m-tr .play')
await wait(2500)
const tp = await ea(e => e.get().time),
  sl = await page.evaluate(() => document.querySelector('.m-tl')!.scrollLeft),
  gap = await page.evaluate(() => {
    const c = document.querySelector('.m-in')!,
      b = document.querySelector('.m-tl')!
    return Math.abs(c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft) + b.scrollLeft - innerWidth / 2)
  })
await shot('playing')
await page.tap('.m-tr .play')
ok('timeline keeps its place while playing', gap < 2, gap)
ok('plays, timeline follows', tp > 0.8 && Math.abs(sl - tp * 60) < 60, `${tp.toFixed(2)} ${sl}`)
const n = (await L()).length
await page.tap('button[aria-label="More"]')
await wait(150)
await shot('menu')
await page.tap('.menu >> text=Switch to Pro style')
await page.waitForSelector('.tl')
await wait(900)
await shot('pro')
ok('same project in pro', (await L()).length === n)
await page.evaluate(() => ([...document.querySelectorAll('nav button')].find(b => b.textContent === 'File') as HTMLElement).click())
await wait(200)
await page.evaluate(() =>
  ([...document.querySelectorAll('.menu button')].find(b => b.textContent!.includes('Mobile style')) as HTMLElement).click(),
)
await page.waitForSelector('.m-ed')
await wait(900)
await shot('back')
await page.tap('button[aria-label="Close project"]')
await page.waitForSelector('.m-proj', { timeout: 6000 })
await wait(200)
await shot('home')
await page.reload()
await page.waitForSelector('.m-proj')
ok('remembers the layout and the project after a restart', true)
await page.tap('.m-proj .t')
await page.waitForSelector('.m-ed')
await wait(1500)
ok('clips are still there', (await L()).length === n && !(await page.locator('.m-lost').count()))
await shot('reopened')
// export
await ea(e =>
  e.editComp('x', (c: any) => {
    c.layers = c.layers
      .filter((l: any) => l.main)
      .sort((a: any, b: any) => a.in - b.in)
      .slice(0, 1)
    c.layers[0].out = c.layers[0].in + 1
  }),
)
await page.tap('text=Export')
await page.tap('.m-steps >> text=480p')
await wait(150)
await shot('export')
await page.tap('text=Export video')
await page.waitForSelector('text=Your video is ready', { timeout: 120000 })
await shot('exported')
const [d] = await Promise.all([page.waitForEvent('download'), page.tap('.m-exp button:has-text("Download")')])
await d.saveAs('test-out/m.mp4')
ok('exported', statSync('test-out/m.mp4').size > 5000, statSync('test-out/m.mp4').size)
await page.tap('.m-exp >> text=Done')
await page.setViewportSize({ width: 844, height: 390 })
await wait(700)
await shot('landscape')
await page.setViewportSize({ width: 360, height: 640 })
await wait(500)
await shot('small')
ok('no sideways page scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
console.log(bad ? `${bad} FAILED` : 'all passed')
await close()
process.exit(bad ? 1 : 0)
