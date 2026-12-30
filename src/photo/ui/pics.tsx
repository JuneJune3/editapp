import type { Brush, Styles } from '../types'
import { Stroke } from '../brush'
import { Surface } from '../surface'
import { tipOf } from '../paintops'
import { patternPixels } from '../patterns'
import { gpu, picture } from '../engine'
import { mkDoc, mkLayer } from '../doc'
import { scaleFx } from '../ops'
import { STYLES } from '../presets/styles'
import { mine, saveOwn } from '../io/keep'
import { polyPath, rasterPath, rectPath } from '../path'
import { act, open } from '../store'
import { filterJob, keep, run } from '../proc'
import { defaults, type FilterDef } from '../filters/kit'
import { useState } from 'react'
import { LazyPic, Sel, useSteady } from './kit'

/** Small pictures for the lists: strokes, patterns, styles. */
const url = async (px: Uint8ClampedArray, w: number, h: number) => {
  const c = new OffscreenCanvas(w, h)
  c.getContext('2d')!.putImageData(new ImageData(px as any, w, h), 0, 0)
  const b = await c.convertToBlob({ type: 'image/webp', quality: 0.8 })
  return URL.createObjectURL(b)
}
export async function strokePic(b: Brush, w = 150, h = 40, c: [number, number, number] = [0.9, 0.91, 0.93]) {
  const k = Math.min(1, (h * 0.5) / b.size),
    s = new Stroke({
      w,
      h,
      base: new Surface(4),
      x: 0,
      y: 0,
      brush: {
        ...b,
        size: Math.max(2, b.size * k),
        smoothing: 0,
        blend: 'normal',
        op: 100,
        dual: { ...b.dual, size: b.dual.size * k },
        tex: { ...b.tex, scale: Math.max(20, b.tex.scale * Math.max(0.3, k)) },
      },
      fg: c,
      bg: c.map(v => v * 0.55) as any,
      mode: { k: 'paint' },
      tip: tipOf,
      pat: id => patternPixels(id),
      seed: 7,
      pencil: false,
    })
  const n = 26
  for (let i = 0; i <= n; i++) {
    const t = i / n
    s.move(12 + (w - 24) * t, h / 2 - Math.sin(t * Math.PI * 2) * h * 0.2, Math.max(0.05, Math.sin(Math.PI * t)))
  }
  s.end()
  return url(s.out.read(0, 0, w, h), w, h)
}
export async function tipPic(b: Brush, n = 44) {
  const s = new Stroke({
    w: n,
    h: n,
    base: new Surface(4),
    x: 0,
    y: 0,
    brush: {
      ...b,
      size: Math.min(n - 4, Math.max(4, b.size)),
      op: 100,
      flow: 100,
      blend: 'normal',
      shape: { ...b.shape, on: false },
      scatter: { ...b.scatter, on: false },
      xfer: { ...b.xfer, on: false },
      color: { ...b.color, on: false },
      tex: { ...b.tex, on: false },
      dual: { ...b.dual, on: false },
      noise: false,
      wet: false,
    },
    fg: [0.9, 0.91, 0.93],
    bg: [0, 0, 0],
    mode: { k: 'paint' },
    tip: tipOf,
    pat: () => null,
    seed: 1,
  })
  s.move(n / 2, n / 2, 1)
  s.end()
  return url(s.out.read(0, 0, n, n), n, n)
}
export async function patPic(id: string, n = 56) {
  const p = patternPixels(id)
  if (!p) return ''
  const o = new Uint8ClampedArray(n * n * 4),
    k = Math.max(1, Math.min(p.w, p.h) / 110)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = ((Math.floor(y * k) % p.h) * p.w + (Math.floor(x * k) % p.w)) * 4,
        j = (y * n + x) * 4
      for (let c = 0; c < 4; c++) o[j + c] = p.px[i + c]
    }
  return url(o, n, n)
}
let small: { k: string; s: Surface } | null = null
const PN = 132,
  thumbFor = () => {
    const o = open()!,
      k = o.id + o.at
    if (small?.k !== k) {
      const im = picture(o.hist[o.at]?.doc ?? o.doc, 300),
        c = new OffscreenCanvas(PN, PN),
        x = c.getContext('2d', { willReadFrequently: true })!,
        z = PN / Math.min(im.width, im.height)
      x.imageSmoothingQuality = 'high'
      x.drawImage(im, (PN - im.width * z) / 2, (PN - im.height * z) / 2, im.width * z, im.height * z)
      small = { k, s: Surface.from(new Uint8Array(x.getImageData(0, 0, PN, PN).data.buffer), PN, PN) }
    }
    return small!.s
  }
/** What a filter does to the open picture, small. Distances shrink with the picture so the look is the same. */
async function filterPic(f: FilterDef) {
  const p = defaults(f.params),
    l = mkLayer({ name: '', id: 'fp', pix: thumbFor() }),
    d = mkDoc('', PN, PN, [l])
  for (const q of f.params) if (q.t === 'num' && q.unit === 'px') p[q.k] = Math.max(q.min, q.d * 0.32)
  const r = run(d, l, filterJob(f, p))
  return r ? url(new Uint8ClampedArray(keep(l, r).pix!.read(0, 0, PN, PN)), PN, PN) : ''
}
/** Filters as small pictures of your own photo. */
export const FilterGrid = ({ list, on, cur }: { list: FilterDef[]; on: (f: FilterDef) => void; cur?: string }) => {
  const k = useSteady()?.id
  return (
    <div className="pfgrid">
      {list.map(f => (
        <button key={f.id} aria-pressed={f.id === cur} onClick={() => on(f)}>
          <LazyPic k={`ff-${k}-${f.id}`} make={() => filterPic(f)} />
          <span>{f.name.replace('/', '/\u200b')}</span>
        </button>
      ))}
    </div>
  )
}
let base: Surface | null = null
/** A style on a rounded star-like badge, drawn by the real thing. */
async function stylePic(fx: Styles, n = 72) {
  if (!base) {
    const r = rasterPath([rectPath(14, 14, 44, 44, [12, 12, 12, 12]), { ...polyPath(23, 23, 26, 26, 5, 52, 2), op: 'sub' }], n, n),
      px = new Uint8Array(n * n * 4)
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const X = x + r.x,
          Y = y + r.y
        if (X < 0 || Y < 0 || X >= n || Y >= n) continue
        const j = (Y * n + X) * 4
        px[j] = px[j + 1] = px[j + 2] = 178
        px[j + 3] = r.a[y * r.w + x]
      }
    base = Surface.from(px, n, n)
  }
  const d = mkDoc('', n, n, [
    mkLayer({ name: '', id: 'sp', pix: base, fx: scaleFx(fx, 0.3) }),
    mkLayer({ name: '', kind: 'fill', id: 'sb', paint: { k: 'color', c: [0.27, 0.28, 0.31] } }),
  ])
  return url(gpu().flat(d), n, n)
}
export function StyleGrid({ on }: { on: (fx: Styles) => void }) {
  const gs = [...(mine.styles.length ? ['Mine'] : []), ...new Set(STYLES.map(s => s.group))],
    [g, setG] = useState(gs[0]),
    list = g === 'Mine' ? mine.styles : STYLES.filter(s => s.group === g),
    l = act()
  return (
    <>
      <Sel name="Group" v={g} on={setG} opts={gs.map(x => [x, x])} />
      <div className="psty">
        {list.map((s: any) => (
          <button key={s.id} title={s.name} aria-label={s.name} onClick={() => on(s.fx)}>
            <LazyPic k={'st-' + s.id} make={() => stylePic(s.fx)} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      {l?.fx && (
        <button
          className="b2"
          onClick={() => {
            mine.styles.unshift({ id: 'm' + Date.now().toString(36), name: l.name, group: 'Mine', fx: l.fx })
            void saveOwn()
            setG('Mine')
          }}
        >
          Save this layer’s style
        </button>
      )}
    </>
  )
}
