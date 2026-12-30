// Every way of moving through a clip must land on the right source frame.
import { open } from './browser'
const { page, close } = await open('tests/engine.html')
await page.waitForFunction('window.ready', undefined, { timeout: 60000 })
const r: any = await page.evaluate(async () => {
  const w = window as any,
    a = await w.media.probe('n', 'count.mp4', { blob: await (await fetch('/test-media/count.mp4')).blob() }),
    cv = new OffscreenCanvas(8, 8),
    R = new w.Renderer(cv, 640),
    P = (v: any, k?: any) => ({ v, ...(k ? { k } : {}) })
  const mk = (over: any) => ({
    assets: { n: a },
    order: ['c'],
    comps: {
      c: {
        id: 'c',
        w: 320,
        h: 240,
        fps: 30,
        dur: 3,
        bg: [0, 0, 0],
        markers: [],
        work: [0, 3],
        shutter: 180,
        layers: [
          {
            id: 'l',
            type: 'video',
            asset: 'n',
            name: 'l',
            start: 0,
            in: 0,
            out: 3,
            visible: true,
            blend: 'normal',
            fx: true,
            interp: 'none',
            effects: [],
            masks: [],
            ...over,
            p: {
              anchor: P([160, 120, 0]),
              pos: P([160, 120, 0]),
              scale: P([100, 100, 100]),
              rot: P(0),
              opacity: P(100),
              speed: P(100),
              ...over.p,
            },
          },
        ],
      },
    },
  })
  const read = async (p: any, f: number) => {
    await R.render(p, 'c', f / 30 + 1e-6, { scale: 0.25, samples: 1 })
    const c = new OffscreenCanvas(1, 1),
      x = c.getContext('2d')!
    x.drawImage(cv, 30, 20, 1, 1, 0, 0, 1, 1)
    return Math.round(((x.getImageData(0, 0, 1, 1).data[0] / 255) * 219) / 2)
  }
  const go = async (n: string, p: any, fs: number[], want: (f: number) => number) => {
    let worst = 0
    const bad: any[] = []
    for (const f of fs) {
      const g = await read(p, f),
        e = Math.abs(g - want(f))
      if (e > 1) bad.push([f, want(f), g])
      worst = Math.max(worst, e)
    }
    return { n, worst, bad: bad.slice(0, 5) }
  }
  const seq = (a: number, b: number, s = 1) => Array.from({ length: Math.floor((b - a) / s) }, (_, i) => a + i * s),
    N = mk({}),
    k = w.anim.mkKey
  return {
    dur: a.dur,
    res: [
      await go('forward', N, seq(0, 90), f => f),
      await go('scrub back', N, seq(0, 88).reverse(), f => f),
      await go('random', N, [80, 3, 44, 46, 1, 89, 60, 59, 61, 12], f => f),
      await go('4x', mk({ p: { speed: P(400) } }), seq(0, 22), f => f * 4),
      await go('reverse', mk({ p: { speed: P(-100) } }), seq(1, 89), f => 90 - f),
      await go('time remap', mk({ remapOn: true, p: { remap: P(0, [k(0, 0), k(1, 2), k(2, 1), k(3, 1)]) } }), seq(0, 88), f =>
        f <= 30 ? f * 2 : f <= 60 ? 60 - (f - 30) : 30,
      ),
      await go('past the end holds', mk({ p: { speed: P(200) } }), seq(50, 80), () => 89),
    ],
  }
})
let bad = 0
for (const x of r.res) {
  if (x.worst > 1) bad++
  console.log(x.worst > 1 ? 'FAIL' : 'ok  ', x.n, 'worst error', x.worst, x.bad.length ? JSON.stringify(x.bad) : '')
}
await close()
process.exit(bad ? 1 : 0)
