import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Shuffle } from 'lucide-react'
import { calc, cx, drag, popup } from '../../ui/bits'
import type { Curve, Doc, Gradient, Param, RGB } from '../types'
import { open, pset, seal, usePhoto } from '../store'
import type { Surface } from '../surface'
import { T } from '../surface'
import { cssOf, gradAt, hexOf } from '../paint'
import { BLENDS, BLEND_NAMES, type Blend } from '../types'

/** True in the phone layout: bigger controls, sheets instead of floating windows. */
export const Phone = createContext(false)
export const usePhone = () => useContext(Phone)
/** The document as of the last finished step, so panels don't redraw with every brush move. */
export const useSteady = (): Doc | null =>
  usePhoto(s => {
    const o = open(s)
    return o ? (o.hist[o.at]?.doc ?? o.doc) : null
  })
const say = (v: number, st: number) => {
  const d = st >= 1 ? 0 : st >= 0.1 ? 1 : st >= 0.01 ? 2 : 4
  const t = v.toFixed(d)
  return d > 1 ? String(+t) : t
}
/** A number box: type, arrow keys, or drag its label sideways. */
export function NumBox({
  v,
  on,
  min = -1e6,
  max = 1e6,
  step = 1,
  unit = '',
  label,
  w,
}: {
  v: number
  on: (v: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  label?: string
  w?: number
}) {
  const [t, setT] = useState<string | null>(null),
    c = (x: number) => Math.max(min, Math.min(max, Math.round(x / step) * step)),
    put = (x: number) => Number.isFinite(x) && on(+c(x).toFixed(5)),
    shown = t ?? say(v, step) + (unit && t === null ? (unit === '°' ? '°' : ' ' + unit) : '')
  return (
    <input
      className="phn"
      aria-label={label}
      inputMode="decimal"
      style={{ width: w }}
      value={shown}
      onFocus={e => {
        setT(say(v, step))
        const el = e.currentTarget
        requestAnimationFrame(() => el.select())
      }}
      onChange={e => {
        setT(e.target.value)
        const x = calc(e.target.value)
        if (Number.isFinite(x) && x >= min && x <= max) on(+x.toFixed(5))
      }}
      onBlur={() => {
        if (t !== null) {
          const x = calc(t)
          if (Number.isFinite(x)) put(x)
        }
        setT(null)
        seal()
      }}
      onKeyDown={e => {
        e.stopPropagation()
        const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
        if (d) {
          e.preventDefault()
          const n = c(v + d * step * (e.shiftKey ? 10 : 1))
          on(+n.toFixed(5))
          setT(say(n, step))
        } else if (e.key === 'Enter') {
          e.currentTarget.blur()
          if (t === null) (e.currentTarget.closest('.pd') as any)?.querySelector('.pri')?.click()
        } else if (e.key === 'Escape') {
          setT(null)
          e.currentTarget.blur()
        }
      }}
    />
  )
}
const curveTo = (v: number, a: number, b: number) => {
    const p = Math.max(a, 0.0001)
    return a >= 0 ? a + (b - a) * v ** 2.6 : Math.sign(v - 0.5) * Math.abs(v * 2 - 1) ** 2 * (v < 0.5 ? -a : b) + 0 * p
  },
  curveFrom = (v: number, a: number, b: number) =>
    a >= 0 ? Math.max(0, (v - a) / (b - a)) ** (1 / 2.6) : 0.5 + (Math.sign(v) * Math.sqrt(Math.abs(v) / (v < 0 ? -a : b))) / 2
export function Sli({
  v,
  on,
  min,
  max,
  step = 1,
  curve,
  label,
  paint,
}: {
  v: number
  on: (v: number) => void
  min: number
  max: number
  step?: number
  curve?: boolean
  label?: string
  paint?: string
}) {
  const pos = curve ? curveFrom(Math.max(min, Math.min(max, v)), min, max) * 1000 : v,
    A = curve ? 0 : min,
    B = curve ? 1000 : max,
    z = min < 0 ? (curve ? 500 : 0) : A,
    at = (x: number) => `${Math.max(0, Math.min(1, (x - A) / (B - A))) * 100}%`
  return (
    <input
      type="range"
      className={cx('psl', paint && 'paint')}
      aria-label={label}
      min={A}
      max={B}
      step={curve ? 1 : step}
      value={pos}
      style={{ '--f': at(pos), '--z': at(z), '--p': paint } as CSSProperties}
      onChange={e => {
        const x = +e.target.value,
          n = curve ? curveTo(x / 1000, min, max) : x
        on(+(Math.round(n / step) * step).toFixed(5))
      }}
      onPointerUp={seal}
      onDoubleClick={() => on(min < 0 ? 0 : v)}
      onKeyUp={seal}
    />
  )
}
/** Label, slider and number together. */
export const Row = ({
  name,
  v,
  on,
  min,
  max,
  step = 1,
  unit,
  curve,
  paint,
  dim,
}: {
  name: string
  v: number
  on: (v: number) => void
  min: number
  max: number
  step?: number
  unit?: string
  curve?: boolean
  paint?: string
  dim?: boolean
}) => (
  <div className={cx('prow', dim && 'dim')}>
    <span className="plb">{name}</span>
    <Sli v={v} on={on} min={min} max={max} step={step} curve={curve} label={name} paint={paint} />
    <NumBox v={v} on={on} min={min} max={max} step={step} unit={unit} label={name} />
  </div>
)
export const Check = ({ name, v, on, dim }: { name: ReactNode; v: boolean; on: (v: boolean) => void; dim?: boolean }) => (
  <label className={cx('pck', dim && 'dim')}>
    <input type="checkbox" checked={!!v} onChange={e => on(e.target.checked)} />
    <span>{name}</span>
  </label>
)
export function Sel<V extends string | number>({
  v,
  on,
  opts,
  name,
  w,
  title,
}: {
  v: V
  on: (v: V) => void
  opts: [V, string][]
  name?: string
  w?: number
  title?: string
}) {
  const s = (
    <select
      className="pick"
      title={title ?? name}
      aria-label={title ?? name}
      style={{ width: w }}
      value={v}
      onChange={e => {
        on((typeof v === 'number' ? +e.target.value : e.target.value) as V)
        e.currentTarget.blur()
      }}
    >
      {opts.map(([k, n], i) =>
        k === '-' ? (
          <hr key={i} />
        ) : (
          <option key={String(k)} value={k}>
            {n}
          </option>
        ),
      )}
    </select>
  )
  return name ? (
    <label className="prow sel">
      <span className="plb">{name}</span>
      {s}
    </label>
  ) : (
    s
  )
}
const blendOpts = (group = false, more: [string, string][] = []): [Blend, string][] => [
  ...(group ? ([['pass', BLEND_NAMES.pass]] as [Blend, string][]) : []),
  ...(more as any),
  ...BLENDS.map(b => (b === '-' ? ['-', ''] : [b, BLEND_NAMES[b as Blend]]) as [Blend, string]),
]
export const BlendSel = ({ v, on, group, w, name }: { v: Blend; on: (v: Blend) => void; group?: boolean; w?: number; name?: string }) => (
  <Sel v={v} on={on} opts={blendOpts(group)} w={w} name={name} title="Blend mode" />
)
export const Seg = <V extends string>({
  v,
  on,
  opts,
  title,
}: {
  v: V
  on: (v: V) => void
  opts: [V, ReactNode, string?][]
  title?: string
}) => (
  <div className="pseg" role="group" aria-label={title}>
    {opts.map(([k, n, t]) => (
      <button
        key={k}
        type="button"
        title={t ?? (typeof n === 'string' ? n : k)}
        aria-label={t ?? k}
        aria-pressed={v === k}
        onClick={() => on(k)}
      >
        {n}
      </button>
    ))}
  </div>
)
/** A color: opens the color picker. */
export const Sw = ({ c, on, title, big, none }: { c: RGB; on: (c: RGB) => void; title?: string; big?: boolean; none?: boolean }) => (
  <button
    type="button"
    className={cx('psw', big && 'lrg', none && 'none')}
    title={title ?? 'Color'}
    aria-label={title ?? 'Color'}
    style={{ '--c': cssOf(c) } as CSSProperties}
    onClick={() => askColor(c, on, title)}
  />
)
export const askColor = (c: RGB, on: (c: RGB) => void, title = 'Color Picker') =>
  pset(s => ({ pickc: { c, on, title }, tick: s.tick + 1 }) as any)
export function Angle({ v, on, name }: { v: number; on: (v: number) => void; name?: string }) {
  const el = useRef<HTMLSpanElement>(null)
  const set = (e: { clientX: number; clientY: number }) => {
    const b = el.current!.getBoundingClientRect()
    on(Math.round((((-Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2) * 180) / Math.PI + 540) % 360) - 180))
  }
  return (
    <div className="prow">
      <span className="plb">{name ?? 'Angle'}</span>
      <span
        className="pdial"
        ref={el}
        role="slider"
        aria-label={name ?? 'Angle'}
        aria-valuenow={v}
        tabIndex={0}
        onPointerDown={e => {
          set(e)
          drag(e, (_x, _y, ev) => set(ev), seal)
        }}
      >
        <b style={{ transform: `rotate(${-v}deg)` }} />
      </span>
      <span className="sp" />
      <NumBox v={v} on={on} min={-360} max={360} unit="°" label={name ?? 'Angle'} />
    </div>
  )
}
/** Settings described as a list, the way filters and adjustments give them. */
export function Params({ ps: list, v, on }: { ps: Param[]; v: Record<string, any>; on: (k: string, v: any) => void }) {
  return (
    <>
      {list.map((p, i) =>
        p.t === 'num' ? (
          <Row
            key={p.k}
            name={p.name}
            v={v[p.k] ?? p.d}
            on={x => on(p.k, x)}
            min={p.min}
            max={p.max}
            step={p.step ?? (p.max - p.min <= 4 ? 0.01 : p.max - p.min <= 20 && !Number.isInteger(p.d) ? 0.1 : 1)}
            unit={p.unit}
            curve={p.curve}
          />
        ) : p.t === 'pick' ? (
          <Sel key={p.k} name={p.name} v={v[p.k] ?? p.d} on={x => on(p.k, x)} opts={p.opts} />
        ) : p.t === 'bool' ? (
          <Check key={p.k} name={p.name} v={v[p.k] ?? p.d} on={x => on(p.k, x)} />
        ) : p.t === 'angle' ? (
          <Angle key={p.k} name={p.name} v={v[p.k] ?? p.d} on={x => on(p.k, x)} />
        ) : p.t === 'color' ? (
          <div key={p.k} className="prow">
            <span className="plb">{p.name}</span>
            <Sw c={v[p.k] ?? p.d} on={x => on(p.k, x)} title={p.name} />
          </div>
        ) : p.t === 'seed' ? (
          <button key={p.k} className="b2" onClick={() => on(p.k, Math.floor(Math.random() * 9999) + 1)}>
            <Shuffle size={13} />
            {p.name}
          </button>
        ) : p.t === 'point' ? (
          <PointPad key={p.k} name={p.name} v={v[p.k] ?? p.d} on={x => on(p.k, x)} />
        ) : (
          <h4 key={'h' + i} className="ph4">
            {p.name}
          </h4>
        ),
      )}
    </>
  )
}
/** Drag a dot to say where something goes. The page itself works too while the window is open. */
function PointPad({ name, v, on }: { name: string; v: [number, number]; on: (v: [number, number]) => void }) {
  const d = useSteady(),
    ar = d ? d.w / d.h : 1.5,
    el = useRef<HTMLDivElement>(null),
    set = (e: { clientX: number; clientY: number }) => {
      const b = el.current!.getBoundingClientRect()
      on([
        Math.round(Math.max(-0.2, Math.min(1.2, (e.clientX - b.left) / b.width)) * 1000) / 1000,
        Math.round(Math.max(-0.2, Math.min(1.2, (e.clientY - b.top) / b.height)) * 1000) / 1000,
      ])
    }
  return (
    <div className="prow top">
      <span className="plb">{name}</span>
      <div
        className="ppad"
        ref={el}
        style={{ aspectRatio: String(ar), width: ar >= 1 ? 120 : 120 * ar }}
        onPointerDown={e => {
          set(e)
          drag(e, (_x, _y, ev) => set(ev), seal)
        }}
      >
        <i style={{ left: v[0] * 100 + '%', top: v[1] * 100 + '%' }} />
      </div>
    </div>
  )
}
export const gradCss = (g: Gradient, dir = '90deg') => {
  const n = 24,
    a: string[] = []
  for (let i = 0; i <= n; i++) {
    const c = gradAt(g, i / n)
    a.push(
      `rgba(${c
        .slice(0, 3)
        .map(x => Math.round(x * 255))
        .join()},${c[3].toFixed(3)}) ${((i / n) * 100).toFixed(1)}%`,
    )
  }
  return `linear-gradient(${dir},${a.join()})`
}
export const GradChip = ({ g, on, w, title }: { g: Gradient; on?: () => void; w?: number; title?: string }) => (
  <button
    type="button"
    className="pgr"
    title={title ?? g.name ?? 'Gradient'}
    aria-label={title ?? g.name ?? 'Gradient'}
    style={{ width: w, '--g': gradCss(g) } as CSSProperties}
    onClick={on}
  />
)
/** Draws a small picture of part of a layer straight from its tiles. */
export function drawThumb(c: HTMLCanvasElement, s: Surface | undefined, x0: number, y0: number, dw: number, dh: number, mask = false) {
  const w = c.width,
    h = c.height,
    x = c.getContext('2d')!,
    im = x.createImageData(w, h),
    o = im.data
  if (!s) return x.clearRect(0, 0, w, h)
  const kx = dw / w,
    ky = dh / h
  for (let j = 0; j < h; j++) {
    const Y = Math.floor((j + 0.5) * ky - y0),
      ty = Math.floor(Y / T)
    let last = NaN,
      tile: Uint8Array | undefined
    for (let i = 0; i < w; i++) {
      const X = Math.floor((i + 0.5) * kx - x0),
        tx = Math.floor(X / T)
      if (tx !== last) {
        tile = s.tiles.get(tx + ',' + ty)
        last = tx
      }
      const p = ((Y - ty * T) * T + X - tx * T) * s.ch,
        q = (j * w + i) * 4
      if (mask || s.ch === 1) {
        o[q] = o[q + 1] = o[q + 2] = tile ? tile[p] : s.def
        o[q + 3] = 255
      } else if (tile) {
        o[q] = tile[p]
        o[q + 1] = tile[p + 1]
        o[q + 2] = tile[p + 2]
        o[q + 3] = tile[p + 3]
      }
    }
  }
  x.putImageData(im, 0, 0)
}
export function Tab<V extends string>({ v, on, opts }: { v: V; on: (v: V) => void; opts: [V, string][] }) {
  return (
    <div className="ptabs" role="tablist">
      {opts.map(([k, n]) => (
        <button key={k} role="tab" aria-selected={k === v} onClick={() => on(k)}>
          {n}
        </button>
      ))}
    </div>
  )
}
/** The curve editor: click to add a point, drag it, drag it off to remove it. */
export function CurveBox({
  v,
  on,
  c = '#fff',
  hist,
  size = 256,
}: {
  v: Curve
  on: (v: Curve) => void
  c?: string
  hist?: Uint32Array | number[]
  size?: number
}) {
  const el = useRef<SVGSVGElement>(null),
    [cur, setCur] = useState(-1),
    lut = useMemo(() => import('../paint').then(m => m.curveLut(v)), [v]),
    [line, setLine] = useState('')
  useEffect(() => {
    let live = true
    void lut.then(l => {
      if (live) setLine([...l].map((y, x) => `${x ? 'L' : 'M'}${x} ${255 - y}`).join(''))
    })
    return () => {
      live = false
    }
  }, [lut])
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
      const b = el.current!.getBoundingClientRect()
      return [
        Math.round(Math.max(0, Math.min(255, ((e.clientX - b.left) / b.width) * 255))),
        Math.round(Math.max(0, Math.min(255, 255 - ((e.clientY - b.top) / b.height) * 255))),
      ]
    },
    mx = hist ? Math.max(1, ...[...hist].slice(2, 254)) : 1
  const down = (e: React.PointerEvent) => {
    e.preventDefault()
    const p = at(e)
    let l = v.map(q => [...q] as [number, number]),
      i = l.findIndex(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 12)
    if (i < 0) {
      l = [...l, p].sort((a, b) => a[0] - b[0])
      i = l.findIndex(q => q[0] === p[0] && q[1] === p[1])
      on(l)
    }
    setCur(i)
    const base = l
    drag(
      e,
      (_x, _y, ev) => {
        const q = at(ev),
          b = el.current!.getBoundingClientRect(),
          off = ev.clientX < b.left - 30 || ev.clientX > b.right + 30 || ev.clientY < b.top - 30 || ev.clientY > b.bottom + 30
        if (off && base.length > 2) return on(base.filter((_, k) => k !== i))
        const lo = i ? base[i - 1][0] + 2 : 0,
          hi = i < base.length - 1 ? base[i + 1][0] - 2 : 255
        on(base.map((o, k) => (k === i ? [Math.max(lo, Math.min(hi, q[0])), q[1]] : o)))
      },
      seal,
    )
  }
  return (
    <>
      <svg ref={el} className="pcurve" viewBox="0 0 255 255" style={{ maxWidth: size }} onPointerDown={down}>
        {hist && (
          <path className="h" d={'M0 255' + [...hist].map((n, i) => `L${i} ${255 - Math.min(1, n / mx) * 235}`).join('') + 'L255 255Z'} />
        )}
        {[1, 2, 3].map(i => (
          <path key={i} className="g" d={`M${i * 64} 0V255M0 ${i * 64}H255`} />
        ))}
        <path className="g" d="M0 255L255 0" />
        <path d={line} stroke={c} />
        {v.map((p, i) => (
          <circle key={i} cx={p[0]} cy={255 - p[1]} r={i === cur ? 5 : 4} className={cx(i === cur && 'on')} />
        ))}
      </svg>
      <div className="prow two">
        <span>Input</span>
        <NumBox
          v={v[cur]?.[0] ?? 0}
          min={0}
          max={255}
          on={x => cur >= 0 && on(v.map((p, i) => (i === cur ? [x, p[1]] : p)))}
          label="Input"
        />
        <span>Output</span>
        <NumBox
          v={v[cur]?.[1] ?? 0}
          min={0}
          max={255}
          on={x => cur >= 0 && on(v.map((p, i) => (i === cur ? [p[0], x] : p)))}
          label="Output"
        />
      </div>
    </>
  )
}
/** A picture made once when it scrolls into view: brush strokes, patterns, styles. */
export function LazyPic({ make, k, className, title }: { make: () => Promise<string>; k: string; className?: string; title?: string }) {
  const el = useRef<HTMLSpanElement>(null),
    [u, setU] = useState(pics.get(k) ?? '')
  useEffect(() => {
    if (pics.has(k)) {
      setU(pics.get(k)!)
      return
    }
    let live = true
    const o = new IntersectionObserver(
      es => {
        if (!es.some(e => e.isIntersecting)) return
        o.disconnect()
        line = line.then(async () => {
          if (!live) return
          try {
            const p = pics.get(k) ?? (await make())
            pics.set(k, p)
            if (live) setU(p)
          } catch (e) {
            console.warn(e)
          }
          await new Promise(r => setTimeout(r))
        })
      },
      { rootMargin: '80px' },
    )
    if (el.current) o.observe(el.current)
    return () => {
      live = false
      o.disconnect()
    }
  }, [k])
  return <span ref={el} className={cx('plz', className)} title={title} style={u ? { backgroundImage: `url(${u})` } : undefined} />
}
const pics = new Map<string, string>()
let line: Promise<void> = Promise.resolve()
export { cx, hexOf, drag, popup }
