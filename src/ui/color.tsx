import { useRef, useState } from 'react'
import {
  Aperture,
  Check,
  CircleDashed,
  Contrast,
  Droplet,
  Droplets,
  Eclipse,
  Eye,
  Flame,
  Focus,
  Gem,
  Moon,
  RotateCcw,
  ScanSearch,
  Sun,
  SunDim,
  SunMedium,
  Sunset,
  Triangle,
  Wind,
} from 'lucide-react'
import { animated, evalProp } from '../core/anim'
import { FX, type Param } from '../core/effects'
import { mkEffect } from '../core/factory'
import { curve, FILTERS, FILTER_CATS, HUES, LINES } from '../core/filters'
import type { Effect, Layer, Prop, PropRef, Val } from '../core/types'
import { cx, drag, Num, Slider } from './bits'
import { comp, editLayers, endMerge, setProp, toast, toggleKey } from './store'
import './color.css'

/**
 * Filters and adjustments, the same on phones and computers, for clips, overlays, text and blocks alike.
 * Nothing is added to a clip by looking around: the effect behind a tab is only made when something is moved.
 */
export type ColorKind = 'look' | 'grade' | 'hslx' | 'curves' | 'wheels'
export const COLOR_TABS: [ColorKind, string][] = [
  ['grade', 'Adjust'],
  ['hslx', 'HSL'],
  ['curves', 'Curves'],
  ['wheels', 'Color wheels'],
]
export type One = (type: string, p: Record<string, Val>) => void
/** Everything at rest, so adding it changes nothing by itself. */
const REST: Record<string, Record<string, Val>> = { grade: { con: 0, vib: 0 } }
export const fxOf = (l: Layer | undefined, type: string): Effect | undefined => l?.effects.find(e => e.type === type && !e.tr)
export const oneOn =
  (l: Layer): One =>
  (type, p) =>
    editLayers(
      'Color',
      [l.id],
      x => {
        const e = x.effects.find(e => e.type === type && !e.tr)
        if (e) for (const k in p) e.p[k] = { v: p[k] }
        else x.effects.push({ ...mkEffect(type, p), open: false })
      },
      'one' + type,
    )

interface Ctl {
  q: Param
  v: Val
  p?: Prop
  r?: PropRef
  put: (v: Val) => void
}
/** One setting, whether its effect is there yet or not. */
function use(l: Layer | undefined, type: string, t: number, one: One) {
  const e = fxOf(l, type),
    rest = (q: Param): Val => REST[type]?.[q.id] ?? (q.def as Val)
  return (id: string): Ctl => {
    const q = FX[type].params.find(q => q.id === id)!,
      p = e ? (e.p[id] ?? { v: q.def as Val }) : undefined,
      r: PropRef | undefined = e && l ? { layer: l.id, group: 'fx', item: e.id, name: id } : undefined
    return {
      q,
      p,
      r,
      v: p && l ? evalProp(p, t - l.start) : rest(q),
      put: v => (r ? setProp(r, v, q.name) : one(type, { ...REST[type], [id]: v })),
    }
  }
}
function Key({ c, l, t }: { c: Ctl; l?: Layer; t: number }) {
  const an = !!c.p && animated(c.p),
    on = an && !!l && c.p!.k!.some(k => Math.abs(k.t - (t - l.start)) < 0.5 / comp().fps)
  return (
    <button
      className={cx('cl-key', on && 'on', an && 'an')}
      disabled={!c.r}
      aria-label={`${on ? 'Remove' : 'Add'} keyframe for ${c.q.name.toLowerCase()}`}
      title={on ? 'Remove keyframe' : 'Add keyframe'}
      onClick={() => c.r && toggleKey(c.r)}
    >
      <i />
    </button>
  )
}
/** A long slider with its number and a keyframe mark. Double-click the name to put it back. */
function Line({ c, l, t, name, tint }: { c: Ctl; l?: Layer; t: number; name?: string; tint?: string }) {
  const v = c.v as number,
    rest = REST.grade[c.q.id] ?? (c.q.def as Val)
  return (
    <div className={cx('cl-line', !!tint && 'tint')} style={tint ? ({ '--tint': tint } as React.CSSProperties) : undefined}>
      <button
        className="nm"
        title="Double-click to put it back"
        onDoubleClick={() => {
          c.put(rest)
          endMerge()
        }}
      >
        {name ?? c.q.name}
      </button>
      <Slider v={v} min={c.q.min!} max={Math.min(c.q.max!, 100)} step={1} on={c.put} label={c.q.name} />
      <Num v={v} min={c.q.min} max={c.q.max} step={1} on={c.put} label={`${c.q.name} amount`} />
      <Key c={c} l={l} t={t} />
    </div>
  )
}

const ICONS: Record<string, any> = {
  exp: Aperture,
  bri: Sun,
  con: Contrast,
  sat: Droplets,
  vib: Droplet,
  brl: Gem,
  hi: SunMedium,
  sh: Moon,
  wh: SunDim,
  bl: Eclipse,
  temp: Flame,
  tint: Sunset,
  hue: CircleDashed,
  cla: Eye,
  shp: Triangle,
  fade: Wind,
  gr: ScanSearch,
  vig: Focus,
}
const GROUPS: [string, string[]][] = [
  ['Light', ['exp', 'bri', 'con', 'brl', 'hi', 'sh', 'wh', 'bl']],
  ['Color', ['sat', 'vib', 'temp', 'tint', 'hue']],
  ['Detail', ['cla', 'shp', 'fade', 'gr', 'vig']],
]
type P = { l?: Layer; t: number; one: One; phone?: boolean }
function Adjust({ l, t, one, phone }: P) {
  const at = use(l, 'grade', t, one),
    [on, setOn] = useState('exp')
  if (!phone)
    return (
      <>
        {GROUPS.map(([g, ids]) => (
          <div key={g} className="cl-group">
            <h4>{g}</h4>
            {ids.map(id => (
              <Line key={id} c={at(id)} l={l} t={t} />
            ))}
          </div>
        ))}
      </>
    )
  // one slider under the thumb, and everything it can be in a row
  return (
    <>
      <Line key={on} c={at(on)} l={l} t={t} />
      <div className="cl-icons" role="tablist" aria-label="Adjustments">
        {GROUPS.flatMap(g => g[1]).map(id => {
          const c = at(id),
            I = ICONS[id],
            v = Math.round(c.v as number)
          return (
            <button key={id} role="tab" aria-selected={on === id} className={cx(v !== 0 && 'set')} onClick={() => setOn(id)}>
              <span className="ic">
                <I size={20} strokeWidth={1.8} />
                {v !== 0 && (
                  <em>
                    {v > 0 ? '+' : ''}
                    {v}
                  </em>
                )}
              </span>
              {c.q.name}
            </button>
          )
        })}
      </div>
    </>
  )
}
const css = (d: number, s = 78, li = 56) => `hsl(${d} ${s}% ${li}%)`
function Hsl({ l, t, one }: P) {
  const at = use(l, 'hslx', t, one),
    [k, setK] = useState('o'),
    h = HUES.find(x => x[0] === k)!
  return (
    <>
      <div className="cl-dots" role="tablist" aria-label="Color">
        {HUES.map(([id, name, d]) => (
          <button
            key={id}
            role="tab"
            aria-selected={id === k}
            aria-label={name}
            title={name}
            style={{ background: css(d) }}
            className={cx(['h', 's', 'l'].some(x => at(id + x).v !== 0) && 'set')}
            onClick={() => setK(id)}
          />
        ))}
      </div>
      <Line
        key={k + 'h'}
        c={at(k + 'h')}
        l={l}
        t={t}
        name="Hue"
        tint={`linear-gradient(90deg,${css(h[2] - 36)},${css(h[2])},${css(h[2] + 36)})`}
      />
      <Line key={k + 's'} c={at(k + 's')} l={l} t={t} name="Saturation" tint={`linear-gradient(90deg,${css(h[2], 0)},${css(h[2], 90)})`} />
      <Line
        key={k + 'l'}
        c={at(k + 'l')}
        l={l}
        t={t}
        name="Lightness"
        tint={`linear-gradient(90deg,${css(h[2], 60, 14)},${css(h[2])},${css(h[2], 80, 88)})`}
      />
    </>
  )
}
function Curves({ l, t, one }: P) {
  const at = use(l, 'curves', t, one),
    [k, setK] = useState('m'),
    box = useRef<SVGSVGElement>(null),
    cs = [0, 1, 2, 3, 4].map(i => at(k + i)),
    ys = cs.map(c => c.v as number),
    path = (y: number[]) =>
      curve(y.map(v => v / 100))
        .map((v, x) => `${x ? 'L' : 'M'}${(x / 2.55).toFixed(2)} ${(100 - v * 100).toFixed(2)}`)
        .join('')
  const grab = (e: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect(),
      i = Math.max(0, Math.min(4, Math.round(((e.clientX - b.left) / b.width) * 4))),
      put = (y: number) => cs[i].put(Math.round(Math.max(0, Math.min(100, 100 - ((y - b.top) / b.height) * 100))))
    // a tap moves the line there; a drag from a handle keeps the distance from the finger
    const off =
      Math.abs(b.top + ((100 - ys[i]) / 100) * b.height - e.clientY) < 26 ? b.top + ((100 - ys[i]) / 100) * b.height - e.clientY : 0
    if (!off) put(e.clientY)
    drag(e, (_x, _y, m) => put(m.clientY + off))
  }
  return (
    <div className="cl-cv">
      <div className="cl-ch" role="tablist" aria-label="Channel">
        {LINES.map(([id, name, c]) => (
          <button key={id} role="tab" aria-selected={id === k} aria-label={name} title={name} onClick={() => setK(id)}>
            <i style={{ background: c }} />
          </button>
        ))}
        <button
          aria-label="Straighten this line"
          title="Straighten this line"
          onClick={() => {
            if (fxOf(l, 'curves')) one('curves', Object.fromEntries([0, 25, 50, 75, 100].map((v, i) => [k + i, v])))
            endMerge()
          }}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <svg ref={box} viewBox="0 0 100 100" preserveAspectRatio="none" onPointerDown={grab} role="group" aria-label="Curve">
        <path className="g" d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100M0 100L100 0" />
        {LINES.map(([id, , c]) => {
          const y = [0, 1, 2, 3, 4].map(i => at(id + i).v as number)
          return id !== k && y.some((v, i) => v !== i * 25) ? <path key={id} d={path(y)} stroke={c} opacity=".35" /> : null
        })}
        <path d={path(ys)} stroke={LINES.find(x => x[0] === k)![2]} />
      </svg>
      <div className="cl-hs" aria-hidden="true">
        {ys.map((v, i) => (
          <i key={i} style={{ left: i * 25 + '%', top: 100 - v + '%', borderColor: LINES.find(x => x[0] === k)![2] }} />
        ))}
      </div>
      <div className="sr">
        {cs.map((c, i) => (
          <input
            key={i}
            type="range"
            min={0}
            max={100}
            value={ys[i]}
            aria-label={c.q.name}
            onChange={e => c.put(+e.target.value)}
            onPointerUp={endMerge}
          />
        ))}
      </div>
    </div>
  )
}
const hue = (d: number): number[] =>
  [0, 8, 4].map(n => {
    const k = (n + d / 30) % 12
    return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  })
function Wheel({ c, l, t, name }: { c: Ctl; l?: Layer; t: number; name: string }) {
  const v = c.v as number[],
    m = (v[0] + v[1] + v[2]) / 3,
    d = v.map(x => x - m)
  // where the dot is: the direction of the color, and how far it's pulled
  const X = d[0] - 0.5 * d[1] - 0.5 * d[2],
    Y = (d[1] - d[2]) * 0.866,
    R = Math.min(1, Math.hypot(X, Y) / 0.5),
    A = Math.atan2(Y, X)
  const set = (x: number, y: number, mid = m) => {
    const r = Math.min(1, Math.hypot(x, y)),
      h = hue(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360)
    c.put(h.map(k => Math.max(0, Math.min(1, mid + (k - 0.5) * r * 0.5))))
  }
  return (
    <div className="cl-wheel">
      <div
        className="w"
        role="slider"
        aria-label={`${name} color`}
        aria-valuenow={Math.round(R * 100)}
        tabIndex={0}
        onKeyDown={e => {
          const s = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key]
          if (s) {
            e.preventDefault()
            set(Math.cos(A) * R + s[0], Math.sin(A) * R + s[1])
          }
        }}
        onDoubleClick={() => {
          c.put([0.5, 0.5, 0.5])
          endMerge()
        }}
        onPointerDown={e => {
          const b = e.currentTarget.getBoundingClientRect(),
            go = (x: number, y: number) => set(((x - b.left) / b.width) * 2 - 1, ((y - b.top) / b.height) * 2 - 1)
          go(e.clientX, e.clientY)
          drag(e, (_x, _y, m) => go(m.clientX, m.clientY))
        }}
      >
        <i style={{ left: 50 + Math.cos(A) * R * 50 + '%', top: 50 + Math.sin(A) * R * 50 + '%' }} />
      </div>
      <Slider
        v={Math.round((m - 0.5) * 200)}
        min={-60}
        max={60}
        on={n => set(Math.cos(A) * R, Math.sin(A) * R, 0.5 + n / 200)}
        label={`${name} brightness`}
      />
      <span>
        {name}
        <Key c={c} l={l} t={t} />
      </span>
    </div>
  )
}
function Wheels({ l, t, one }: P) {
  const at = use(l, 'wheels', t, one)
  return (
    <div className="cl-wheels">
      <Wheel c={at('lift')} l={l} t={t} name="Shadows" />
      <Wheel c={at('gamma')} l={l} t={t} name="Middle" />
      <Wheel c={at('gain')} l={l} t={t} name="Highlights" />
    </div>
  )
}
export function ColorTool({ kind, ...o }: P & { kind: ColorKind }) {
  return (
    <div className={cx('cl', o.phone && 'cl-t')}>
      {kind === 'grade' ? (
        <Adjust {...o} />
      ) : kind === 'hslx' ? (
        <Hsl {...o} />
      ) : kind === 'curves' ? (
        <Curves {...o} />
      ) : kind === 'wheels' ? (
        <Wheels {...o} />
      ) : (
        <Filters {...o} />
      )}
    </div>
  )
}

function Filters({ l, t, one, phone }: P) {
  const e = fxOf(l, 'look'),
    v = e ? (evalProp(e.p.look, 0) as number) : -1,
    at = use(l, 'look', t, one),
    [cat, setCat] = useState(() => FILTERS[v]?.cat ?? 'All')
  const off = () =>
    l &&
    editLayers('Remove filter', [l.id], x => {
      x.effects = x.effects.filter(e => e.type !== 'look' || e.tr)
    })
  return (
    <div className={cx('cl', phone && 'cl-t')}>
      <div className="cl-cats" role="tablist" aria-label="Kind of filter">
        {['All', ...FILTER_CATS].map(c => (
          <button key={c} role="tab" aria-selected={c === cat} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      {e && <Line c={at('amt')} l={l} t={t} name="Strength" />}
      <div className="cl-grid">
        <button className={cx('m-tile', !e && 'on')} onClick={off}>
          <span className="none" />
          <span>None</span>
        </button>
        {FILTERS.map(
          (f, i) =>
            (cat === 'All' || f.cat === cat) && (
              <button
                key={f.name}
                className={cx('m-tile', i === v && 'on')}
                aria-pressed={i === v}
                onClick={() => {
                  one('look', { look: i })
                  endMerge()
                }}
              >
                <img src={`./fx/look-${i}.jpg`} alt="" loading="lazy" draggable={false} />
                {i === v && <Check size={14} className="ck" />}
                <span>{f.name}</span>
              </button>
            ),
        )}
      </div>
    </div>
  )
}

const COLORS = ['look', 'grade', 'hslx', 'curves', 'wheels']
const sort = (l: Layer) =>
  l.type === 'text'
    ? 'text'
    : l.type === 'audio' || l.type === 'camera' || l.type === 'null'
      ? ''
      : l.type === 'adjust'
        ? 'adjust'
        : l.main
          ? 'main'
          : 'over'
/** The filter and adjustments of one clip, on all others of its kind too. */
export function colorsToAll(l: Layer) {
  const fx = l.effects.filter(e => COLORS.includes(e.type) && !e.tr),
    to = comp().layers.filter(x => x.id !== l.id && !x.locked && sort(x) === sort(l))
  if (!to.length) return toast('There’s nothing else like this to use it on')
  // keyframes belong to the clip they were made on, so the others get how it looks at the start
  editLayers(
    'Use on all',
    to.map(x => x.id),
    x => {
      x.effects = [
        ...x.effects.filter(e => !COLORS.includes(e.type) || e.tr),
        ...fx.map(e => {
          const n = mkEffect(e.type)
          n.on = e.on
          n.open = false
          for (const k in e.p) n.p[k] = { v: JSON.parse(JSON.stringify(e.p[k].k?.[0]?.v ?? e.p[k].v)) }
          return n
        }),
      ]
    },
  )
  toast(
    `Used on ${to.length} other ${{ text: 'text', main: 'clip', over: 'overlay', adjust: 'block' }[sort(l) as 'text'] ?? 'clip'}${to.length === 1 ? '' : 's'}`,
  )
}
/** Puts one tool back to where it changes nothing. */
export const resetColor = (l: Layer | undefined, kind: ColorKind) => {
  if (l && fxOf(l, kind))
    editLayers('Reset', [l.id], x => {
      x.effects = x.effects.filter(e => e.type !== kind || e.tr)
    })
}
/** On computers: all of it in the panel on the left. */
export function ColorSection({ l, t }: { l: Layer; t: number }) {
  const [tab, setTab] = useState<ColorKind>('look'),
    one = oneOn(l)
  return (
    <div className="cl-sec">
      <div className="cl-tabs" role="tablist" aria-label="Color tools">
        {([['look', 'Filters'], ...COLOR_TABS] as [ColorKind, string][]).map(([k, n]) => (
          <button key={k} role="tab" aria-selected={k === tab} className={cx(!!fxOf(l, k) && 'set')} onClick={() => setTab(k)}>
            {n}
          </button>
        ))}
      </div>
      <ColorTool kind={tab} l={l} t={t} one={one} />
      <div className="cl-foot">
        <button className="chip" disabled={!fxOf(l, tab)} onClick={() => resetColor(l, tab)}>
          Reset
        </button>
        <button className="chip" disabled={!l.effects.some(e => COLORS.includes(e.type))} onClick={() => colorsToAll(l)}>
          Use on all {sort(l) === 'text' ? 'texts' : 'clips'}
        </button>
      </div>
    </div>
  )
}
