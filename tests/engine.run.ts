import { writeFileSync, mkdirSync } from 'fs'
import { open } from './browser'
mkdirSync('test-out', { recursive: true })
const { page, close } = await open('tests/engine.html')
await page.waitForFunction('window.ready', undefined, { timeout: 60000 })
const r: any = await page.evaluate(async () => {
  const w = window as any,
    get = async (n: string) => (await fetch('/test-media/' + n)).blob()
  const clip = await w.media.probe('clip', 'clip.mp4', { blob: await get('clip.mp4') }),
    pic = await w.media.probe('pic', 'pic.png', { blob: await get('pic.png') }),
    beat = await w.media.probe('beat', 'beat.wav', { blob: await get('beat.wav') }),
    fr = await w.media.probe('fr', 'fractal.mp4', { blob: await get('fractal.mp4') })
  const P = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { v }]))
  const L = (o: any) => ({
    id: o.type + Math.random(),
    name: 'x',
    start: 0,
    in: 0,
    out: 6,
    visible: true,
    solo: false,
    locked: false,
    audio: true,
    color: 0,
    blend: 'normal',
    threeD: false,
    motionBlur: false,
    fx: true,
    interp: 'none',
    remapOn: false,
    effects: [],
    masks: [],
    ...o,
    p: {
      pos: { v: [360, 360, 0] },
      anchor: { v: [640, 360, 0] },
      scale: { v: [100, 100, 100] },
      rot: { v: 0 },
      rotX: { v: 0 },
      rotY: { v: 0 },
      opacity: { v: 100 },
      volume: { v: 100 },
      speed: { v: 100 },
      ...P(o.p ?? {}),
    },
  })
  const comp = (layers: any[]) => ({
    format: 1,
    id: 'p',
    name: 'p',
    order: ['c'],
    assets: { clip, pic, beat, fr },
    comps: { c: { id: 'c', name: 'c', w: 720, h: 720, fps: 30, dur: 6, bg: [0, 0, 0], layers, markers: [], work: [0, 6], shutter: 180 } },
  })
  const cv = new OffscreenCanvas(16, 16),
    R = new w.Renderer(cv, 1280)
  const shots: Record<string, string> = {},
    sheet = async (name: string, items: [string, any, number][], cols: number, size = 200) => {
      const s = new OffscreenCanvas(cols * size, Math.ceil(items.length / cols) * (size + 14)),
        x = s.getContext('2d')!
      x.fillStyle = '#222'
      x.fillRect(0, 0, s.width, s.height)
      x.font = '11px sans-serif'
      for (let i = 0; i < items.length; i++) {
        const [n, p, t] = items[i]
        try {
          await R.render(p, 'c', t, { scale: size / 720, samples: 8 })
          x.drawImage(cv, (i % cols) * size, Math.floor(i / cols) * (size + 14) + 14, size, size)
        } catch (e: any) {
          console.error(n, e.message)
        }
        x.fillStyle = '#ff0'
        x.fillText(n, (i % cols) * size + 2, Math.floor(i / cols) * (size + 14) + 11)
      }
      const b = await s.convertToBlob({ type: 'image/png' }),
        a = new Uint8Array(await b.arrayBuffer())
      let q = ''
      for (let i = 0; i < a.length; i += 8192) q += String.fromCharCode(...a.subarray(i, i + 8192))
      shots[name] = btoa(q)
    }
  const fx = (type: string, o: any = {}) => ({ id: type, type, on: true, p: P(o) })
  await sheet(
    'effects',
    [
      ['none', comp([L({ type: 'video', asset: 'fr' })]), 2.5],
      ...w.EFFECTS.map((e: any) => [
        e.name,
        comp([L({ type: 'video', asset: 'fr', effects: [fx(e.type, e.params.some((q: any) => q.id === 'p') ? { p: 45 } : {})] })]),
        2.5,
      ]),
    ],
    10,
  )
  const text = {
    text: 'EDIT\nAPP',
    font: 'DejaVu Sans',
    weight: 700,
    italic: true,
    caps: false,
    align: 'center',
    animIn: 'Pop',
    animInDur: 1,
    animOut: 'None',
    animOutDur: 1,
    animBy: 'char',
  }
  const tl = (o: any = {}) =>
    L({
      type: 'text',
      text,
      p: { anchor: [360, 360, 0], size: 200, fill: [1, 1, 1], stroke: [1, 0, 0.4], strokeW: 6, track: 0, lead: 100 },
      ...o,
    })
  const sh = (kind: string, o: any = {}) =>
    L({
      type: 'shape',
      shape: { kind },
      p: { anchor: [360, 360, 0], w: 400, h: 400, fill: [0.2, 0.8, 1], stroke: [1, 1, 1], strokeW: 10, ...o },
    })
  const cam = L({ type: 'camera', p: { pos: [900, 200, -900], poi: [360, 360, 0], zoom: 1000, roll: 0, aperture: 0, focus: 1000 } })
  const plane = (o: any, c: number[]) => L({ type: 'solid', size: [300, 300], threeD: true, p: { anchor: [150, 150, 0], fill: c, ...o } })
  const mask = {
    id: 'm',
    name: 'm',
    mode: 'add',
    inverted: false,
    closed: true,
    pts: [
      [300, 100],
      [900, 100],
      [900, 600],
      [300, 600],
    ].map(([x, y]) => ({ x, y, ix: 0, iy: 0, ox: 0, oy: 0 })),
    p: P({ feather: 80, opacity: 100, expand: 0, offset: [0, 0], scale: 100 }),
  }
  const modes = [
    'add',
    'screen',
    'multiply',
    'overlay',
    'softLight',
    'hardLight',
    'lighten',
    'darken',
    'colorDodge',
    'colorBurn',
    'difference',
    'exclusion',
    'subtract',
    'hue',
    'saturation',
    'color',
    'luminosity',
  ]
  const mb = L({ type: 'solid', size: [100, 600], motionBlur: true, p: { anchor: [50, 300, 0], fill: [1, 0.5, 0] } })
  mb.p.pos = { v: 0, k: [w.anim.mkKey(0, [0, 360, 0]), w.anim.mkKey(0.5, [720, 360, 0])] }
  const matted = tl({ id: 'mt', visible: false }),
    bycl = L({ type: 'video', asset: 'clip', matte: { layer: 'mt', mode: 'alpha' } })
  await sheet(
    'features',
    [
      ['text pop .3', comp([tl()]), 0.3],
      ['text', comp([tl()]), 2],
      ['text glow', comp([tl({ effects: [fx('dglow')] })]), 2],
      ['image', comp([L({ type: 'image', asset: 'pic', p: { anchor: [200, 150, 0] } })]), 1],
      [
        '3d cube',
        comp([
          cam,
          plane({ pos: [360, 360, -150] }, [1, 0.2, 0.2]),
          plane({ pos: [510, 360, 0], rotY: 90 }, [0.2, 1, 0.2]),
          plane({ pos: [360, 210, 0], rotX: 90 }, [0.2, 0.2, 1]),
        ]),
        1,
      ],
      ['mask', comp([L({ type: 'video', asset: 'fr', masks: [mask] })]), 1],
      ['matte', comp([matted, bycl]), 1],
      ['motion blur', comp([mb]), 0.25],
      ['shake mb', comp([L({ type: 'video', asset: 'clip', motionBlur: true, effects: [fx('shake', { amp: 90, freq: 14 })] })]), 1.13],
      ['adjust', comp([L({ type: 'adjust', effects: [fx('rgb', { amt: 40 }), fx('look')] }), L({ type: 'video', asset: 'clip' })]), 1],
      ['tile spin', comp([L({ type: 'video', asset: 'clip', p: { rot: 30, scale: [50, 50, 100] }, effects: [fx('tile')] })]), 1],
      ['trim', comp([sh('Star', { trimA: 10, trimB: 60, fillOp: 20 })]), 1],
      ...['Heart', 'Ring', 'Bolt', 'Speech', 'Arrow'].map(k => [k, comp([sh(k)]), 1] as any),
      ...modes.map(m => [m, comp([L({ type: 'video', asset: 'fr', blend: m }), L({ type: 'video', asset: 'clip' })]), 2.5] as any),
    ],
    8,
    200,
  )
  // decode timing: frame number accuracy with forward, reverse and random access
  const bt = w.audio.detectBeats(await w.audio.monoOf(beat, 0, 16))
  // slow motion quality on a known moving pattern
  const g = new w.GL(new OffscreenCanvas(8, 8)),
    pat = (ox: number, oy: number) => {
      const c = new OffscreenCanvas(480, 270),
        x = c.getContext('2d')!
      x.fillStyle = '#456'
      x.fillRect(0, 0, 480, 270)
      let s = 7
      const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
      for (let i = 0; i < 260; i++) {
        x.fillStyle = `hsl(${rnd() * 360} 60% ${20 + rnd() * 60}%)`
        x.beginPath()
        x.arc(rnd() * 640 - 80 + ox, rnd() * 430 - 80 + oy, 6 + rnd() * 26, 0, 7)
        x.fill()
      }
      return c
    }
  const up = (c: OffscreenCanvas) => g.upload(c, 480, 270),
    A = up(pat(0, 0)),
    B = up(pat(16, 6)),
    T = pat(8, 3).getContext('2d')!.getImageData(0, 0, 480, 270).data
  const psnr = (rt: any) => {
    const d = g.read(rt)
    let e = 0,
      n = 0
    for (let y = 24; y < 246; y++)
      for (let x = 24; x < 456; x++)
        for (let k = 0; k < 3; k++) {
          const q = d[(y * 480 + x) * 4 + k] - T[(y * 480 + x) * 4 + k]
          e += q * q
          n++
        }
    return 10 * Math.log10(65025 / (e / n))
  }
  const flow = psnr(w.interpolate(g, A, B, 0.5, true)),
    blend = psnr(w.interpolate(g, A, B, 0.5, false))
  // export
  const p = comp([tl({ out: 1 }), L({ type: 'video', asset: 'clip', out: 1 })])
  p.comps.c.dur = 1
  const t0 = performance.now()
  let codecErr = ''
  let size = 0,
    b64 = ''
  try {
    const b = (await w.exportMp4(p, { comp: 'c', height: 360, fps: 30, mbps: 4, range: [0, 1], samples: 4 }, () => {}).done).blob
    size = b.size
    const a = new Uint8Array(await b.arrayBuffer())
    for (let i = 0; i < a.length; i += 8192) b64 += String.fromCharCode(...a.subarray(i, i + 8192))
    b64 = btoa(b64)
  } catch (e: any) {
    codecErr = e.message
  }
  return {
    shots,
    clip,
    fr: fr.fps,
    pic,
    beat,
    bpm: bt.bpm,
    firstBeats: bt.beats.slice(0, 4),
    nb: bt.beats.length,
    hits: bt.hits.length,
    flow,
    blend,
    size,
    codecErr,
    ms: performance.now() - t0,
    b64,
    gl: g.gl.getParameter(g.gl.VERSION),
  }
})
for (const k in r.shots) writeFileSync(`test-out/${k}.png`, Buffer.from(r.shots[k], 'base64'))
if (r.b64) writeFileSync('test-out/out.mp4', Buffer.from(r.b64, 'base64'))
delete r.shots
delete r.b64
console.log(JSON.stringify(r, null, 1))
await close()
