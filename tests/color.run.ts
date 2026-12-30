// Exports flat colours and checks that an independent decoder reads the same colours back.
import { writeFileSync } from 'fs'
import { execFileSync } from 'child_process'
import { open } from './browser'
const { page, close } = await open('tests/engine.html')
await page.waitForFunction('window.ready', undefined, { timeout: 60000 })
const cols = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 255],
  [0, 0, 0],
  [128, 128, 128],
  [230, 170, 130],
  [40, 60, 90],
]
const b64: string = await page.evaluate(async cols => {
  const w = window as any,
    P = (v: any) => ({ v }),
    L = cols.map((c, i) => ({
      id: 's' + i,
      type: 'solid',
      name: 's',
      start: 0,
      in: 0,
      out: 1,
      visible: true,
      blend: 'normal',
      fx: true,
      interp: 'none',
      effects: [],
      masks: [],
      size: [100, 100],
      p: {
        fill: P(c.map(x => x / 255)),
        anchor: P([0, 0, 0]),
        pos: P([(i % 4) * 100, Math.floor(i / 4) * 100, 0]),
        scale: P([100, 100, 100]),
        rot: P(0),
        opacity: P(100),
      },
    }))
  const p = {
    assets: {},
    order: ['c'],
    comps: { c: { id: 'c', w: 400, h: 200, fps: 30, dur: 0.5, bg: [0, 0, 0], layers: L, markers: [], work: [0, 0.5], shutter: 180 } },
  }
  const r = await w.exportMp4(p, { comp: 'c', height: 200, fps: 30, mbps: 6, range: [0, 0.5], samples: 1 }, () => {}).done,
    a = new Uint8Array(await r.blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192))
  return btoa(s)
}, cols)
writeFileSync('test-out/color.mp4', Buffer.from(b64, 'base64'))
const raw = execFileSync('ffmpeg', [
  '-v',
  'error',
  '-i',
  'test-out/color.mp4',
  '-frames:v',
  '1',
  '-vf',
  'scale=in_color_matrix=bt709:in_range=tv,format=rgb24',
  '-f',
  'rawvideo',
  '-',
])
let worst = 0
cols.forEach((c, i) => {
  const o = ((Math.floor(i / 4) * 100 + 50) * 400 + (i % 4) * 100 + 50) * 3,
    g = [...raw.subarray(o, o + 3)]
  worst = Math.max(worst, ...g.map((x, k) => Math.abs(x - c[k])))
  console.log(c.join(), '->', g.join())
})
console.log(worst <= 4 ? 'ok   colours match' : 'FAIL colours are off', worst)
await close()
process.exit(worst <= 4 ? 0 : 1)
