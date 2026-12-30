import { useEffect, useLayoutEffect, useRef } from 'react'
import { drag } from '../../ui/bits'
import { useAsk } from '../../mobile/ask'
import { deck } from '../deck'
import { dots, wave } from '../draw'
import { HUES, type Clip, type Song } from '../song'
import { settleEdit, useStudio } from '../store'
import type { Knob as K } from '../synth'

const TO = (k: K, v: number) => (k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min))
const FROM = (k: K, u: number) => {
  const x = Math.max(0, Math.min(1, u)),
    v = k.log ? k.min * (k.max / k.min) ** x : k.min + (k.max - k.min) * x,
    r = k.max - k.min
  return r > 60 ? Math.round(v) : r > 8 ? Math.round(v * 10) / 10 : Math.round(v * 1000) / 1000
}
const say = (k: K & { opts?: string[] }, v: number) =>
  k.opts
    ? k.opts[Math.round(v)]
    : k.unit === 'Hz'
      ? v >= 1000
        ? `${(v / 1000).toFixed(1)} kHz`
        : `${Math.round(v)} Hz`
      : k.unit === 's'
        ? v < 0.1
          ? `${Math.round(v * 1000)} ms`
          : `${v.toFixed(2)} s`
        : `${Math.abs(v) >= 10 || Number.isInteger(v) ? Math.round(v) : v.toFixed(Math.abs(v) < 1 ? 2 : 1)}${k.unit ? (k.unit === '%' || k.unit[0] === ':' ? '' : ' ') + k.unit : ''}`
const arc = (a: number, b: number, r: number) => {
  const p = (d: number) => {
    const t = ((d - 90) * Math.PI) / 180
    return `${20 + r * Math.cos(t)} ${20 + r * Math.sin(t)}`
  }
  return `M${p(a)}A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${p(b)}`
}
/** Turn it by dragging up and down. Double-click puts it back. */
export function Dial({
  k,
  v,
  on,
  size = 40,
  color,
  bare,
}: {
  k: K & { opts?: string[] }
  v: number
  on: (v: number) => void
  size?: number
  color?: string
  /** no words under it */ bare?: boolean
}) {
  const u = TO(k, v),
    z = k.min < 0 ? TO(k, 0) : 0,
    a = -135 + Math.min(u, z) * 270,
    b = -135 + Math.max(u, z) * 270,
    step = (d: number) => (k.opts ? on(Math.max(k.min, Math.min(k.max, Math.round(v) + d))) : on(FROM(k, u + d * 0.02))),
    ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!,
      w = (e: WheelEvent) => {
        if (document.activeElement !== el) return
        e.preventDefault()
        step(e.deltaY < 0 ? 1 : -1)
      }
    el.addEventListener('wheel', w, { passive: false })
    return () => el.removeEventListener('wheel', w)
  })
  return (
    <div
      ref={ref}
      className="au-dial"
      role="slider"
      tabIndex={0}
      aria-label={k.name}
      aria-valuemin={k.min}
      aria-valuemax={k.max}
      aria-valuenow={v}
      aria-valuetext={say(k, v)}
      title={`${k.name}: ${say(k, v)}`}
      style={{ '--h': color ?? 'var(--ac)' } as React.CSSProperties}
      onPointerDown={e => {
        if (e.button) return
        e.stopPropagation()
        ;(e.currentTarget as HTMLElement).focus({ preventScroll: true })
        const s = u
        drag(
          e,
          (dx, dy, ev) => on(k.opts ? Math.round(FROM(k, s + (dx - dy) / 130)) : FROM(k, s + (dx - dy) / (ev.shiftKey ? 900 : 170))),
          settleEdit,
          'ns-resize',
        )
      }}
      onDoubleClick={() => on(k.d)}
      onKeyDown={e => {
        const d = /ArrowUp|ArrowRight/.test(e.key) ? 1 : /ArrowDown|ArrowLeft/.test(e.key) ? -1 : 0
        if (d) {
          e.preventDefault()
          e.stopPropagation()
          step(d)
        }
      }}
    >
      <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
        <path className="t" d={arc(-135, 135, 16.5)} />
        {b - a > 0.5 && <path className="f" d={arc(a, b, 16.5)} />}
        <g transform={`rotate(${-135 + u * 270} 20 20)`}>
          <circle className="c" cx="20" cy="20" r="11.5" />
          <rect className="d" x="17.6" y="9.2" width="4.8" height="4.8" rx=".8" transform="rotate(45 20 11.6)" />
        </g>
      </svg>
      {!bare && (
        <>
          <b>{say(k, v)}</b>
          <span>{k.name}</span>
        </>
      )}
    </div>
  )
}
/** A canvas that draws itself again when what it shows changes, sharp on any screen. */
export function Draw({
  w,
  h,
  on,
  dep,
  className,
}: {
  w: number
  h: number
  on: (x: CanvasRenderingContext2D, w: number, h: number) => void
  dep: unknown[]
  className?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const c = ref.current!,
      r = Math.min(2, devicePixelRatio || 1),
      W = Math.max(1, Math.min(4096, Math.round(w * r))),
      H = Math.max(1, Math.round(h * r))
    c.width = W
    c.height = H
    const x = c.getContext('2d')!
    x.scale(W / Math.max(1, w), H / h)
    on(x, w, h)
  }, [w, h, ...dep])
  return <canvas ref={ref} className={className} style={{ width: w, height: h }} aria-hidden="true" />
}
export const clipHue = (s: Song, c: Clip) =>
  HUES[
    c.kind === 'pat'
      ? (s.pats.find(p => p.id === c.ref)?.c ?? 0)
      : (Math.max(0, Object.keys(s.sounds).indexOf(c.ref)) * 3 + 5) % HUES.length
  ]
export function ClipArt({ s, c, w, h }: { s: Song; c: Clip; w: number; h: number }) {
  const hue = clipHue(s, c),
    p = c.kind === 'pat' ? s.pats.find(p => p.id === c.ref) : undefined
  return (
    <Draw
      w={w}
      h={h}
      dep={[c, p, s.bpm, s.chans, s.sounds[c.ref]?.peaks]}
      on={(x, W, H) => (p ? dots(x, s, p, W, H, '#fff', c.len, c.off) : wave(x, s, c, W, H, hue))}
    />
  )
}
/** Runs on every frame while the studio is open. */
export function useFrame(f: () => void) {
  const ref = useRef(f)
  ref.current = f
  useEffect(() => {
    let id = 0
    const go = () => {
      ref.current()
      id = requestAnimationFrame(go)
    }
    id = requestAnimationFrame(go)
    return () => cancelAnimationFrame(id)
  }, [])
}
export const now = () => {
  const s = useStudio.getState()
  return s.playing ? deck.time() : s.mode === 'song' ? s.at : 0
}
/** How loud a mixer track is right now. */
export function Meter({ id, tall }: { id: string; tall?: boolean }) {
  const a = useRef<HTMLElement>(null),
    b = useRef<HTMLElement>(null),
    hold = useRef([0, 0])
  useFrame(() => {
    const [p, r] = deck.playing || hold.current[0] > 0.002 ? deck.level(id) : [0, 0],
      q = hold.current
    q[0] = Math.max(p, q[0] * 0.94)
    q[1] = Math.max(r, q[1] * 0.9)
    const f = (v: number) => `${Math.max(0, Math.min(1, 1 + (20 * Math.log10(v + 1e-6)) / 54)) * 100}%`
    if (a.current) a.current.style.setProperty('--l', f(q[1]))
    if (b.current) b.current.style.setProperty('--l', f(q[0]))
  })
  return (
    <span className={tall ? 'au-meter tall' : 'au-meter'} aria-hidden="true">
      <i ref={a} />
      <em ref={b} />
    </span>
  )
}
export const Seg = <T extends string | number>({
  v,
  on,
  opts,
  label,
}: {
  v: T
  on: (v: T) => void
  opts: [T, string][]
  label: string
}) => (
  <div className="au-seg" role="radiogroup" aria-label={label}>
    {opts.map(([k, n]) => (
      <button key={k} role="radio" aria-checked={v === k} onClick={() => on(k)}>
        {n}
      </button>
    ))}
  </div>
)
/** Ask for a name. */
export const ask = (title: string, value: string, run: (n: string) => void) => useAsk.setState({ q: { title, value, ok: 'Save', run } })
