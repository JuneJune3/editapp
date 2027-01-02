import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Box,
  Check,
  ImageDown,
  ChevronLeft,
  Diamond,
  Download,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  Music2,
  Move3d,
  Plus,
  RotateCcw,
  RotateCw,
  Scale3d,
  Scissors,
  Share2,
  Trash2,
  Zap,
  Maximize,
  Shrink,
  Move,
  Sparkles,
  Palette,
  SlidersHorizontal,
  Play,
  Blend,
  SquareDashed,
  Layers,
} from 'lucide-react'
import { animated, bezier, EASES, evalProp, LINEAR, num, setKey, vec } from '../core/anim'
import { CATS, EFFECTS, FX, type Param } from '../core/effects'
import { fitScale, meta, PROP_NAMES, shownProps } from '../core/factory'
import { PRESETS, presetFrom, TRANSITIONS, VELOCITY } from '../core/presets'
import { useAsk } from './ask'
import type { BlendMode, Ease, Layer, Prop, PropRef, TextDoc, Val } from '../core/types'
import { isTall } from '../ui/render'
import { QUICK, quick, useExport } from '../ui/useExport'
import { change } from '../account/settings'
import { useAcc } from '../cloud/supa'
import { SHAPES, TEXT_ANIMS } from '../engine/raster'
import { TextPresetGrid } from '../ui/textfx'
import { AllCaptions, WordColors } from '../ui/wordcolor'
import { moveMarks } from '../core/textmarks'
import { exportStill, type StillKind } from '../ui/photo'
import { FormatPick, useFormat, whereTo } from '../ui/formats'
import { shot } from '../ui/library'
import { HEIGHTS, QUALITY, RATES, useOut } from './out'
import { layerSize } from '../engine/renderer'
import { Color, cx, drag, Num, Slider } from '../ui/bits'
import { clipShape, SIZES } from '../ui/Dialogs'
import { isHint, showIt, useHint } from '../ui/hint'
import { addFontFile, FONTS, loadFont, savePresets, usedFonts } from '../ui/persist'
import { desktop, download } from '../ui/platform'
import { preview, useTime } from '../ui/playback'
import { maskShape, add as addMask } from '../ui/Props'
import {
  applyPreset,
  applyVelocity,
  beatSync,
  comp,
  editComp,
  editFx,
  editLayers,
  editMask,
  endMerge,
  findBeats,
  get,
  propOf,
  relink,
  resizeComp,
  selected,
  set,
  setKeyAt,
  setProp,
  setSpeed,
  setTransition,
  snapT,
  splitAtBeats,
  toast,
  useS,
} from '../ui/store'
import { BLENDS } from '../ui/Timeline'
import { COLOR_TABS, colorsToAll, ColorTool, fxOf, resetColor, type ColorKind } from '../ui/color'
import { addFx, addLayerFor, close, dropFx, easeHere, label, mains, oneFx, open, pick, setEaseHere, toggleKey, keyHere, useM } from './ops'
import { available } from '../engine/media'
import { animPic, locked } from '../plus/gate'
import { PLUS_ANIMS } from '../plus/list'
import { NotShown, PlusTag } from '../plus/PlusSheet'

import { CamBar } from '../space/Fly'
import { SolidEdit } from '../space/SolidEdit'

const useSel = () => useS(s => s.project.comps[s.comp].layers.find(l => l.id === s.sel[0]))
function Panel({
  title,
  children,
  right,
  back,
  tall,
  tabs,
}: {
  title: string
  children: React.ReactNode
  right?: React.ReactNode
  back?: () => void
  tall?: boolean
  /** goes where the title would be */ tabs?: React.ReactNode
}) {
  return (
    <section className={cx('m-sheet', tall && 'tall', !!tabs && 'tabbed')} aria-label={title}>
      <header>
        {tabs ?? (
          <>
            {back ? (
              <button aria-label="Back" onClick={back}>
                <ChevronLeft size={20} />
              </button>
            ) : (
              <span className="w" />
            )}
            <h2>{title}</h2>
          </>
        )}
        <span className="r">
          {right}
          <button className="ok" aria-label="Done" onClick={close}>
            <Check size={20} />
          </button>
        </span>
      </header>
      <div className="m-sb">{children}</div>
    </section>
  )
}
/** Slider row with a keyframe diamond. */
function Row({
  l,
  r,
  name,
  p,
  q,
  t,
}: {
  l: Layer
  r: PropRef
  name: string
  p: Prop
  q: { kind: string; min?: number; max?: number; step?: number; unit?: string; options?: string[] }
  t: number
}) {
  const lt = t - l.start,
    v = evalProp(p, lt),
    put = (x: Val) => setProp(r, x, name),
    an = animated(p),
    on = an && p.k.some(k => Math.abs(k.t - lt) < 0.5 / comp().fps)
  const key = () =>
    editLayers('Keyframe', [l.id], x => {
      const o = propOf(x as Layer, r)!
      if (on) {
        const k = o.k!.filter(k => Math.abs(k.t - lt) >= 0.5 / comp().fps)
        if (k.length) o.k = k
        else {
          o.v = evalProp(p, lt)
          delete o.k
        }
      } else {
        const n = setKey(o as Prop, lt, evalProp(p, lt))
        o.k = n.k
      }
    })
  let lo = q.min ?? 0,
    hi = q.max ?? 100
  if (hi > 400) hi = Math.max(400, hi / 3)
  if (q.kind === 'angle') {
    lo = -180
    hi = 180
  }
  return (
    <div className={cx('m-row2', 'k-' + q.kind)}>
      <span>{name}</span>
      <div className="c">
        {q.kind === 'color' ? (
          <Color v={v as number[]} on={put} label={name} />
        ) : q.kind === 'bool' ? (
          <button className={cx('m-sw', !!v && 'on')} role="switch" aria-checked={!!v} aria-label={name} onClick={() => put(!v)}>
            <i />
          </button>
        ) : q.kind === 'select' ? (
          <div className="m-seg">
            {q.options!.map((o, i) => (
              <button key={o} aria-pressed={v === i} onClick={() => put(i)}>
                {o}
              </button>
            ))}
          </div>
        ) : q.kind === 'point' || q.kind === 'vec' ? (
          <>
            {(v as number[]).slice(0, q.kind === 'point' ? 2 : l.threeD ? 3 : 2).map((x, i) => (
              <Num
                key={i}
                v={x}
                step={q.step}
                unit={q.unit}
                label={`${name} ${'XYZ'[i]}`}
                on={n => {
                  const a = [...(v as number[])]
                  a[i] = n
                  put(a)
                }}
              />
            ))}
          </>
        ) : (
          <>
            <Slider v={v as number} min={lo} max={hi} step={q.step ?? 1} on={put} label={name} />
            <Num v={v as number} min={q.min} max={q.max} step={q.step} unit={q.unit} on={put} label={name} />
          </>
        )}
      </div>
      {q.kind !== 'bool' && q.kind !== 'select' ? (
        <button className={cx('m-dia', on && 'on', an && 'an')} aria-label={on ? 'Remove keyframe' : 'Add keyframe'} onClick={key}>
          <i />
        </button>
      ) : (
        <span className="m-dia" />
      )}
    </div>
  )
}
const rows = (l: Layer, names: string[], t: number) =>
  names
    .filter(n => l.p[n] && shownProps(l).includes(n))
    .map(n => {
      const m = meta(n),
        lim: Record<string, [number, number]> = {
          size: [10, 600],
          strokeW: [0, 60],
          w: [0, 2000],
          h: [0, 2000],
          track: [-100, 600],
          lead: [50, 250],
          round: [0, 300],
          zoom: [200, 4000],
          aperture: [0, 200],
          focus: [100, 5000],
        }
      return (
        <Row
          key={n}
          l={l}
          t={t}
          r={{ layer: l.id, group: 'p', name: n }}
          name={PROP_NAMES[n]}
          p={l.p[n]}
          q={{ ...m, min: lim[n]?.[0] ?? m.min, max: lim[n]?.[1] ?? m.max }}
        />
      )
    })
const Chips = ({ v, on, items }: { v: string; on: (v: string) => void; items: [string, string][] }) => (
  <div className="m-chips" role="tablist">
    {items.map(([k, n]) => (
      <button key={k} role="tab" aria-selected={v === k} onClick={() => on(k)}>
        {n}
      </button>
    ))}
  </div>
)
/** A few steps on a line, like the marks on a slider. */
export const Steps = <T extends number>({ label, v, items, on }: { label: string; v: T; items: [T, string][]; on: (v: T) => void }) => {
  const at = Math.max(
    0,
    items.findIndex(([k]) => k === v),
  )
  return (
    <div
      className="m-steps"
      role="radiogroup"
      aria-label={label}
      style={{ '--n': items.length, '--at': at / Math.max(1, items.length - 1) } as any}
    >
      {items.map(([k, n], i) => (
        <button key={k} role="radio" aria-checked={v === k} className={cx(i <= at && 'past')} onClick={() => on(k)}>
          <i />
          <span>{n}</span>
        </button>
      ))}
    </div>
  )
}
const Tile = ({
  img,
  name,
  on,
  active,
  hint,
  plus,
}: {
  img?: string
  name: string
  on: () => void
  active?: boolean
  hint?: boolean
  plus?: boolean
}) => (
  <button className={cx('m-tile', active && 'on', hint && 'lookhere')} ref={hint ? showIt : undefined} onClick={on}>
    {img ? <img src={`./fx/${img}.jpg`} alt="" loading="lazy" draggable={false} /> : <span className="none" />}
    {plus && <PlusTag />}
    <span>{name}</span>
  </button>
)

// ---- curve box ----------------------------------------------------------
function CurveBox({ e, on }: { e: Ease; on: (e: Ease) => void }) {
  const W = 260,
    H = 150,
    X = (u: number) => 20 + u * (W - 40),
    Y = (v: number) => H - 30 - v * (H - 60)
  const grab = (a: 0 | 2) => (ev: React.PointerEvent) => {
    ev.stopPropagation()
    const s = (ev.currentTarget as Element).closest('svg')!.getBoundingClientRect()
    drag(ev, (_x, _y, m) => {
      const q = [...e] as Ease
      q[a] = Math.max(0, Math.min(1, (((m.clientX - s.left) / s.width) * W - 20) / (W - 40)))
      q[a + 1] = Math.max(-0.5, Math.min(1.5, (H - 30 - ((m.clientY - s.top) / s.height) * H) / (H - 60)))
      on(q.map(v => Math.round(v * 100) / 100) as Ease)
    })
  }
  return (
    <svg className="m-curve" viewBox={`0 0 ${W} ${H}`}>
      <path className="g" d={`M20 ${Y(0)}H${W - 20}M20 ${Y(1)}H${W - 20}`} />
      <path d={Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${X(i / 40)} ${Y(bezier(e, i / 40))}`).join('')} />
      {([0, 2] as const).map(a => (
        <g key={a}>
          <line x1={X(a ? 1 : 0)} y1={Y(a ? 1 : 0)} x2={X(e[a])} y2={Y(e[a + 1])} />
          <circle cx={X(e[a])} cy={Y(e[a + 1])} r="16" className="hit" onPointerDown={grab(a)} />
          <circle cx={X(e[a])} cy={Y(e[a + 1])} r="6" pointerEvents="none" />
        </g>
      ))}
    </svg>
  )
}
function CurveSheet() {
  const l = useSel(),
    t = useTime(),
    e = l && easeHere(l, t)
  return (
    <Panel title="Curve">
      {e ? (
        <div className="m-two">
          <CurveBox e={e} on={v => setEaseHere(l!.id, v)} />
          <div className="m-ez">
            {Object.entries(EASES).map(([n, v]) => (
              <button
                key={n}
                aria-pressed={v.join() === e.join()}
                onClick={() => {
                  setEaseHere(l!.id, v)
                  endMerge()
                }}
              >
                <svg viewBox="-2 -6 24 32">
                  <path d={Array.from({ length: 21 }, (_, i) => `${i ? 'L' : 'M'}${i} ${20 - bezier(v, i / 20) * 20}`).join('')} />
                </svg>
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="m-note">
          Add at least two keyframes first: move the playhead, tap the diamond, move again and change something. The curve then shapes the
          movement between them.
        </p>
      )}
    </Panel>
  )
}

// ---- transform ----------------------------------------------------------
type TM = 'pos' | 'scale' | 'rot' | 'tilt'
function TransformSheet() {
  const l = useSel(),
    t = useTime(),
    [m, setM] = useState<TM>('pos')
  if (!l) return null
  const cam = l.type === 'camera',
    lt = t - l.start,
    P = (n: string, v: Val, s: string) => setProp({ layer: l.id, group: 'p', name: n }, v, s),
    pos = vec(l.p.pos, lt),
    sc = vec(l.p.scale, lt, [100, 100, 100]),
    rot = num(l.p.rot, lt),
    rx = num(l.p.rotX, lt),
    ry = num(l.p.rotY, lt),
    c = comp(),
    on = keyHere(l, t)
  const pad = (e: React.PointerEvent) => {
    const k = c.w / 330
    drag(e, (dx, dy) => {
      if (m === 'pos') P('pos', [Math.round(pos[0] + dx * k), Math.round(pos[1] + dy * k), pos[2] ?? 0], 'Move')
      else if (m === 'scale') {
        const f = Math.exp((dx - dy) * 0.006)
        P('scale', [Math.round(sc[0] * f * 10) / 10, Math.round(sc[1] * f * 10) / 10, sc[2] ?? 100], 'Scale')
      } else if (m === 'rot') P(cam ? 'roll' : 'rot', Math.round((cam ? num(l.p.roll, lt) : rot) + dx * 0.6), 'Rotate')
      else {
        P('rotY', Math.round(ry + dx * 0.5), 'Tilt')
        P('rotX', Math.round(rx - dy * 0.5), 'Tilt')
      }
    })
  }
  const tilt = () => {
    if (!l.threeD && !cam)
      editLayers('3D', [l.id], x => {
        x.threeD = true
      })
    setM('tilt')
  }
  const can3D = !['audio', 'camera', 'adjust', 'mesh'].includes(l.type)
  const set3D = (v: boolean) => {
    editLayers('3D layer', [l.id], x => {
      x.threeD = v
    })
    if (!v && m === 'tilt') setM('pos')
  }
  const fitTo = (cover: boolean) => {
    const [w, h] = layerSize(get().project, c, l),
      s = ['text', 'shape'].includes(l.type) ? 100 : fitScale(c, w, h, cover)
    P('scale', [s, s, 100], 'Fit')
    P('pos', [c.w / 2, c.h / 2, 0], 'Fit')
    P('rot', 0, 'Fit')
  }
  return (
    <Panel
      title={cam ? 'Camera' : 'Move and transform'}
      right={
        <>
          {can3D && (
            <button
              className={cx('m-3d', l.threeD && 'on')}
              aria-pressed={l.threeD}
              title="Turn 3D on or off"
              onClick={() => set3D(!l.threeD)}
            >
              <Box size={14} />
              3D
            </button>
          )}
          <button aria-label="Reset" onClick={() => fitTo(true)}>
            <RotateCcw size={17} />
          </button>
        </>
      }
    >
      <div className="m-tf">
        <div className="side">
          <button className={cx(on && 'on')} aria-label={on ? 'Remove keyframe' : 'Add keyframe'} onClick={toggleKey}>
            <Diamond size={18} fill={on ? 'currentColor' : 'none'} />
          </button>
          <button aria-label="Curve" onClick={() => open('curve')}>
            <Activity size={18} />
          </button>
          {!cam && (
            <button aria-label="Flip left to right" onClick={() => P('scale', [-sc[0], sc[1], sc[2] ?? 100], 'Flip')}>
              <FlipVertical2 size={18} />
            </button>
          )}
          {!cam && (
            <button aria-label="Flip upside down" onClick={() => P('scale', [sc[0], -sc[1], sc[2] ?? 100], 'Flip')}>
              <FlipHorizontal2 size={18} />
            </button>
          )}
        </div>
        <div className="mid">
          <div className="vals">
            {m === 'pos' ? (
              pos.slice(0, l.threeD || cam ? 3 : 2).map((v, i) => (
                <label key={i}>
                  {'XYZ'[i]}
                  <Num
                    v={v}
                    label={'XYZ'[i]}
                    on={n => {
                      const a = [...pos]
                      a[i] = n
                      P('pos', a, 'Move')
                    }}
                  />
                </label>
              ))
            ) : m === 'scale' ? (
              cam ? (
                <label>
                  Zoom
                  <Num v={num(l.p.zoom, lt)} min={10} label="Zoom" on={n => P('zoom', n, 'Zoom')} />
                </label>
              ) : (
                [0, 1].map(i => (
                  <label key={i}>
                    {['Width', 'Height'][i]}
                    <Num
                      v={sc[i]}
                      unit="%"
                      label={['Width', 'Height'][i]}
                      on={n => {
                        const a = [...sc]
                        a[i] = n
                        P('scale', a, 'Scale')
                      }}
                    />
                  </label>
                ))
              )
            ) : m === 'rot' ? (
              <label>
                Angle
                <Num v={cam ? num(l.p.roll, lt) : rot} unit="°" label="Angle" on={n => P(cam ? 'roll' : 'rot', n, 'Rotate')} />
              </label>
            ) : (
              <>
                <label>
                  Tip
                  <Num v={rx} unit="°" label="Tilt up" on={n => P('rotX', n, 'Tilt')} />
                </label>
                <label>
                  Side
                  <Num v={ry} unit="°" label="Tilt sideways" on={n => P('rotY', n, 'Tilt')} />
                </label>
              </>
            )}
          </div>
          <div
            className="pad"
            onPointerDown={e => {
              if (cam && m === 'scale') {
                const z0 = num(l.p.zoom, lt)
                drag(e, dx => P('zoom', Math.max(50, Math.round(z0 * Math.exp(dx * 0.006))), 'Zoom'))
              } else pad(e)
            }}
          >
            {{ pos: 'Swipe to move', scale: 'Swipe to resize', rot: 'Swipe to rotate', tilt: 'Swipe to tilt in 3D' }[m]}
          </div>
          {!cam && (
            <div className="m-btns">
              <button onClick={() => fitTo(true)}>
                <Maximize size={14} />
                Fill
              </button>
              <button onClick={() => fitTo(false)}>
                <Shrink size={14} />
                Fit
              </button>
            </div>
          )}
        </div>
        <div className="side">
          {(
            [
              ['pos', Move, 'Move'],
              ['scale', Scale3d, 'Scale'],
              ['rot', RotateCw, 'Rotate'],
            ] as [TM, any, string][]
          ).map(([k, I, n]) => (
            <button key={k} className={cx(m === k && 'on')} aria-label={n} aria-pressed={m === k} onClick={() => setM(k)}>
              <I size={18} />
            </button>
          ))}
          {!cam && l.threeD && (
            <button className={cx(m === 'tilt' && 'on')} aria-label="Tilt in 3D" aria-pressed={m === 'tilt'} onClick={tilt}>
              <Move3d size={18} />
            </button>
          )}
        </div>
      </div>
      {cam && rows(l, ['aperture', 'focus'], t)}
    </Panel>
  )
}

// ---- speed --------------------------------------------------------------
function SpeedCurve({ l }: { l: Layer }) {
  const t = useTime(),
    k = l.p.speed.k ?? [],
    W = 340,
    H = 120,
    a = l.in - l.start,
    d = l.out - l.in,
    X = (q: number) => 10 + ((q - a) / d) * (W - 20),
    Y = (v: number) => H / 2 - Math.log10(Math.max(10, Math.min(1000, v)) / 100) * (H / 2 - 12),
    V = (y: number) => Math.round(100 * Math.pow(10, (H / 2 - y) / (H / 2 - 12))),
    P = (q: number) => evalProp(l.p.speed, q) as number,
    lt = t - l.start,
    r: PropRef = { layer: l.id, group: 'p', name: 'speed' },
    near = k.findIndex(x => Math.abs(x.t - lt) < 0.04)
  const grab = (i: number) => (e: React.PointerEvent) => {
    e.stopPropagation()
    const b = (e.currentTarget as Element).closest('svg')!.getBoundingClientRect(),
      s = W / b.width
    set({ time: snapT(k[i].t + l.start) })
    drag(e, (_x, _y, m) => {
      const x = (m.clientX - b.left) * s,
        y = (m.clientY - b.top) * s
      setKeyAt(r, k[i].id, i === 0 || i === k.length - 1 ? k[i].t : a + ((x - 10) / (W - 20)) * d, Math.max(10, Math.min(1000, V(y))))
    })
  }
  return (
    <>
      <svg className="m-speed" viewBox={`0 0 ${W} ${H}`}>
        <path className="g" d={`M10 ${Y(1000)}H${W - 10}M10 ${Y(100)}H${W - 10}M10 ${Y(10)}H${W - 10}`} />
        <text x="12" y={Y(1000) + 11}>
          10x
        </text>
        <text x="12" y={Y(100) - 3}>
          1x
        </text>
        <text x="12" y={Y(10) - 3}>
          0.1x
        </text>
        <path
          d={Array.from(
            { length: 121 },
            (_, i) => `${i ? 'L' : 'M'}${(10 + (i / 120) * (W - 20)).toFixed(1)} ${Y(P(a + (i / 120) * d)).toFixed(1)}`,
          ).join('')}
        />
        {lt >= a && lt <= a + d && <line className="now" x1={X(lt)} x2={X(lt)} y1="4" y2={H - 4} />}
        {k.map((q, i) => (
          <g key={q.id}>
            <circle className="hit" cx={X(q.t)} cy={Y(q.v as number)} r="17" onPointerDown={grab(i)} />
            <circle cx={X(q.t)} cy={Y(q.v as number)} r="5.5" pointerEvents="none" className={cx(i === near && 'on')} />
          </g>
        ))}
      </svg>
      <div className="m-btns">
        <button
          onClick={() =>
            near >= 0
              ? near > 0 &&
                near < k.length - 1 &&
                editLayers('Remove point', [l.id], x => {
                  x.p.speed.k!.splice(near, 1)
                })
              : editLayers('Add point', [l.id], x => {
                  const n = setKey(x.p.speed as Prop, lt, Math.round(P(lt)))
                  n.k!.forEach(q => {
                    q.e ??= LINEAR
                  })
                  x.p.speed = n
                })
          }
        >
          {near >= 0 ? <Trash2 size={14} /> : <Plus size={14} />}
          {near >= 0 ? 'Remove point' : 'Add point here'}
        </button>
        <button onClick={() => applyVelocity([])}>
          <RotateCcw size={14} />
          Back to 1x
        </button>
      </div>
    </>
  )
}
function SpeedSheet() {
  const h = useHint(x => x.use),
    l = useSel(),
    [tab, setTab] = useState(() => useM.getState().sheet?.a ?? (l?.p.speed?.k ? 'curve' : 'normal')),
    beats = useS(s => s.project.comps[s.comp].markers.length)
  if (!l?.p.speed) return null
  const v = num(l.p.speed, 0, 100),
    lg = Math.log10(Math.max(10, Math.abs(v)) / 100)
  return (
    <Panel
      title="Speed"
      tabs={
        <Chips
          v={tab}
          on={setTab}
          items={[
            ['normal', 'Normal'],
            ['curve', 'Curve'],
            ['beat', 'Beat sync'],
          ]}
        />
      }
    >
      {tab === 'normal' && (
        <>
          <div className="m-row2">
            <span>Speed</span>
            <div className="c">
              <input
                type="range"
                aria-label="Speed"
                min={-1}
                max={1}
                step={0.01}
                value={l.p.speed.k ? 0 : lg}
                style={{ '--f': `${(lg + 1) * 50}%`, '--z': '50%' } as any}
                onChange={e => {
                  const n = Math.round(100 * Math.pow(10, +e.target.value))
                  setSpeed(l.id, (v < 0 ? -1 : 1) * (Math.abs(n - 100) < 5 ? 100 : n))
                }}
                onPointerUp={endMerge}
              />
              <b>{(Math.abs(l.p.speed.k ? 100 : v) / 100).toFixed(2)}x</b>
            </div>
          </div>
          <div className="m-btns">
            {[25, 50, 100, 150, 200, 400].map(n => (
              <button
                key={n}
                aria-pressed={!l.p.speed.k && Math.abs(v) === n}
                onClick={() => {
                  setSpeed(l.id, n)
                  endMerge()
                }}
              >
                {n / 100}x
              </button>
            ))}
          </div>
        </>
      )}
      {tab === 'curve' && (
        <>
          {l.p.speed.k ? <SpeedCurve l={l} /> : null}
          <div className="m-strip">
            {VELOCITY.map(q => (
              <button key={q.id} className={cx('m-vel', isHint(h, 'velocity', q.id) && 'lookhere')} onClick={() => applyVelocity(q.pts)}>
                <svg viewBox="0 0 60 32">
                  <path
                    d={(q.pts.length
                      ? q.pts
                      : [
                          [0, 100],
                          [1, 100],
                        ]
                    )
                      .map(([x, y], i, A) => {
                        const X = 2 + x * 56,
                          Y = 30 - Math.min(27, Math.sqrt(y / 520) * 27)
                        if (!i) return `M${X} ${Y}`
                        const x0 = 2 + A[i - 1][0] * 56,
                          y0 = 30 - Math.min(27, Math.sqrt(A[i - 1][1] / 520) * 27),
                          m = (x0 + X) / 2
                        return `C${m} ${y0} ${m} ${Y} ${X} ${Y}`
                      })
                      .join('')}
                  />
                </svg>
                {q.name}
              </button>
            ))}
          </div>
        </>
      )}
      {tab === 'beat' && (
        <>
          <p className="m-note">
            {beats
              ? `${beats} beats are marked. Sync makes the clip fast on each beat and slow in between.`
              : 'Finds the beats in your song and marks them on the timeline.'}
          </p>
          <div className="m-btns lg">
            <button className={cx(!beats && 'pri')} onClick={() => findBeats('beats')}>
              <Music2 size={15} />
              {beats ? 'Find again' : 'Find beats'}
            </button>
            <button onClick={() => findBeats('hits')}>
              <Activity size={15} />
              Strong hits
            </button>
          </div>
          <div className="m-btns lg">
            <button className={cx(!!beats && 'pri')} disabled={!beats} onClick={beatSync}>
              <Zap size={15} />
              Sync speed
            </button>
            <button disabled={!beats} onClick={splitAtBeats}>
              <Scissors size={15} />
              Cut on beats
            </button>
          </div>
        </>
      )}
      {l.type === 'video' && (
        <div className="m-row2 bool">
          <span>Smooth slow motion</span>
          <div className="c">
            <button
              className={cx('m-sw', l.interp === 'flow' && 'on')}
              role="switch"
              aria-checked={l.interp === 'flow'}
              aria-label="Smooth slow motion"
              onClick={() =>
                editLayers('Smooth slow motion', [l.id], x => {
                  x.interp = x.interp === 'flow' ? 'none' : 'flow'
                })
              }
            >
              <i />
            </button>
          </div>
          <span className="m-dia" />
        </div>
      )}
    </Panel>
  )
}

// ---- effects, looks, transitions ----------------------------------------
function EffectsSheet() {
  const l = useSel(),
    h = useHint(x => x.use),
    [tab, setTab] = useState('Presets'),
    cats = CATS.filter(c => c !== 'Transition' && c !== 'Keying'),
    yours = useS(s => s.userPresets)
  useEffect(() => {
    if (h?.group === 'effect') setTab(EFFECTS.find(e => e.type === h.id)?.cat ?? 'Presets')
    if (h?.group === 'preset') setTab('Presets')
  }, [h])
  return (
    <Panel
      tall
      title={l && !['audio', 'camera'].includes(l.type) ? 'Effects on this clip' : 'Effects'}
      right={
        l &&
        l.effects.some(e => !e.tr) && (
          <button className="t" onClick={() => open('fxlist')}>
            Edit
          </button>
        )
      }
      tabs={<Chips v={tab} on={setTab} items={['Presets', ...(yours.length ? ['Yours'] : []), ...cats].map(c => [c, c])} />}
    >
      <div className="m-grid">
        {tab === 'Yours'
          ? yours.map(p => (
              <button
                key={p.id}
                className="m-own"
                onClick={() => {
                  if (!selected().some(l => !['audio', 'null', 'camera'].includes(l.type))) addLayerFor('adjust')
                  applyPreset(p)
                  toast(`Added ${p.name}`)
                }}
              >
                <Sparkles size={20} />
                <span>{p.name}</span>
              </button>
            ))
          : tab === 'Presets'
            ? PRESETS.map(p => (
                <Tile
                  key={p.id}
                  img={'p-' + p.id}
                  plus={p.cat === 'Plus'}
                  name={p.name}
                  hint={isHint(h, 'preset', p.id)}
                  on={() => {
                    if (p.cat === 'Plus' && locked('animation', p.name, 'p-' + p.id)) return
                    if (!selected().some(l => !['audio', 'null', 'camera'].includes(l.type))) addLayerFor('adjust')
                    applyPreset(p)
                    toast(`Added ${p.name}`)
                  }}
                />
              ))
            : EFFECTS.filter(e => e.cat === tab).map(e => (
                <Tile
                  key={e.type}
                  img={e.type}
                  plus={e.cat === 'Plus'}
                  name={e.name}
                  hint={isHint(h, 'effect', e.type)}
                  on={() => {
                    const r = addFx(e.type)
                    if (r) open('fx', { a: r.l, id: r.e })
                  }}
                />
              ))}
      </div>
    </Panel>
  )
}
/** Presets that make a clip arrive, leave or keep moving. Trying another one takes the last one off again. */
const MOVES = PRESETS.filter(p => ['Moves', 'Shakes', 'Plus'].includes(p.cat)).map(p => ({
  p,
  kind: p.fx.every(f => f.from === 'out') ? 'out' : p.fx.some(f => f.k && f.from !== 'frac') ? 'in' : 'loop',
}))
function AnimSheet() {
  const l = useSel(),
    [tab, setTab] = useState(() => useM.getState().sheet?.a ?? (get().sel.length && selected()[0]?.type === 'text' ? 'type' : 'in')),
    last = useRef<Record<string, { id: string; fx: string[] }>>({}),
    [on, setOn] = useState<Record<string, string>>({})
  if (!l) return null
  const off = () => {
    const w = last.current[tab]
    if (w)
      editLayers('Remove animation', [l.id], x => {
        x.effects = x.effects.filter(e => !w.fx.includes(e.id))
      })
    delete last.current[tab]
    setOn(o => ({ ...o, [tab]: '' }))
  }
  const put = (p: (typeof PRESETS)[number]) => {
    if (p.cat === 'Plus' && locked('animation', p.name, 'p-' + p.id)) return
    off()
    const had = new Set(selected()[0]?.effects.map(e => e.id))
    applyPreset(p)
    last.current[tab] = {
      id: p.id,
      fx:
        selected()[0]
          ?.effects.filter(e => !had.has(e.id))
          .map(e => e.id) ?? [],
    }
    setOn(o => ({ ...o, [tab]: p.id }))
    // show it once
    const from = tab === 'out' ? Math.max(l.in, l.out - 1.1) : l.in
    set({ time: snapT(from) })
    if (!get().playing) preview.toggle()
    setTimeout(() => {
      if (get().playing && useM.getState().sheet?.n === 'anim') preview.pause()
    }, 1200)
  }
  return (
    <Panel
      title="Animation"
      tabs={
        <Chips
          v={tab}
          on={setTab}
          items={[...(l.text ? ([['type', 'Letters']] as [string, string][]) : []), ['in', 'In'], ['out', 'Out'], ['loop', 'Loop']]}
        />
      }
    >
      {tab === 'type' && l.text ? (
        <Letters l={l} />
      ) : (
        <div className="m-grid">
          <Tile name="None" active={!on[tab]} on={off} />
          {MOVES.filter(m => m.kind === tab).map(({ p }) => (
            <Tile key={p.id} img={'p-' + p.id} plus={p.cat === 'Plus'} name={p.name} active={on[tab] === p.id} on={() => put(p)} />
          ))}
        </div>
      )}
    </Panel>
  )
}
/** The picture a project shows up with. */
function CoverSheet() {
  const c = useS(s => s.project.comps[s.comp]),
    [busy, setBusy] = useState(false)
  const use = async () => {
    setBusy(true)
    try {
      const pic = await shot(320)
      if (!pic) return toast('Nothing to see here yet')
      editComp('Cover', k => {
        k.cover = { t: get().time, pic }
      })
      toast('That’s your cover now')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Panel title="Cover">
      <div className="m-cov">
        {c.cover ? <img src={c.cover.pic} alt="Your cover" /> : <span className="none" />}
        <div>
          <p className="m-note">Swipe the timeline to the frame you like. It’s the picture your project shows up with.</p>
          <div className="m-btns">
            <button className="pri" disabled={busy} onClick={() => void use()}>
              Use this frame
            </button>
            <button onClick={() => void exportStill('jpeg')}>
              <ImageDown size={15} />
              Save as a picture
            </button>
            {c.cover && (
              <button
                onClick={() =>
                  editComp('Cover', k => {
                    delete k.cover
                  })
                }
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
    </Panel>
  )
}
function FxSheet({ lid, eid }: { lid: string; eid: string }) {
  const l = useS(s => s.project.comps[s.comp].layers.find(l => l.id === lid)),
    t = useTime(),
    e = l?.effects.find(e => e.id === eid),
    d = e && FX[e.type]
  if (!l || !e || !d) return null
  return (
    <Panel
      title={d.name}
      back={() => open('fxlist')}
      right={
        <button
          aria-label="Delete effect"
          onClick={() => {
            editLayers('Delete effect', [lid], x => {
              x.effects = x.effects.filter(q => q.id !== eid)
            })
            useM.setState({ sheet: { n: 'fxlist' } })
          }}
        >
          <Trash2 size={17} />
        </button>
      }
    >
      {d.cat === 'Plus' && <NotShown />}
      {d.hint && <p className="m-note">{d.hint}</p>}
      {['grade', 'hslx', 'curves', 'wheels'].includes(e.type) && fxOf(l, e.type)?.id === e.id ? (
        <ColorTool kind={e.type as ColorKind} l={l} t={t} one={oneFx} phone />
      ) : (
        d.params.map((q: Param) => (
          <Row
            key={q.id}
            l={l}
            t={t}
            r={{ layer: lid, group: 'fx', item: eid, name: q.id }}
            name={q.name}
            p={e.p[q.id] ?? { v: q.def as Val }}
            q={q}
          />
        ))
      )}
    </Panel>
  )
}
function FxList() {
  const l = useSel()
  if (!l) return null
  const list = l.effects.filter(e => !e.tr)
  return (
    <Panel
      title="Effects on this clip"
      right={
        <button className="t" onClick={() => open('effects')}>
          Add
        </button>
      }
    >
      {!list.length && <p className="m-note">No effects yet.</p>}
      {list.map(e => (
        <div key={e.id} className={cx('m-item', !e.on && 'off')}>
          <button className="n" onClick={() => open('fx', { a: l.id, id: e.id })}>
            <b>fx</b>
            {FX[e.type]?.name}
          </button>
          <button
            className={cx('m-sw', e.on && 'on')}
            role="switch"
            aria-checked={e.on}
            aria-label={`${FX[e.type]?.name} on`}
            onClick={() =>
              editFx(l.id, e.id, 'Toggle effect', x => {
                x.on = !x.on
              })
            }
          >
            <i />
          </button>
          <button
            aria-label="Delete"
            onClick={() =>
              editLayers('Delete effect', [l.id], x => {
                x.effects = x.effects.filter(q => q.id !== e.id)
              })
            }
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
      {list.length > 0 && !['adjust'].includes(l.type) && (
        <div className="m-row2 bool">
          <span>Motion blur</span>
          <div className="c">
            <button
              className={cx('m-sw', l.motionBlur && 'on')}
              role="switch"
              aria-checked={l.motionBlur}
              aria-label="Motion blur"
              onClick={() =>
                editLayers('Motion blur', [l.id], x => {
                  x.motionBlur = !x.motionBlur
                })
              }
            >
              <i />
            </button>
          </div>
          <span className="m-dia" />
        </div>
      )}
      {list.length > 0 && (
        <div className="m-btns lg">
          <button
            onClick={() =>
              useAsk.setState({
                q: {
                  title: 'Save these effects',
                  value: 'My preset',
                  ok: 'Save',
                  run: n => {
                    void savePresets([...get().userPresets, presetFrom(JSON.parse(JSON.stringify(l)), n)])
                    toast(`Saved. Find “${n}” under Effects, Yours.`)
                  },
                },
              })
            }
          >
            Save as my preset
          </button>
        </div>
      )}
    </Panel>
  )
}
const cur = (l: Layer | undefined, type: string) => l?.effects.find(e => e.type === type && !e.tr)
const COLOR_NAMES: [ColorKind, string][] = [['look', 'Filters'], ...COLOR_TABS]
/** Filters, adjustments, single colors, curves and wheels, for whatever is picked, or for the whole video when nothing is. */
function ColorSheet({ first }: { first: ColorKind }) {
  const sel = useSel(),
    t = useTime(),
    [tab, setTab] = useState(first),
    whole = useS(s =>
      s.project.comps[s.comp].layers.find(
        l => l.type === 'adjust' && l.effects.length === 1 && l.effects[0].type === tab && l.in <= t && l.out > t,
      ),
    ),
    l = sel && !['audio', 'null', 'camera'].includes(sel.type) ? sel : whole,
    e = fxOf(l, tab)
  return (
    <Panel
      title="Color"
      tabs={<Chips v={tab} on={k => setTab(k as ColorKind)} items={COLOR_NAMES} />}
      right={
        <>
          {e && l && sel && (
            <button className="t" onClick={() => colorsToAll(l)}>
              Use on all
            </button>
          )}
          {e && (
            <button aria-label="Reset" onClick={() => resetColor(l, tab)}>
              <RotateCcw size={17} />
            </button>
          )}
        </>
      }
    >
      <ColorTool kind={tab} l={l} t={t} one={oneFx} phone />
    </Panel>
  )
}
function TransitionSheet({ a, b }: { a: string; b: string }) {
  const c = useS(s => s.project.comps[s.comp]),
    A = c.layers.find(l => l.id === a),
    B = c.layers.find(l => l.id === b),
    id = B?.effects.find(e => e.tr === 'in')?.trId ?? A?.effects.find(e => e.tr === 'out')?.trId,
    tr = TRANSITIONS.find(t => t.id === id),
    [d, setD] = useState(0.3),
    h = useHint(x => x.use)
  if (!A || !B) return null
  const play = () => {
    set({ time: snapT(Math.max(0, B.in - 0.6)) })
    if (!get().playing) preview.toggle()
    setTimeout(() => {
      if (get().playing && useM.getState().sheet?.n === 'transition') {
        preview.pause()
        set({ time: snapT(B.in) })
      }
    }, 1400)
  }
  return (
    <Panel
      title="Transition"
      right={
        tr && (
          <button
            className="t"
            onClick={() => {
              const m = mains()
              for (let i = 1; i < m.length; i++) setTransition(m[i - 1].id, m[i].id, tr, d)
              toast('Added to every cut')
            }}
          >
            Use on all
          </button>
        )
      }
    >
      {tr && (
        <div className="m-row2">
          <span>Length</span>
          <div className="c">
            <Slider
              v={d}
              min={0.1}
              max={1.5}
              step={0.05}
              label="Length"
              on={v => {
                setD(v)
                setTransition(a, b, tr, v)
              }}
            />
            <b>{d.toFixed(2)}s</b>
          </div>
        </div>
      )}
      <div className="m-grid sm">
        <Tile name="None" active={!tr} on={() => setTransition(a, b, null)} />
        {TRANSITIONS.map(t => (
          <Tile
            key={t.id}
            img={t.id}
            plus={t.plus}
            name={t.name}
            active={t.id === id}
            hint={isHint(h, 'transition', t.id)}
            on={() => {
              if (t.plus && locked('transition', t.name, t.id)) return
              const n = t.plus ? t.dur : d
              setD(n)
              setTransition(a, b, t, n)
              endMerge()
              play()
            }}
          />
        ))}
      </div>
    </Panel>
  )
}

// ---- text and shapes ----------------------------------------------------
/** What an overlay can do, a text can too. */
const MORE: [string, any, string][] = [
  ['Effects', Sparkles, 'effects'],
  ['Filters', Palette, 'filters'],
  ['Adjust', SlidersHorizontal, 'adjust'],
  ['Moves', Play, 'anim'],
  ['Place and size', Move, 'transform'],
  ['Opacity and blend', Blend, 'blend'],
  ['Mask', SquareDashed, 'mask'],
  ['Order', Layers, 'order'],
]
/** How the letters, words or lines of a text come and go. */
function Letters({ l }: { l: Layer }) {
  const d = l.text!,
    put = (o: Partial<TextDoc>, k = '') =>
      editLayers(
        'Text',
        [l.id],
        x => {
          Object.assign(x.text!, o)
        },
        k,
      )
  return (
    <>
      {(['In', 'Out'] as const).map(s => {
        const k = s === 'In' ? 'animIn' : 'animOut',
          q = s === 'In' ? 'animInDur' : 'animOutDur'
        return (
          <div key={s}>
            <div className="m-row2">
              <span>{s === 'In' ? 'Appear' : 'Disappear'}</span>
              <div className="c">
                <Slider v={d[q]} min={0.1} max={3} step={0.05} label={`${s} length`} on={v => put({ [q]: v }, q)} />
                <b>{d[q].toFixed(2)}s</b>
              </div>
            </div>
            <div className="m-strip">
              {TEXT_ANIMS.map(a => (
                <button
                  key={a}
                  className="m-pill"
                  aria-pressed={d[k] === a}
                  onClick={() => {
                    if (PLUS_ANIMS.includes(a) && locked('text animation', a, animPic(a))) return
                    put({ [k]: a })
                    if (a !== 'None') {
                      set({ time: snapT(s === 'In' ? l.in : Math.max(l.in, l.out - d[q] - 0.1)) })
                      if (!get().playing) preview.toggle()
                      setTimeout(() => get().playing && preview.pause(), d[q] * 1000 + 500)
                    }
                  }}
                >
                  {a}
                  {PLUS_ANIMS.includes(a) && <PlusTag />}
                </button>
              ))}
            </div>
          </div>
        )
      })}
      <div className="m-btns">
        {(
          [
            ['char', 'By letter'],
            ['word', 'By word'],
            ['line', 'By line'],
          ] as const
        ).map(([k, n]) => (
          <button key={k} aria-pressed={d.animBy === k} onClick={() => put({ animBy: k })}>
            {n}
          </button>
        ))}
      </div>
    </>
  )
}
function TextSheet({ fresh }: { fresh?: boolean }) {
  const l = useSel(),
    t = useTime(),
    fonts = useS(s => s.fonts),
    [tab, setTab] = useState(() => useM.getState().sheet?.a ?? 'type'),
    ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (fresh && !get().sel.some(i => comp().layers.find(l => l.id === i)?.type === 'text')) addLayerFor('text', {}, {})
    void usedFonts()
  }, [])
  useEffect(() => {
    if (fresh && l?.type === 'text' && ta.current && document.activeElement !== ta.current && l.text!.text === 'Your text') {
      ta.current.focus()
      ta.current.select()
    }
  }, [l?.id])
  if (!l?.text) return null
  const d = l.text,
    put = (o: any, k = '') => {
      editLayers(
        'Text',
        [l.id],
        x => {
          if (o.text !== undefined && x.text!.marks) x.text!.marks = moveMarks(x.text!.marks, x.text!.text, o.text)
          Object.assign(x.text!, o)
        },
        k,
      )
      if (o.font || o.weight || o.italic !== undefined) void loadFont(o.font ?? d.font, o.weight ?? d.weight, o.italic ?? d.italic)
    }
  const looks: [string, string, () => void][] = [
    ['Plain', 'pl', () => style([1, 1, 1], 0)],
    ['Outline', 'ol', () => style([1, 1, 1], 6, [0, 0, 0])],
    ['Pop', 'po', () => style([1, 0.9, 0.2], 8, [0, 0, 0])],
    ['Hot', 'ho', () => style([1, 0.42, 0.27], 0, undefined, 'dglow')],
    ['Neon', 'ne', () => style([0.45, 1, 0.95], 0, undefined, 'dglow')],
    ['Shadow', 'sh', () => style([1, 1, 1], 0, undefined, 'shadow')],
  ]
  const style = (fill: number[], w: number, stroke?: number[], fx?: string) => {
    editLayers('Text style', [l.id], x => {
      x.p.fill = { v: fill }
      x.p.strokeW = { v: w }
      if (stroke) x.p.stroke = { v: stroke }
      x.effects = x.effects.filter(e => !['dglow', 'shadow'].includes(e.type))
    })
    if (fx) {
      const r = addFx(fx)!
      if (fx === 'dglow')
        editFx(l.id, r.e, 'Text style', e => {
          e.p.tint = { v: fill }
          e.p.exp = { v: 0.7 }
          e.p.r = { v: 80 }
        })
      set({ fx: null })
    }
  }
  return (
    <Panel
      tall
      title="Text"
      tabs={
        <Chips
          v={tab}
          on={setTab}
          items={[
            ['type', 'Text'],
            ['looks', 'Looks'],
            ['font', 'Font'],
            ['style', 'Style'],
            ['anim', 'Animation'],
            ['more', 'More'],
          ]}
        />
      }
    >
      {tab === 'more' && (
        <div className="m-also">
          {MORE.map(([n, I, to]) => (
            <button key={n} onClick={() => open(to)}>
              <I size={20} strokeWidth={1.8} />
              {n}
            </button>
          ))}
        </div>
      )}
      {tab === 'type' && (
        <>
          <textarea
            ref={ta}
            id="textbox"
            rows={2}
            value={d.text}
            aria-label="Text"
            onChange={e => put({ text: e.target.value }, 'text' + l.id)}
          />
          <WordColors l={l} box={ta} />
          <AllCaptions l={l} />
          <div className="m-btns">
            {(['left', 'center', 'right'] as const).map(a => (
              <button key={a} aria-pressed={d.align === a} onClick={() => put({ align: a })}>
                {a[0].toUpperCase() + a.slice(1)}
              </button>
            ))}
            <button aria-pressed={d.caps} onClick={() => put({ caps: !d.caps })}>
              ALL CAPS
            </button>
          </div>
          {rows(l, ['size'], t)}
        </>
      )}
      {tab === 'looks' && <TextPresetGrid layerId={l.id} />}
      {tab === 'font' && (
        <>
          <div className="m-btns">
            <button onClick={addFontFile}>
              <Plus size={14} />
              Add a font
            </button>
            <button aria-pressed={d.weight >= 700} onClick={() => put({ weight: d.weight >= 700 ? 400 : 800 })}>
              <b>Bold</b>
            </button>
            <button aria-pressed={d.italic} onClick={() => put({ italic: !d.italic })}>
              <i>Italic</i>
            </button>
          </div>
          <div className="m-fonts">
            {[...new Set([...fonts, ...FONTS])].map(f => (
              <button key={f} aria-pressed={d.font === f} style={{ fontFamily: `"${f}"` }} onClick={() => put({ font: f })}>
                {f}
              </button>
            ))}
          </div>
        </>
      )}
      {tab === 'style' && (
        <>
          <div className="m-strip">
            {looks.map(([n, k, f]) => (
              <button key={n} className="m-look" onClick={f}>
                <b className={k}>Aa</b>
                {n}
              </button>
            ))}
          </div>
          {rows(l, ['fill', 'stroke', 'strokeW', 'track', 'lead'], t)}
          <div className="m-row2 bool">
            <span>Box behind</span>
            <div className="c">
              <button
                className={cx('m-sw', d.plate && 'on')}
                role="switch"
                aria-checked={!!d.plate}
                aria-label="Box behind the text"
                onClick={() => put({ plate: d.plate ? null : { c: [0, 0, 0], o: 65 } })}
              >
                <i />
              </button>
            </div>
            <span className="m-dia" />
          </div>
          {d.plate && (
            <div className="m-row2">
              <span>Box color</span>
              <div className="c">
                <Color v={d.plate.c} label="Box color" on={c => put({ plate: { ...d.plate!, c } }, 'plate')} />
                <Slider
                  v={d.plate.o}
                  min={5}
                  max={100}
                  label="How solid the box is"
                  on={o => put({ plate: { ...d.plate!, o } }, 'plate')}
                />
                <b>{Math.round(d.plate.o)}%</b>
              </div>
            </div>
          )}
        </>
      )}
      {tab === 'anim' && <Letters l={l} />}
    </Panel>
  )
}
const SP: Record<string, string> = {
  Rectangle: 'M4 6H28V26H4Z',
  Ellipse: 'M16 4A12 12 0 1 1 15.9 4Z',
  Triangle: 'M16 4L29 27H3Z',
  Polygon: 'M16 3L27 9.5V22.5L16 29L5 22.5V9.5Z',
  Star: 'M16 3L20 12L29.5 13L22 19.5L24.5 29L16 24L7.5 29L10 19.5L2.5 13L12 12Z',
  Heart: 'M16 28C4 19 3 14 3 11C3 4 12 3 16 9C20 3 29 4 29 11C29 14 28 19 16 28Z',
  Arrow: 'M3 12H18V5L29 16L18 27V20H3Z',
  Line: 'M3 15H29V17H3Z',
  Ring: 'M16 3A13 13 0 1 1 15.9 3ZM16 9A7 7 0 1 0 16.1 9Z',
  Cross: 'M12 3H20V12H29V20H20V29H12V20H3V12H12Z',
  Bolt: 'M19 2L6 18H14L12 30L26 13H17Z',
  Speech: 'M3 4H29V21H14L9 28V21H3Z',
}
function ShapesSheet() {
  return (
    <Panel title="Shapes">
      <div className="m-shapes">
        {SHAPES.filter(s => s !== 'Path').map(s => (
          <button
            key={s}
            aria-label={s}
            onClick={() => {
              addLayerFor('shape', { shape: { kind: s }, name: s }, s === 'Line' ? { strokeW: { v: 12 } } : {})
              open('shape')
            }}
          >
            <svg viewBox="0 0 32 32">
              <path d={SP[s]} fillRule="evenodd" />
            </svg>
          </button>
        ))}
      </div>
    </Panel>
  )
}
function ShapeSheet() {
  const l = useSel(),
    t = useTime()
  return l ? (
    <Panel title={l.name || 'Shape'}>
      {rows(l, ['fill', 'fillOp', 'stroke', 'strokeW', 'w', 'h', 'round', 'points', 'inner', 'trimA', 'trimB'], t)}
    </Panel>
  ) : null
}

function SolidSheet() {
  const l = useSel(),
    t = useTime()
  return l?.mesh ? (
    <Panel title={l.name}>
      <SolidEdit l={l} />
      {rows(l, ['fill', 'shade', 'shine'], t)}
    </Panel>
  ) : null
}

// ---- small sheets -------------------------------------------------------
function VolumeSheet() {
  const l = useSel(),
    t = useTime()
  return l ? (
    <Panel title="Volume">
      {l.p.volume && (
        <Row
          l={l}
          t={t}
          r={{ layer: l.id, group: 'p', name: 'volume' }}
          name="Volume"
          p={l.p.volume}
          q={{ kind: 'num', min: 0, max: 200, unit: '%' }}
        />
      )}
      {(['fadeIn', 'fadeOut'] as const).map(
        n =>
          l.p[n] && (
            <div key={n} className="m-row2">
              <span>{PROP_NAMES[n]}</span>
              <div className="c">
                <Slider
                  v={num(l.p[n], 0)}
                  min={0}
                  max={Math.min(5, l.out - l.in)}
                  step={0.05}
                  label={PROP_NAMES[n]}
                  on={v => setProp({ layer: l.id, group: 'p', name: n }, v)}
                />
                <b>{num(l.p[n], 0).toFixed(2)}s</b>
              </div>
            </div>
          ),
      )}
    </Panel>
  ) : null
}
function MaskSheet() {
  const l = useSel(),
    t = useTime(),
    m = l?.masks[0]
  useEffect(() => {
    if (m) set({ mask: m.id })
    return () => set({ mask: null })
  }, [m?.id])
  if (!l) return null
  const put = (k: 'rect' | 'ellipse') => {
    editLayers('Mask', [l.id], x => {
      x.masks = []
    })
    addMask(l, maskShape(l, k))
    editLayers('Mask', [l.id], x => {
      x.masks = x.masks.slice(-1)
    })
  }
  return (
    <Panel title="Mask">
      <div className="m-btns lg">
        <button
          aria-pressed={!m}
          onClick={() =>
            editLayers('Remove mask', [l.id], x => {
              x.masks = []
            })
          }
        >
          None
        </button>
        <button onClick={() => put('rect')}>Rectangle</button>
        <button onClick={() => put('ellipse')}>Circle</button>
      </div>
      {m && (
        <>
          <p className="m-note">On the picture, drag with one finger to move the mask and pinch to resize it.</p>
          {(['feather', 'expand', 'opacity'] as const).map(n => (
            <Row
              key={n}
              l={l}
              t={t}
              r={{ layer: l.id, group: 'mask', item: m.id, name: n }}
              name={n === 'expand' ? 'Grow' : PROP_NAMES[n]}
              p={m.p[n]}
              q={{ kind: 'num', min: n === 'expand' ? -300 : 0, max: n === 'opacity' ? 100 : 300, unit: n === 'opacity' ? '%' : '' }}
            />
          ))}
          <div className="m-row2 bool">
            <span>Flip inside out</span>
            <div className="c">
              <button
                className={cx('m-sw', m.inverted && 'on')}
                role="switch"
                aria-checked={m.inverted}
                aria-label="Flip inside out"
                onClick={() =>
                  editMask(l.id, m.id, 'Invert mask', x => {
                    x.inverted = !x.inverted
                  })
                }
              >
                <i />
              </button>
            </div>
            <span className="m-dia" />
          </div>
        </>
      )}
    </Panel>
  )
}
function ChromaSheet() {
  const l = useSel(),
    t = useTime(),
    e = cur(l, 'chroma')
  useEffect(() => {
    if (!e && l) oneFx('chroma', {})
  }, [])
  return l && e ? (
    <Panel
      title="Green screen"
      right={
        <button
          className="t"
          onClick={() => {
            dropFx('chroma')
            close()
          }}
        >
          Remove
        </button>
      }
    >
      {FX.chroma.params.map(q => (
        <Row key={q.id} l={l} t={t} r={{ layer: l.id, group: 'fx', item: e.id, name: q.id }} name={q.name} p={e.p[q.id]} q={q} />
      ))}
    </Panel>
  ) : null
}
function BlendSheet() {
  const l = useSel(),
    t = useTime()
  return l ? (
    <Panel title="Blend">
      {rows(l, ['opacity'], t)}
      <div className="m-wrap">
        {BLENDS.map(([k, n]) => (
          <button
            key={k}
            className="m-pill"
            aria-pressed={l.blend === k}
            onClick={() =>
              editLayers('Blend', [l.id], x => {
                x.blend = k as BlendMode
              })
            }
          >
            {n}
          </button>
        ))}
      </div>
    </Panel>
  ) : null
}
function OrderSheet() {
  const l = useSel(),
    c = useS(s => s.project.comps[s.comp]),
    vis = c.layers.filter(x => x.type !== 'audio' && x.type !== 'camera' && !x.main)
  if (!l) return null
  const mv = (d: number) =>
      editComp('Reorder', k => {
        const v = k.layers.filter(x => x.type !== 'audio' && x.type !== 'camera' && !x.main),
          i = v.findIndex(x => x.id === l.id),
          o = v[i + d]
        if (!o) return
        const a = k.layers.findIndex(x => x.id === l.id),
          [q] = k.layers.splice(a, 1),
          b = k.layers.findIndex(x => x.id === o.id)
        k.layers.splice(d < 0 ? b : b + 1, 0, q)
      }),
    i = vis.findIndex(x => x.id === l.id)
  return (
    <Panel title="Layer order">
      <div className="m-btns lg">
        <button disabled={i <= 0} onClick={() => mv(-1)}>
          <ArrowUp size={15} />
          Forward
        </button>
        <button disabled={i >= vis.length - 1} onClick={() => mv(1)}>
          <ArrowDown size={15} />
          Backward
        </button>
      </div>
      {vis.map(x => (
        <button key={x.id} className={cx('m-item', x.id === l.id && 'on')} onClick={() => set({ sel: [x.id] })}>
          <span className="n">{label(x, FX)}</span>
        </button>
      ))}
      <p className="m-note">Things at the top of this list sit in front. Main clips are always behind.</p>
    </Panel>
  )
}
export function FormatForm({
  v,
  on,
}: {
  v: { w: number; h: number; fps: number; bg: number[] }
  on: (o: Partial<{ w: number; h: number; fps: number; bg: [number, number, number] }>) => void
}) {
  const short = Math.min(v.w, v.h),
    even = (x: number) => Math.round(x / 2) * 2,
    dim = (a: number, b: number, s: number) => (a >= b ? { h: s, w: even((s * a) / b) } : { w: s, h: even((s * b) / a) })
  const orig = clipShape(get().project),
    match = !!orig && !SIZES.some(([, , a, b]) => Math.abs(a / b - orig[0] / orig[1]) < 0.01)
  return (
    <>
      <div className="m-ratios">
        {SIZES.map(([n, d, a, b]) => (
          <button key={n} aria-pressed={Math.abs(a / b - v.w / v.h) < 0.01} onClick={() => on(dim(a, b, short))}>
            <i style={{ aspectRatio: `${a}/${b}`, [a > b ? 'width' : 'height']: 30 }} />
            <b>{n}</b>
            <small>{d}</small>
          </button>
        ))}
        {match && (
          <button aria-pressed={Math.abs(orig[0] / orig[1] - v.w / v.h) < 0.01} onClick={() => on(dim(orig[0], orig[1], short))}>
            <i style={{ aspectRatio: `${orig[0]}/${orig[1]}`, [orig[0] > orig[1] ? 'width' : 'height']: 30 }} />
            <b>Clip</b>
            <small>Match your video</small>
          </button>
        )}
      </div>
      <div className="m-row2 st">
        <span>Resolution</span>
        <Steps label="Resolution" v={short} items={[720, 1080].map(s => [s, `${s}p`])} on={s => on(dim(v.w, v.h, s))} />
      </div>
      <div className="m-row2 st">
        <span>Frame rate</span>
        <Steps label="Frame rate" v={v.fps} items={RATES.map(f => [f, String(f)])} on={fps => on({ fps })} />
      </div>
      <div className="m-row2 color">
        <span>Background</span>
        <div className="c">
          {[
            [0, 0, 0],
            [1, 1, 1],
          ].map(b => (
            <button
              key={b[0]}
              className="m-bg"
              aria-label={b[0] ? 'White' : 'Black'}
              aria-pressed={v.bg.join() === b.join()}
              style={{ background: b[0] ? '#fff' : '#000' }}
              onClick={() => on({ bg: b as [number, number, number] })}
            />
          ))}
          <Color v={v.bg} label="Other color" on={b => on({ bg: b as [number, number, number] })} />
        </div>
      </div>
    </>
  )
}
function FormatSheet() {
  const c = useS(s => s.project.comps[s.comp])
  return (
    <Panel title="Format">
      <FormatForm v={c} on={o => editComp('Format', (k, p) => resizeComp(k, o, p), 'format')} />
    </Panel>
  )
}
function SoundSheet() {
  const all = useS(s => s.project.assets),
    snd = Object.values(all).filter(a => a.kind === 'audio'),
    from = (accept: string) =>
      pick('sound', accept).then(ok => {
        if (ok) close()
      })
  return (
    <Panel title="Sound">
      <div className="m-btns lg col">
        <button className="pri" onClick={() => from('audio/*,.mp3,.m4a,.wav,.ogg,.flac')}>
          <Music2 size={16} />
          Song from this device
        </button>
        <button onClick={() => from('video/*')}>
          <Film size={16} />
          Sound from a video
        </button>
      </div>
      {snd.map(a => (
        <button
          key={a.id}
          className="m-item"
          onClick={() => {
            void import('./ops').then(o => o.addSound(a.id))
            close()
          }}
        >
          <Music2 size={16} />
          <span className="n">{a.name}</span>
          <Plus size={16} />
        </button>
      ))}
      <p className="m-note">After adding a song, tap it and choose Beats to mark every beat.</p>
    </Panel>
  )
}
function MissingSheet() {
  const a = useS(s => s.project.assets),
    list = Object.values(a).filter(a => !available(a))
  return (
    <Panel title="Missing clips">
      {list.length ? (
        list.map(a => (
          <button key={a.id} className="m-item" onClick={() => relink(a.id)}>
            <span className="n">{a.name}</span>Find
          </button>
        ))
      ) : (
        <p className="m-note">Everything is here.</p>
      )}
    </Panel>
  )
}

// ---- export -------------------------------------------------------------
/** Photo projects save a picture; everything else exports a video. */
function ExportSheet() {
  return comp().photo ? <PhotoExportSheet /> : <VideoExportSheet />
}
function PhotoExportSheet() {
  const c = comp(),
    [kind, setKind] = useState<StillKind>('jpeg')
  return (
    <Panel title="Save photo">
      <div className="m-row2">
        <span>Format</span>
        <div className="c">
          <div className="m-seg">
            {(['jpeg', 'png'] as StillKind[]).map(k => (
              <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                {k === 'jpeg' ? 'JPG' : 'PNG'}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="m-note">
        {c.w} × {c.h}. {kind === 'jpeg' ? 'JPG is smaller and works everywhere.' : 'PNG keeps every detail and see-through areas.'} No
        watermark.
      </p>
      <div className="m-btns lg">
        <button
          className="pri"
          onClick={() => {
            void exportStill(kind).then(close)
          }}
        >
          <ImageDown size={16} />
          Save photo
        </button>
      </div>
    </Panel>
  )
}
function VideoExportSheet() {
  const { c, h, fps, q, W, H, mbps, len, end, mb, put } = useOut(),
    who = useAcc(s => s.me),
    x = useExport(220),
    off = !c.layers.length,
    all: [number, number] = [0, c.dur],
    res = x.res,
    f = useFormat(c, all, x),
    film = res ? res.mime === 'video/mp4' : f.fmt === 'video'
  if (x.st)
    return (
      <section className="m-sheet m-exp" aria-label="Export">
        <canvas ref={x.cv} />
        <h2>{res ? (film ? 'Your video is ready' : 'Your file is ready') : 'Exporting'}</h2>
        <div className="pbar">
          <i style={{ width: `${(x.st.d / x.st.n) * 100}%` }} />
        </div>
        {res ? (
          <>
            <p>
              {res.uri || res.path
                ? whereTo(res)
                : x.can
                  ? film
                    ? 'Tap Save or share, then Save Video to put it in your photos.'
                    : 'Tap Save or share to keep it.'
                  : 'Tap Download to keep it.'}
              {!!res.left?.length && ` These clips couldn’t be found, so they aren’t in it: ${res.left.join(', ')}.`}
            </p>
            <div className="m-btns lg">
              {(x.can || res.uri) && (
                <button className="pri" onClick={x.share}>
                  <Share2 size={16} />
                  {res.uri ? 'Share' : 'Save or share'}
                </button>
              )}
              {res.blob && (
                <button className={cx(!x.can && 'pri')} onClick={() => download(res.name, res.blob!)}>
                  <Download size={16} />
                  Download
                </button>
              )}
              {res.path && <button onClick={() => desktop!.reveal(res.path!)}>Show in folder</button>}
              <button onClick={close}>Done</button>
            </div>
          </>
        ) : (
          <>
            <p>{x.wait}</p>
            <p className="m-note">Keep the app open and the screen on until it finishes.</p>
            <div className="m-btns lg">
              <button onClick={x.cancel}>Cancel</button>
            </div>
          </>
        )}
      </section>
    )
  if (f.fmt !== 'video')
    return (
      <Panel title="Export">
        <FormatPick v={f.fmt} on={f.pick} />
        <p className="m-note">{f.about}</p>
        {f.rows.map(r => (
          <div className="m-row2 st" key={r.name}>
            <span>{r.name}</span>
            <Steps label={r.name} v={r.v} items={r.opts} on={r.on} />
          </div>
        ))}
        {f.info && <p className="m-note">{f.info}</p>}
        <div className="m-btns lg">
          <button className="pri" disabled={off} onClick={f.go}>
            <Download size={16} />
            {f.label}
          </button>
          <button onClick={() => f.keep({ h, fps: fps === c.fps ? 0 : fps, q })}>Save as my default</button>
        </div>
      </Panel>
    )
  return (
    <Panel title="Export">
      <FormatPick v={f.fmt} on={f.pick} />
      <div className="m-quick">
        {QUICK.map(t => (
          <button key={t} disabled={off} onClick={() => void x.start(quick(c.id, c, all, end, t))}>
            <b>{t}</b>
            <span>One tap</span>
          </button>
        ))}
      </div>
      {!isTall(c) && (
        <p className="m-note">For those, your edit sits in the middle of a phone-shaped video with a blurred copy behind it.</p>
      )}
      <div className="m-row2 st">
        <span>Resolution</span>
        <Steps label="Resolution" v={h} items={HEIGHTS.map(s => [s, `${s}p`])} on={h => put({ h })} />
      </div>
      <div className="m-row2 st">
        <span>Frame rate</span>
        <Steps label="Frame rate" v={fps} items={RATES.map(f => [f, String(f)])} on={fps => put({ fps })} />
      </div>
      <div className="m-row2 st">
        <span>Quality</span>
        <Steps label="Quality" v={q} items={QUALITY.map((n, i) => [i, n])} on={q => put({ q })} />
      </div>
      <div className="m-row2 bool">
        <span>“Made with EditApp” ending{who ? ', +3 AI credits a day' : ''}</span>
        <div className="c">
          <button
            className={cx('m-sw', end && 'on')}
            role="switch"
            aria-checked={end}
            aria-label="Made with EditApp ending"
            onClick={() => change({ ending: !end })}
          >
            <i />
          </button>
        </div>
        <span />
      </div>
      <p className="m-note">
        {W} × {H}, {len.toFixed(1)} s, about {mb} MB. No watermark.
      </p>
      <div className="m-btns lg">
        <button
          className="pri"
          disabled={off}
          onClick={() => void x.start({ comp: c.id, height: h, fps, mbps, range: all, samples: 12, ending: end })}
        >
          <Download size={16} />
          Export video
        </button>
        <button onClick={() => f.keep({ h, fps: fps === c.fps ? 0 : fps, q })}>Save as my default</button>
      </div>
    </Panel>
  )
}

export function Sheets() {
  const s = useM(m => m.sheet),
    id = useS(x => x.sel[0])
  if (!s) return null
  switch (s.n) {
    case 'transform':
      return <TransformSheet key={id} />
    case 'speed':
      return <SpeedSheet key={id} />
    case 'curve':
      return <CurveSheet />
    case 'anim':
      return <AnimSheet key={id} />
    case 'cover':
      return <CoverSheet />
    case 'effects':
      return <EffectsSheet />
    case 'fx':
      return <FxSheet lid={s.a!} eid={s.id!} />
    case 'fxlist':
      return <FxList />
    case 'filters':
      return <ColorSheet key="look" first="look" />
    case 'adjust':
      return <ColorSheet key="grade" first="grade" />
    case 'transition':
      return <TransitionSheet a={s.a!} b={s.b!} />
    case 'text':
      return <TextSheet />
    case 'newtext':
      return <TextSheet fresh />
    case 'shapes':
      return <ShapesSheet />
    case 'shape':
      return <ShapeSheet />
    case 'cam':
      return (
        <Panel title="Camera">
          <CamBar />
        </Panel>
      )
    case 'solid':
      return <SolidSheet key={id} />
    case 'volume':
      return <VolumeSheet />
    case 'mask':
      return <MaskSheet />
    case 'chroma':
      return <ChromaSheet />
    case 'blend':
      return <BlendSheet />
    case 'order':
      return <OrderSheet />
    case 'format':
      return <FormatSheet />
    case 'sound':
      return <SoundSheet />
    case 'missing':
      return <MissingSheet />
    case 'export':
      return <ExportSheet />
  }
  return null
}
