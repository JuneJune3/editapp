// Party effects, the countdown, your brand, and text looks you keep or get through a link.
import { open } from './browser'
import { checker } from './stack/lab'
const { ok, end } = checker(),
  phone = process.argv.includes('phone'),
  b = await open('?x', phone ? { width: 390, height: 844 } : undefined, phone),
  page = b.page,
  sh = (n: string) => page.screenshot({ path: `/tmp/shots/season-${phone ? 'm-' : ''}${n}.png` }),
  bad: string[] = []
page.on('pageerror', e => bad.push(e.message))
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
  },
  press = (t: string) => page.click(`.ai-tools footer button:has-text("${t}")`),
  gone = () => until(`!document.querySelector('.ai-tools')`)
const start = async (w = 1080, h = 1920, dur = 6) =>
  page.evaluate(
    async ({ w, h, dur }: any) => {
      const F: any = await import('/src/core/factory.ts' as any),
        L: any = await import('/src/ui/library.ts' as any)
      L.openNew(F.mkProject('Season', { w, h, dur, bg: [0.05, 0.06, 0.12] }))
    },
    { w, h, dur },
  )
/** Pixels of a frame at a small size, straight from the renderer. */
const px = (t: number, w = 180, h = 320) =>
  page.evaluate(
    async (q: any) => {
      const { Renderer }: any = await import('/src/engine/renderer.ts' as any),
        W = window as any,
        p = W.ea.get().project,
        id = W.ea.get().comp
      W.eye ??= (() => {
        const cv = new OffscreenCanvas(16, 16)
        return { cv, r: new Renderer(cv, 4096) }
      })()
      await W.eye.r.render(p, id, q.t + 1e-6, { scale: q.h / p.comps[id].h, samples: 1 })
      const g = new OffscreenCanvas(q.w, q.h).getContext('2d')!
      g.drawImage(W.eye.cv, 0, 0, q.w, q.h)
      return [...g.getImageData(0, 0, q.w, q.h).data]
    },
    { t, w, h },
  ) as Promise<number[]>
const lum = (d: number[]) => {
  const o: number[] = []
  for (let i = 0; i < d.length; i += 4) o.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11)
  return o
}
/** How many rows down the picture has to be moved to look like the later one. */
const drift = (a: number[], b: number[], w: number, h: number) => {
  let best = 0,
    top = -1
  for (let dy = -14; dy <= 14; dy++) {
    let s = 0
    for (let y = 20; y < h - 20; y++) for (let x = 0; x < w; x++) s += (a[(y - dy) * w + x] - 15) * (b[y * w + x] - 15)
    if (s > top) {
      top = s
      best = dy
    }
  }
  return best
}
try {
  await page.click(phone ? 'text=Mobile style' : 'text=Pro style')
  await page.waitForSelector(phone ? '.m-home' : '.home')
  await start()
  const fx = (type: string, p = {}) =>
      page.evaluate(
        async ({ type, p }: any) => {
          const F: any = await import('/src/core/factory.ts' as any)
          ;(window as any).ea.editComp('x', (c: any) => {
            const l = F.mkLayer('adjust', c)
            l.effects = [F.mkEffect(type, p)]
            c.layers = [l]
          })
        },
        { type, p },
      ),
    first = async (t: number) => lum(await px(t))
  for (const [type, way] of [
    ['snow', 1],
    ['confetti', 1],
    ['hearts', -1],
  ] as const) {
    await fx(type)
    const a = await first(2),
      z = await first(2 + 1 / 30),
      d = drift(a, z, 180, 320),
      on = a.filter(v => v > 40).length / a.length
    ok(`${type} ${way > 0 ? 'falls' : 'rises'}`, Math.sign(d) === way && on > 0.004 && on < 0.5, [d, on])
    await page.evaluate(`ea.set({ time: 2, sel: [] })`)
    await page.waitForTimeout(500)
    await sh(type)
  }
  await fx('fireworks')
  let most = 0,
    dark = 1
  for (let t = 0; t < 5; t += 0.4) {
    const n = (await first(t)).filter(v => v > 60).length / (180 * 320)
    if (n > most) {
      most = n
      await page.evaluate(`ea.set({ time: ${t}, sel: [] })`)
    }
    dark = Math.min(dark, n)
  }
  ok('fireworks burst and fade', most > 0.004 && most < 0.35 && dark < most, [most, dark])
  await page.waitForTimeout(500)
  await sh('fireworks')
  const speed = (await page.evaluate(async () => {
    const { Renderer }: any = await import('/src/engine/renderer.ts' as any),
      W = window as any,
      p = W.ea.get().project,
      id = W.ea.get().comp,
      g = W.eye
    void Renderer
    const t0 = performance.now()
    for (let i = 0; i < 10; i++) await g.r.render(p, id, i / 30, { scale: 0.33, samples: 1 })
    g.cv.getContext
    return (performance.now() - t0) / 10
  })) as number
  ok('and quick, even without a graphics card', speed < 400, Math.round(speed) + ' ms a frame')
  // ---- countdown
  await start(1080, 1920, 6)
  await page.evaluate(`ea.set({ time: 0 })`)
  await tool('countdown')
  await sh('countdown')
  await page.click('.ai-seg button:has-text("5")')
  await page.fill('#cd-e', 'HAPPY NEW YEAR 2027')
  await page.click('.ai-chips button:has-text("Fireworks")')
  await press('Add it')
  ok('a countdown goes on', await gone())
  let c = await comp()
  ok(
    'with a tick for each number and a boom',
    c.dur === 9 &&
      c.layers.filter((l: any) => l.type === 'audio').length === 6 &&
      c.layers.filter((l: any) => l.type === 'text').length === 6,
    [c.dur, c.layers.length],
  )
  await page.evaluate(`ea.set({ time: 2.5, sel: [] })`)
  await page.waitForTimeout(700)
  await sh('count-3')
  await page.evaluate(`ea.set({ time: 6.6, sel: [] })`)
  await page.waitForTimeout(900)
  await sh('count-end')
  await page.evaluate(`ea.editComp('x', c => { c.layers.find(l => l.name === 'Fireworks').visible = false })`)
  const e0 = lum(await px(6.6)),
    edge = e0.filter((v, i) => v > 120 && (i % 180 < 2 || i % 180 > 177)).length
  ok('the words fit in the frame', edge < 12, edge)
  // ---- brand
  await tool('brand')
  await page.click('.br-c .add')
  await page.click('.br-c .add')
  await page.click('.ai-looks button >> nth=2')
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Pick a picture")')])
  await ch.setFiles('/tmp/face/figure.png')
  ok('a logo is kept', await until(`!!document.querySelector('.br-l img')`))
  await page.click('.ai-seg button:has-text("Bottom left")')
  await sh('brand')
  await press('Put my logo')
  await gone()
  c = await comp()
  const lg = c.layers[0]
  ok('and goes on the edit, bottom left', lg.name === 'Logo' && lg.p.pos.v[0] < 200 && lg.p.pos.v[1] > 1600, lg.p.pos.v)
  const br = (await page.evaluate(`import('/src/ui/platform.ts').then(m => m.getData('brand', null))`)) as any
  ok('it’s all remembered', br.colors.length === 2 && br.look && br.corner === 'bl' && br.logo.w <= 512, br)
  // ---- looks: keep one, send it, get it
  await start()
  await page.evaluate(async () => {
    const F: any = await import('/src/core/factory.ts' as any),
      T: any = await import('/src/core/textPresets.ts' as any),
      ea = (window as any).ea
    let id = ''
    ea.editComp('x', (c: any) => {
      const l = F.mkLayer('text', c)
      T.stylize(
        l,
        T.TEXT_PRESETS.find((p: any) => p.id === 'party'),
      )
      l.text.text = 'MY WORDS'
      id = l.id
      c.layers = [l]
    })
    ea.set({ sel: [id] })
  })
  const link = (await page.evaluate(async () => {
    const L: any = await import('/src/ui/looks.ts' as any),
      K: any = await import('/src/core/lookLink.ts' as any),
      W = window as any
    L.keepLook(W.ea.get().sel[0], 'My party')
    const p = await (await import('/src/ui/platform.ts' as any)).getData('text-looks', [])
    return [p.length, K.packLook(p[0])]
  })) as any
  ok('a look can be kept', link[0] === 1)
  await page.evaluate(`location.hash = '#look=${link[1]}'`)
  ok('and opens from a link', await until(`!!document.querySelector('.tp-got')`))
  await page.waitForTimeout(500)
  await sh('look-got')
  await page.click('.c-sheet footer button:has-text("Keep it")')
  ok(
    'and is kept again',
    await until(
      `import('/src/ui/platform.ts').then(m => m.getData('text-looks', [])).then(l => l.length === 2 && l[0].name === 'My party')`,
    ),
  )
  await page.evaluate(`location.hash = '#look=AAAAAAAAAAAAAAAAAAAAAAAAAAAA'`)
  ok('a broken link says so', await until(`document.body.textContent.includes('can’t be read')`))
  if (!phone) {
    await page.click('text=Layer controls')
    await page.waitForSelector('details.looks')
    await page.evaluate(`document.querySelector('details.looks')?.setAttribute('open', '')`)
    await page.waitForSelector('.tp-cats')
    const cats = await page.locator('.tp-cats button').allTextContents()
    ok('in season, those looks come first', cats.slice(0, 3).join() === 'All,Yours,Seasonal' || !cats[2].includes('Seasonal'), cats)
    await page.click('.tp-cats button:has-text("Yours")')
    await page.click('.tp-b:has-text("Send or delete")')
    await page.waitForTimeout(300)
    await sh('looks-yours')
  }
  ok('no errors on screen', !bad.length, bad.slice(0, 3))
} catch (e) {
  ok('ran to the end', false, (e as Error).message.slice(0, 500))
  await sh('stop')
}
await b.close()
process.exit(end() ? 1 : 0)
