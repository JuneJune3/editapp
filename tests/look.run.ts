// Match colors, 3D photo, split screen, before and after, comment card, rough cut and every size, in a real browser with real pixels.
import { existsSync, readFileSync } from 'node:fs'
import { open } from './browser'
import { checker } from './stack/lab'
const { ok, end } = checker(),
  phone = process.argv.includes('phone'),
  b = await open(phone ? '?mobile' : '?pro', phone ? { width: 390, height: 844 } : undefined, phone),
  page = b.page,
  sh = (n: string) => page.screenshot({ path: `/tmp/shots/look-${phone ? 'm-' : ''}${n}.png` })
page.on('pageerror', e => bad.push(e.message))
const bad: string[] = []
const until = async (js: string, ms = 60000) => {
  try {
    await page.waitForFunction(js, undefined, { timeout: ms })
    return true
  } catch {
    return false
  }
}
const comp = () => page.evaluate(`JSON.parse(JSON.stringify(ea.get().project.comps[ea.get().comp]))`) as Promise<any>,
  tool = async (p: string) => {
    await page.keyboard.press('Escape')
    await page.evaluate(`import('/src/ai/Tools.tsx').then(m => m.openTools('${p}'))`)
    await page.waitForSelector('.ai-tools')
    await page.waitForTimeout(350)
  }
const file = (f: string) => ({ n: f.split('/').pop()!, b: readFileSync(f).toString('base64') })
const start = async (files: string[], w = 1080, h = 1920) => {
  await page.keyboard.press('Escape')
  await page.evaluate(
    async ({ files, w, h }: any) => {
      const F: any = await import('/src/core/factory.ts' as any),
        L: any = await import('/src/ui/library.ts' as any),
        ea = (window as any).ea
      L.openNew(F.mkProject('Look', { w, h, dur: 6 }))
      const ids = await ea.importMedia(
        files.map(
          (f: any) =>
            new File([Uint8Array.from(atob(f.b), c => c.charCodeAt(0))], f.n, {
              type: f.n.endsWith('png') ? 'image/png' : f.n.endsWith('wav') ? 'audio/wav' : 'video/mp4',
            }),
        ),
      )
      ea.placeAssets(ids, 0)
      ea.set({ sel: [], time: 0 })
    },
    { files: files.map(file), w, h },
  )
  await until('!ea.get().busy')
}
/** Average color of a part of the frame, drawn by the export's own renderer. */
const look = (t: number, x = 0, y = 0, w = 1, h = 1, c = '') =>
  page.evaluate(
    async (q: any) => {
      const { Renderer }: any = await import('/src/engine/renderer.ts' as any),
        W = window as any,
        p = W.ea.get().project,
        id = q.c || W.ea.get().comp,
        k = p.comps[id],
        s = Math.min(1, 480 / Math.max(k.w, k.h))
      W.eye ??= (() => {
        const cv = new OffscreenCanvas(16, 16)
        return { cv, r: new Renderer(cv, 4096) }
      })()
      await W.eye.r.render(p, id, q.t + 1e-6, { scale: s, samples: 1 })
      const g = new OffscreenCanvas(480, 480).getContext('2d')!
      g.drawImage(W.eye.cv, 0, 0, 480, 480)
      const d = g.getImageData(q.x * 480, q.y * 480, Math.max(1, q.w * 480), Math.max(1, q.h * 480)).data,
        o = [0, 0, 0]
      for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) o[j] += d[i + j]
      return o.map(v => v / (d.length / 4))
    },
    { t, x, y, w, h, c },
  ) as Promise<number[]>
const far = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i])),
  press = (t: string) => page.click(`.ai-tools footer button:has-text("${t}")`),
  gone = () => until(`!document.querySelector('.ai-tools')`),
  err = () => page.evaluate(`document.querySelector('.ai-err')?.textContent ?? ''`)
try {
  await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
  await page.waitForSelector(phone ? '.m-home' : '.home')
  // ---- match colors
  await start(['/tmp/cool.mp4', '/tmp/warm.mp4'])
  await tool('home')
  await sh('menu')
  let c = await comp()
  const cool = c.layers.find((l: any) => l.name === 'cool'),
    warm = c.layers.find((l: any) => l.name === 'warm')
  const only = (n: string) => page.evaluate(`ea.editComp('x', c => { for (const l of c.layers) l.visible = l.name === '${n}' })`)
  await only('warm')
  const W = await look(3)
  await only('cool')
  const C0 = await look(3)
  await page.evaluate(`ea.set({ sel: ['${cool.id}'] })`)
  await tool('match')
  await sh('match')
  await press('Match')
  ok('colors match', await gone(), await err())
  const C1 = await look(3)
  ok(
    'one clip takes on the colors of the other',
    far(C1, W) < far(C0, W) * 0.5,
    [W, C0, C1].map(x => x.map(Math.round)),
  )
  void warm
  await tool('match')
  await press('Take it off')
  ok('and goes back', far(await look(3), C0) < 2)
  // ---- 3D photo
  await start(['/tmp/face/figure.png'])
  await page.evaluate(`ea.set({ sel: [ea.get().project.comps[ea.get().comp].layers[0].id] })`)
  const P0 = await look(0.01, 0.3, 0.3, 0.4, 0.4)
  await tool('photo3d')
  await page.click('.ai-chips button:has-text("Swing around")')
  await sh('photo3d')
  await press('Make it move')
  ok('a photo becomes 3D', await gone(), await err())
  c = await comp()
  const l = c.layers[0]
  ok('in the same place on the timeline', c.layers.length === 1 && l.type === 'comp' && l.in === 0, [l.type, l.in, l.out])
  ok('and still looks like the photo', far(await look(2.5, 0.3, 0.3, 0.4, 0.4), P0) < 26, [P0, await look(2.5, 0.3, 0.3, 0.4, 0.4)])
  const inner = (await page.evaluate(`JSON.parse(JSON.stringify(ea.get().project.comps['${l.comp}']))`)) as any
  await page.evaluate(`ea.editComp('x', () => {})`)
  const behind = inner.layers.find((x: any) => x.name === 'Behind'),
    front = inner.layers.find((x: any) => x.name === 'Subject')
  ok('two pictures and a camera', !!behind && !!front && inner.layers.some((x: any) => x.type === 'camera'))
  const spread = (await page.evaluate(
    async (id: any) => {
      const M: any = await import('/src/engine/media.ts' as any),
        p = (window as any).ea.get().project,
        g = async (a: string) => {
          const b = await createImageBitmap(await M.assetBlob(p.assets[a])),
            c = new OffscreenCanvas(b.width, b.height).getContext('2d')!
          c.drawImage(b, 0, 0)
          return (x: number, y: number) => [...c.getImageData(Math.floor(x * b.width), Math.floor(y * b.height), 1, 1).data]
        }
      const f = await g(id.f),
        k = await g(id.b)
      return { shirtFront: f(0.5, 0.6), skyFront: f(0.08, 0.1), shirtBehind: k(0.5, 0.6), skyBehind: k(0.08, 0.1) }
    },
    { f: front.asset, b: behind.asset },
  )) as any
  ok(
    'the subject is lifted off and the hole is filled in',
    spread.shirtFront[3] > 240 && spread.skyFront[3] < 15 && far(spread.shirtBehind.slice(0, 3), [196, 44, 52]) > 90,
    spread,
  )
  for (const t of [0.1, 2.5, 4.9]) {
    await page.evaluate(`ea.set({ time: ${t}, sel: [] })`)
    await page.waitForTimeout(500)
    await sh('photo3d-' + t)
  }
  // ---- split screen
  for (const [how, spots] of [
    [
      'Top and bottom',
      [
        [0.1, 0.1],
        [0.1, 0.8],
      ],
    ],
    [
      'Side by side',
      [
        [0.1, 0.4],
        [0.7, 0.4],
      ],
    ],
    [
      'Reaction',
      [
        [0.1, 0.2],
        [0.1, 0.85],
      ],
    ],
    [
      'In the corner',
      [
        [0.1, 0.6],
        [0.73, 0.14],
      ],
    ],
  ] as const) {
    await start(['/tmp/cool.mp4', '/tmp/warm.mp4'])
    const id = (await comp()).layers.find((x: any) => x.name === 'cool').id
    await page.evaluate(`ea.set({ sel: ['${id}'] })`)
    await tool('duet')
    await page.click(`.splits button:has-text("${how}")`)
    if (how === 'Reaction') await sh('duet')
    await press('Put them together')
    await gone()
    const [a, z] = [await look(3, spots[0][0], spots[0][1], 0.1, 0.05), await look(3, spots[1][0], spots[1][1], 0.1, 0.05)]
    ok(
      `${how}: each clip is in its place`,
      a[2] > a[0] + 15 && z[0] > z[2] + 15,
      [a, z].map(x => x.map(Math.round)),
    )
    await page.evaluate(`ea.set({ time: 3, sel: [] })`)
    await page.waitForTimeout(500)
    if (how !== 'Side by side') await sh('duet-' + how.split(' ').pop())
  }
  // ---- before and after
  await start(['/tmp/cool.mp4'])
  await page.evaluate(`(() => { ea.editComp('x', c => { const e = ea.get(); c.layers[0].effects = [] }) })()`)
  await page.evaluate(async () => {
    const F: any = await import('/src/core/factory.ts' as any),
      ea = (window as any).ea
    ea.editComp('x', (c: any) => {
      c.layers[0].effects = [F.mkEffect('tint', { a: [0.2, 0, 0], b: [1, 0.3, 0.2] })]
      c.layers.unshift(F.mkLayer('text', c))
    })
  })
  const raw = async () => C0
  void raw
  await tool('before')
  await sh('before')
  await press('Make it')
  ok('before and after is made', await gone(), await err())
  c = await comp()
  const mid = c.dur * 0.4,
    L = await look(mid, 0.05, 0.4, 0.3, 0.2),
    R = await look(mid, 0.65, 0.4, 0.3, 0.2)
  ok(
    'raw on the left, the edit on the right',
    L[2] > L[0] + 10 && R[0] > R[2] + 40,
    [L, R].map(x => x.map(Math.round)),
  )
  const last = await look(c.dur - 0.05, 0.05, 0.4, 0.3, 0.2)
  ok('and it ends on the edit', last[0] > last[2] + 40, last.map(Math.round))
  await page.evaluate(`ea.set({ time: ${mid}, sel: [] })`)
  await page.waitForTimeout(600)
  await sh('before-mid')
  // ---- comment card
  await start(['/tmp/cool.mp4'])
  await tool('comment')
  await page.fill('#co-n', 'edits4life')
  await page.fill('#co-t', 'okay but can you do one where the whole thing zooms on every single beat? please 🙏')
  await sh('comment')
  await press('Add the card')
  ok('a comment card goes on', await gone(), await err())
  await page.evaluate(`ea.set({ time: 1.5, sel: [] })`)
  await page.waitForTimeout(700)
  await sh('comment-on')
  c = await comp()
  ok(
    'as one layer that pops in',
    c.layers[0].name === 'Comment' && c.layers[0].p.scale.k.length === 4 && Math.abs(c.layers[0].out - 4) < 0.01,
  )
  const white = await look(1.5, 0.3, 0.2, 0.3, 0.03)
  ok(
    'that can be read',
    white.every(v => v > 120),
    white.map(Math.round),
  )
  // ---- rough cut
  await start(['/tmp/cool.mp4', '/tmp/warm.mp4', '/tmp/song.wav'])
  await tool('rough')
  await sh('rough')
  await page.click('.ai-seg button:has-text("15 s")')
  await press('Cut it')
  ok('a rough cut is made', await gone(), await err())
  c = await comp()
  const parts = c.layers.filter((x: any) => x.type === 'video')
  ok(
    'from both clips, on the beat, 15 seconds long',
    c.name === 'Rough cut' &&
      Math.abs(c.dur - 15) < 0.01 &&
      new Set(parts.map((x: any) => x.asset)).size === 2 &&
      parts.slice(1).every((x: any) => Math.min(Math.abs(x.in % 0.5), 0.5 - (x.in % 0.5)) < 0.06),
    [c.dur, parts.length],
  )
  await sh('rough-made')
  // ---- every size
  await start(['/tmp/cool.mp4'])
  await page.evaluate(async () => {
    const F: any = await import('/src/core/factory.ts' as any),
      ea = (window as any).ea
    ea.editComp('x', (c: any) => {
      const l = F.mkLayer('text', c)
      l.text.text = 'A LONG LINE OF WORDS'
      l.p.size = F.pr(76)
      l.p.pos = F.pr([540, 1700, 0])
      c.layers.unshift(l)
    })
  })
  await tool('sizes')
  await sh('sizes')
  const p0 = (await page.evaluate('ea.get().project.order.length')) as number
  await press('Make all 3')
  await gone()
  ok('three more shapes are made', (await page.evaluate('ea.get().project.order.length')) === p0 + 3, await err())
  ok(
    'and turned into videos',
    await until(`import('/src/ai/myclips.ts').then(m => m.useClips.getState().clips.filter(c => c.bytes).length === 3)`, 200000),
  )
  const cl = (await page.evaluate(
    `import('/src/ai/myclips.ts').then(m => m.useClips.getState().clips.map(c => [c.title, c.w, c.h]))`,
  )) as any[]
  ok(
    'in the right sizes',
    cl
      .map(x => `${x[1]}x${x[2]}`)
      .sort()
      .join() === '1080x1080,1080x1350,1920x1080',
    cl,
  )
  await page.waitForTimeout(400)
  await sh('sizes-made')
  for (const id of ((await page.evaluate('ea.get().project.order')) as string[]).slice(1)) {
    const k = (await page.evaluate(`ea.get().project.comps['${id}']`)) as any,
      e = [await look(1, 0, 0, 0.04, 0.04, id), await look(1, 0.96, 0.96, 0.04, 0.04, id)]
    ok(
      `${k.w}×${k.h} is filled to the corners`,
      e.every(x => x[2] > 25),
      e.map(x => x.map(Math.round)),
    )
  }
  ok('no errors on screen', !bad.length, bad.slice(0, 3))
} catch (e) {
  ok('ran to the end', false, (e as Error).message.slice(0, 500))
  await sh('stop')
}
await b.close()
process.exit(end() ? 1 : 0)
void existsSync
