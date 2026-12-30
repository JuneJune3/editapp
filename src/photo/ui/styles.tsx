import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { BevelFx, Blend, BlendIf, GlowFx, GradFx, GradKind, If4, Layer, PatternRef, Styles, StrokeFx } from '../types'
import { act, doc, edit, open, pset, quiet, revert, seal, type Dlg } from '../store'
import { patch } from '../doc'
import { CONTOURS } from '../paint'
import { GRADIENTS } from '../presets/gradients'
import { Win } from './dialogs'
import { Angle, BlendSel, Check, cx, drag, GradChip, LazyPic, Row, Seg, Sel, Sw, usePhone } from './kit'
import { askGrad } from './adjusts'
import { FX } from './menus'
import { patPic, StyleGrid } from './pics'
import { PATTERNS } from '../presets/patterns'
import { own } from '../patterns'

const K0: [number, number, number] = [0, 0, 0],
  W0: [number, number, number] = [1, 1, 1]
/** What each effect starts with. */
const FX0: Record<string, () => any> = {
  shadow: () => ({
    on: true,
    blend: 'multiply',
    op: 60,
    c: K0,
    angle: 120,
    global: true,
    dist: 8,
    spread: 0,
    size: 12,
    noise: 0,
    knock: true,
  }),
  innerShadow: () => ({ on: true, blend: 'multiply', op: 50, c: K0, angle: 120, global: true, dist: 6, spread: 0, size: 8, noise: 0 }),
  outerGlow: () => ({
    on: true,
    blend: 'screen',
    op: 75,
    c: [1, 0.95, 0.7],
    tech: 'softer',
    spread: 0,
    size: 24,
    range: 50,
    jitter: 0,
    noise: 0,
  }),
  innerGlow: () => ({
    on: true,
    blend: 'screen',
    op: 70,
    c: [1, 0.95, 0.7],
    tech: 'softer',
    src: 'edge',
    spread: 0,
    size: 16,
    range: 50,
    jitter: 0,
    noise: 0,
  }),
  bevel: () => ({
    on: true,
    style: 'inner',
    tech: 'smooth',
    depth: 100,
    up: true,
    size: 8,
    soften: 0,
    angle: 120,
    global: true,
    alt: 30,
    hiBlend: 'screen',
    hi: W0,
    hiOp: 70,
    loBlend: 'multiply',
    lo: K0,
    loOp: 60,
  }),
  satin: () => ({ on: true, blend: 'multiply', op: 50, c: K0, angle: 19, dist: 11, size: 14, invert: true, contour: CONTOURS[3][1] }),
  color: () => ({ on: true, blend: 'normal', op: 100, c: [1, 0.42, 0.27] }),
  gradient: () => ({
    on: true,
    blend: 'normal',
    op: 100,
    grad: GRADIENTS[1].items[0],
    kind: 'linear',
    angle: 90,
    scale: 100,
    reverse: false,
    align: true,
  }),
  pattern: () => ({ on: true, blend: 'normal', op: 100, pat: { id: PATTERNS[0].id, scale: 100 }, link: true }),
  stroke: () => ({ on: true, blend: 'normal', op: 100, size: 4, pos: 'outside', fill: 'color', c: K0 }),
}
const MULTI = ['shadow', 'innerShadow', 'color', 'gradient', 'stroke'],
  KINDS: [GradKind, string][] = [
    ['linear', 'Linear'],
    ['radial', 'Radial'],
    ['angle', 'Angle'],
    ['reflected', 'Reflected'],
    ['diamond', 'Diamond'],
  ]
export const PatPick = ({ v, on }: { v: PatternRef; on: (p: PatternRef) => void }) => {
  const all = [...own.list, ...PATTERNS]
  return (
    <>
      <div className="ppats">
        {all.map(p => (
          <button key={p.id} title={p.name} aria-label={p.name} aria-pressed={v.id === p.id} onClick={() => on({ ...v, id: p.id })}>
            <LazyPic k={'pat-' + p.id} make={() => patPic(p.id)} />
          </button>
        ))}
      </div>
      <Row name="Scale" v={v.scale} on={s => on({ ...v, scale: s })} min={5} max={1000} unit="%" curve />
    </>
  )
}
const ContourSel = ({ v, on, name = 'Contour' }: { v: any; on: (v: any) => void; name?: string }) => (
  <Sel
    name={name}
    v={Math.max(
      0,
      CONTOURS.findIndex(c => JSON.stringify(c[1]) === JSON.stringify(v ?? CONTOURS[0][1])),
    )}
    on={i => on(i ? CONTOURS[i][1] : undefined)}
    opts={CONTOURS.map((c, i) => [i, c[0]])}
  />
)
/** Two split handles at each end: Alt+drag (or drag the outer half) pulls a handle apart for a soft fade. */
function IfBar({ v, on, name }: { v: If4; on: (v: If4) => void; name: string }) {
  const pin = (i: number) => (
    <i
      key={i}
      className={i < 2 ? 'lo' : 'hi'}
      style={{ left: v[i] / 2.55 + '%' }}
      onPointerDown={e => {
        const el = e.currentTarget.parentElement!,
          j = i ^ 1,
          joined = v[i] === v[j],
          split = e.altKey || !joined
        drag(
          e,
          (_x, _y, ev) => {
            const b = el.getBoundingClientRect(),
              x = Math.round(Math.max(0, Math.min(255, ((ev.clientX - b.left) / b.width) * 255))),
              n = [...v] as If4
            if (split || ev.altKey) {
              n[i] = x
              if (i === 0) n[0] = Math.min(x, v[1])
              if (i === 1) n[1] = Math.max(x, v[0])
              if (i === 2) n[2] = Math.min(x, v[3])
              if (i === 3) n[3] = Math.max(x, v[2])
            } else n[i] = n[j] = x
            on(n)
          },
          seal,
        )
      }}
    />
  )
  return (
    <div className="pif">
      <span>
        {name}
        <em>
          {v[0] === v[1] ? v[0] : `${v[0]} / ${v[1]}`} – {v[2] === v[3] ? v[2] : `${v[2]} / ${v[3]}`}
        </em>
      </span>
      <div>{[0, 1, 2, 3].map(pin)}</div>
    </div>
  )
}
function Blending({ l, set }: { l: Layer; set: (v: Partial<Layer>) => void }) {
  const [c, setC] = useState<'gray' | 'r' | 'g' | 'b'>('gray'),
    F: If4 = [0, 0, 255, 255],
    b = l.blendIf ?? {},
    q = b[c] ?? { self: F, under: F },
    [soft, setSoft] = useState(false),
    put = (v: typeof q) => {
      const n: BlendIf = { ...b, [c]: v }
      set({ blendIf: Object.values(n).every(x => !x || [x.self, x.under].every(y => y.join() === F.join())) ? undefined : n })
    },
    spread = (v: If4): If4 => (soft ? v : v)
  return (
    <>
      <h4 className="ph4">General Blending</h4>
      <BlendSel name="Blend Mode" v={l.blend} group={l.kind === 'group'} on={v => set({ blend: v })} />
      <Row name="Opacity" v={l.op} on={v => set({ op: v })} min={0} max={100} unit="%" />
      <h4 className="ph4">Advanced Blending</h4>
      <Row name="Fill Opacity" v={l.fill} on={v => set({ fill: v })} min={0} max={100} unit="%" />
      <div className="prow">
        <span className="plb">Channels</span>
        {(['r', 'g', 'b'] as const).map(k => (
          <Check key={k} name={k.toUpperCase()} v={!l.off?.[k]} on={v => set({ off: { ...l.off, [k]: !v } })} />
        ))}
      </div>
      <h4 className="ph4">Blend If</h4>
      <Sel
        name="Channel"
        v={c}
        on={setC}
        opts={[
          ['gray', 'Gray'],
          ['r', 'Red'],
          ['g', 'Green'],
          ['b', 'Blue'],
        ]}
      />
      <IfBar name="This Layer" v={q.self} on={v => put({ ...q, self: spread(v) })} />
      <IfBar name="Underlying Layer" v={q.under} on={v => put({ ...q, under: spread(v) })} />
      <button
        className="b2 lite"
        onClick={() => {
          const s = (v: If4): If4 => {
            const a = Math.min(v[0], v[1]),
              z = Math.max(v[2], v[3]),
              k = Math.round((z - a) * 0.25)
            return v[0] === v[1] && v[2] === v[3]
              ? [a, a > 0 ? Math.min(255, a + k) : a, z < 255 ? Math.max(0, z - k) : z, z]
              : [v[1], v[1], v[2], v[2]]
          }
          setSoft(!soft)
          put({ self: s(q.self), under: s(q.under) })
        }}
      >
        Soften or join the handles
      </button>
      <p className="note">
        Hide this layer where it, or what’s under it, is too dark or too light. Alt+drag splits a handle for a smooth fade.
      </p>
    </>
  )
}
export function StyleDialog({ d }: { d: Dlg }) {
  const l0 = useMemo(() => act()!, []),
    [l, setL] = useState<Layer>(l0),
    [tab, setTab] = useState<string>(d.tab ?? 'blend'),
    [i, setI] = useState(0),
    [on, setOn] = useState(true),
    phone = usePhone(),
    id = l0.id,
    light0 = useMemo(() => doc().light, [])
  const show_ = (n: Layer, vis = on) => {
    setL(n)
    void import('../store').then(s => {
      const o = open()!
      s.show(
        patch(o.hist[o.at].doc, id, q =>
          vis ? { ...q, fx: n.fx, op: n.op, fill: n.fill, blend: n.blend, blendIf: n.blendIf, off: n.off } : q,
        ),
      )
    })
  }
  // opening an effect that isn't there yet switches it on
  const pickTab = (k: string, i = 0) => {
    setTab(k)
    setI(i)
    const f = l.fx as any
    if (k !== 'blend' && k !== 'presets' && !(MULTI.includes(k) ? f?.[k]?.length : f?.[k]))
      show_({ ...l, fx: { ...(l.fx ?? { on: true }), on: true, [k]: MULTI.includes(k) ? [FX0[k]()] : FX0[k]() } })
  }
  useMemo(() => {
    if (d.tab && d.tab !== 'blend' && d.tab !== 'presets') setTimeout(() => pickTab(d.tab))
  }, [])
  const fx = (l.fx ?? { on: true }) as any as Styles & Record<string, any>,
    multi = MULTI.includes(tab),
    e = tab === 'blend' || tab === 'presets' ? null : multi ? (fx[tab]?.[i] ?? fx[tab]?.[0]) : fx[tab],
    set = (v: object) => {
      const n = { ...e, ...v }
      show_({
        ...l,
        fx: { ...fx, on: true, [tab]: multi ? fx[tab].map((x: any, k: number) => (k === Math.min(i, fx[tab].length - 1) ? n : x)) : n },
      })
    }
  const end = (ok: boolean) => {
    pset({ dlg: null })
    if (ok)
      edit('Layer Style', x =>
        patch(open()!.hist[open()!.at].doc === x ? x : open()!.hist[open()!.at].doc, id, q => ({
          ...q,
          fx: l.fx,
          op: l.op,
          fill: l.fill,
          blend: l.blend,
          blendIf: l.blendIf,
          off: l.off,
        })),
      )
    else {
      quiet(d => ({ ...d, light: light0 }))
      revert()
    }
  }
  const gl = doc().light,
    light = (v: number) => {
      set({ angle: v })
      if (e.global) void import('../store').then(s => s.quiet(d => ({ ...d, light: { ...d.light, angle: v } })))
    },
    B = (n = 'Blend Mode') => <BlendSel name={n} v={e.blend} on={v => set({ blend: v })} />,
    OP = <Row name="Opacity" v={e?.op ?? 0} on={v => set({ op: v })} min={0} max={100} unit="%" />,
    C = (k = 'c', n = 'Color') => (
      <div className="prow">
        <span className="plb">{n}</span>
        <Sw c={e[k]} on={c => set({ [k]: c })} />
      </div>
    ),
    N = (k: string, n: string, a: number, b: number, u = 'px', cv = b > 100) => (
      <Row name={n} v={e[k]} on={v => set({ [k]: v })} min={a} max={b} unit={u} curve={cv} />
    )
  // drag on the picture itself to move a shadow, a gradient or a pattern
  const grab = useRef<(e: { x: number; y: number }) => any>(() => undefined)
  grab.current = (p: { x: number; y: number }) => {
    if (!e || !['shadow', 'innerShadow', 'gradient', 'pattern'].includes(tab)) return undefined
    if (tab === 'shadow' || tab === 'innerShadow') {
      const a = ((e.global ? gl.angle : e.angle) * Math.PI) / 180,
        vx = -Math.cos(a) * e.dist,
        vy = Math.sin(a) * e.dist
      return {
        move(q: { x: number; y: number }) {
          const x = vx + q.x - p.x,
            y = vy + q.y - p.y,
            angle = Math.round((Math.atan2(y, -x) * 180) / Math.PI)
          set({ angle, dist: Math.min(500, Math.round(Math.hypot(x, y))) })
          if (e.global) quiet(d => ({ ...d, light: { ...d.light, angle } }))
        },
        up() {},
      }
    }
    const o = tab === 'pattern' ? e.pat : e,
      x0 = o.x ?? 0,
      y0 = o.y ?? 0
    return {
      move(q: { x: number; y: number }) {
        const v = { x: Math.round(x0 + q.x - p.x), y: Math.round(y0 + q.y - p.y) }
        set(tab === 'pattern' ? { pat: { ...e.pat, ...v } } : v)
      },
      up() {},
    }
  }
  useEffect(() => {
    pset(s => ({ dlg: s.dlg && { ...s.dlg, dragAt: (p: any) => grab.current(p) } }))
  }, [])
  const ANG = (
      <>
        <Angle v={e?.global ? gl.angle : (e?.angle ?? 0)} on={light} />
        <Check name="Use Global Light" v={e?.global} on={v => set({ global: v })} />
      </>
    ),
    G = (x: GradFx | StrokeFx) => (
      <>
        <div className="prow">
          <span className="plb">Gradient</span>
          <GradChip
            g={x.grad ?? GRADIENTS[1].items[0]}
            w={150}
            on={() => askGrad(x.grad ?? GRADIENTS[1].items[0], g => set({ grad: g }))}
          />
        </div>
        <Check name="Reverse" v={!!x.reverse} on={v => set({ reverse: v })} />
        <Sel name="Style" v={x.kind ?? 'linear'} on={v => set({ kind: v })} opts={KINDS} />
        <Angle v={x.angle ?? 90} on={v => set({ angle: v })} />
        <Row name="Scale" v={x.scale ?? 100} on={v => set({ scale: v })} min={10} max={150} unit="%" />
      </>
    )
  const list = (
    <nav className="pfxl">
      <button aria-current={tab === 'presets'} onClick={() => setTab('presets')}>
        Styles
      </button>
      <button aria-current={tab === 'blend'} onClick={() => setTab('blend')}>
        Blending Options
      </button>
      {FX.flatMap(([k, n]) => {
        const xs: any[] = MULTI.includes(k) ? (fx[k]?.length ? fx[k] : [null]) : [fx[k] ?? null]
        return xs.map((x, q) => (
          <div key={k + q} className={cx(tab === k && (q === i || xs.length === 1) && 'on')}>
            <input
              type="checkbox"
              aria-label={n}
              checked={!!x?.on}
              onChange={ev => {
                if (!x) return pickTab(k)
                show_({
                  ...l,
                  fx: {
                    ...fx,
                    on: true,
                    [k]: MULTI.includes(k)
                      ? xs.map((y, z) => (z === q ? { ...y, on: ev.target.checked } : y))
                      : { ...x, on: ev.target.checked },
                  },
                })
              }}
            />
            <button onClick={() => pickTab(k, q)}>{n}</button>
            {MULTI.includes(k) && (
              <button
                className="ib"
                title={`Another ${n}`}
                aria-label={`Another ${n}`}
                onClick={() => {
                  show_({ ...l, fx: { ...fx, on: true, [k]: [...(x ? xs : []), x ? { ...x } : FX0[k]()] } })
                  setTab(k)
                  setI(x ? xs.length : 0)
                }}
              >
                <Plus size={12} />
              </button>
            )}
          </div>
        ))
      })}
    </nav>
  )
  return (
    <Win
      title="Layer Style"
      w={620}
      close={() => end(false)}
      ok={() => end(true)}
      foot={
        <Check
          name="Preview"
          v={on}
          on={v => {
            setOn(v)
            show_(l, v)
          }}
        />
      }
    >
      <div className={cx('pfx', phone && 'one')}>
        {phone ? (
          <div className="pchips">
            {[['presets', 'Styles'], ['blend', 'Blending'], ...FX].map(([k, n]) => (
              <button
                key={k}
                className={cx((fx as any)[k] && (MULTI.includes(k) ? fx[k].some((x: any) => x.on) : fx[k].on) && 'has')}
                aria-pressed={tab === k}
                onClick={() => (k === 'blend' || k === 'presets' ? setTab(k) : pickTab(k))}
              >
                {n}
              </button>
            ))}
          </div>
        ) : (
          list
        )}
        <div className="pfxb">
          {tab === 'presets' && <StyleGrid on={s => show_({ ...l, fx: structuredClone(s) })} />}
          {tab === 'blend' && <Blending l={l} set={v => show_({ ...l, ...v })} />}
          {e && (
            <h4 className="ph4">
              {FX.find(f => f[0] === tab)![1]}
              {phone && <Check name="" v={e.on} on={v => set({ on: v })} />}
              {multi && fx[tab].length > 1 && (
                <button
                  className="ib"
                  aria-label="Remove this effect"
                  onClick={() => {
                    show_({ ...l, fx: { ...fx, [tab]: fx[tab].filter((_: any, k: number) => k !== i) } })
                    setI(0)
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </h4>
          )}
          {e && (tab === 'shadow' || tab === 'innerShadow') && (
            <>
              {B()}
              {C()}
              {OP}
              {ANG}
              {N('dist', 'Distance', 0, 500)}
              {N('spread', tab === 'shadow' ? 'Spread' : 'Choke', 0, 100, '%', false)}
              {N('size', 'Size', 0, 250)}
              <ContourSel v={e.contour} on={v => set({ contour: v })} />
              {N('noise', 'Noise', 0, 100, '%', false)}
              {tab === 'shadow' && <Check name="Layer Knocks Out Drop Shadow" v={e.knock !== false} on={v => set({ knock: v })} />}
            </>
          )}
          {e && (tab === 'outerGlow' || tab === 'innerGlow') && (
            <Glow e={e} set={set} inner={tab === 'innerGlow'} B={B()} OP={OP} C={C()} />
          )}
          {e && tab === 'bevel' && <Bevel e={e} set={set} ANG={ANG} gl={gl} C={C} />}
          {e && tab === 'satin' && (
            <>
              {B()}
              {C()}
              {OP}
              <Angle v={e.angle} on={v => set({ angle: v })} />
              {N('dist', 'Distance', 1, 250)}
              {N('size', 'Size', 0, 250)}
              <ContourSel v={e.contour} on={v => set({ contour: v })} />
              <Check name="Invert" v={e.invert} on={v => set({ invert: v })} />
            </>
          )}
          {e && tab === 'color' && (
            <>
              {B()}
              {C()}
              {OP}
            </>
          )}
          {e && tab === 'gradient' && (
            <>
              {B()}
              {OP}
              {G(e)}
              <Check name="Align with Layer" v={e.align} on={v => set({ align: v })} />
            </>
          )}
          {e && tab === 'pattern' && (
            <>
              {B()}
              {OP}
              <PatPick v={e.pat} on={p => set({ pat: p })} />
              <Check name="Link with Layer" v={e.link} on={v => set({ link: v })} />
            </>
          )}
          {e && tab === 'stroke' && (
            <>
              {N('size', 'Size', 1, 250)}
              <Seg
                v={e.pos}
                on={v => set({ pos: v })}
                opts={[
                  ['outside', 'Outside'],
                  ['inside', 'Inside'],
                  ['center', 'Center'],
                ]}
                title="Position"
              />
              {B()}
              {OP}
              <Seg
                v={e.fill}
                on={v =>
                  set({
                    fill: v,
                    ...(v === 'pattern' && !e.pat
                      ? { pat: { id: PATTERNS[0].id, scale: 100 } }
                      : v === 'gradient' && !e.grad
                        ? { grad: GRADIENTS[1].items[0] }
                        : {}),
                  })
                }
                opts={[
                  ['color', 'Color'],
                  ['gradient', 'Gradient'],
                  ['pattern', 'Pattern'],
                ]}
                title="Fill type"
              />
              {e.fill === 'color' ? C() : e.fill === 'gradient' ? G(e) : <PatPick v={e.pat} on={p => set({ pat: p })} />}
            </>
          )}
        </div>
      </div>
    </Win>
  )
}
const Glow = ({ e, set, inner, B, OP, C }: { e: GlowFx; set: (v: object) => void; inner: boolean; B: any; OP: any; C: any }) => (
  <>
    {B}
    {OP}
    <Row name="Noise" v={e.noise} on={v => set({ noise: v })} min={0} max={100} unit="%" />
    <Seg
      v={e.grad ? 'g' : 'c'}
      on={k => set({ grad: k === 'g' ? GRADIENTS[1].items[0] : undefined })}
      opts={[
        ['c', 'Color'],
        ['g', 'Gradient'],
      ]}
      title="Glow color"
    />
    {e.grad ? (
      <div className="prow">
        <span className="plb">Gradient</span>
        <GradChip g={e.grad} w={150} on={() => askGrad(e.grad!, g => set({ grad: g }))} />
      </div>
    ) : (
      C
    )}
    <Sel
      name="Technique"
      v={e.tech}
      on={v => set({ tech: v })}
      opts={[
        ['softer', 'Softer'],
        ['precise', 'Precise'],
      ]}
    />
    {inner && (
      <Seg
        v={e.src ?? 'edge'}
        on={v => set({ src: v })}
        opts={[
          ['center', 'Center'],
          ['edge', 'Edge'],
        ]}
        title="Source"
      />
    )}
    <Row name={inner ? 'Choke' : 'Spread'} v={e.spread} on={v => set({ spread: v })} min={0} max={100} unit="%" />
    <Row name="Size" v={e.size} on={v => set({ size: v })} min={0} max={250} unit="px" curve />
    <ContourSel v={e.contour} on={v => set({ contour: v })} />
    <Row name="Range" v={e.range} on={v => set({ range: v })} min={1} max={100} unit="%" />
    {e.grad && <Row name="Jitter" v={e.jitter} on={v => set({ jitter: v })} min={0} max={100} unit="%" />}
  </>
)
const Bevel = ({
  e,
  set,
  ANG,
  gl,
  C,
}: {
  e: BevelFx
  set: (v: object) => void
  ANG: any
  gl: { alt: number }
  C: (k: string, n: string) => any
}) => (
  <>
    <Sel
      name="Style"
      v={e.style}
      on={v => set({ style: v })}
      opts={[
        ['outer', 'Outer Bevel'],
        ['inner', 'Inner Bevel'],
        ['emboss', 'Emboss'],
        ['pillow', 'Pillow Emboss'],
        ['stroke', 'Stroke Emboss'],
      ]}
    />
    <Sel
      name="Technique"
      v={e.tech}
      on={v => set({ tech: v })}
      opts={[
        ['smooth', 'Smooth'],
        ['hard', 'Chisel Hard'],
        ['soft', 'Chisel Soft'],
      ]}
    />
    <Row name="Depth" v={e.depth} on={v => set({ depth: v })} min={1} max={1000} unit="%" curve />
    <Seg
      v={e.up ? 'u' : 'd'}
      on={v => set({ up: v === 'u' })}
      opts={[
        ['u', 'Up'],
        ['d', 'Down'],
      ]}
      title="Direction"
    />
    <Row name="Size" v={e.size} on={v => set({ size: v })} min={0} max={250} unit="px" curve />
    <Row name="Soften" v={e.soften} on={v => set({ soften: v })} min={0} max={16} unit="px" />
    <h4 className="ph4">Shading</h4>
    {ANG}
    <Row
      name="Altitude"
      v={e.global ? gl.alt : e.alt}
      on={v => {
        set({ alt: v })
        if (e.global) void import('../store').then(s => s.quiet(d => ({ ...d, light: { ...d.light, alt: v } })))
      }}
      min={0}
      max={90}
      unit="°"
    />
    <ContourSel name="Gloss Contour" v={e.gloss} on={v => set({ gloss: v })} />
    <BlendSel name="Highlight Mode" v={e.hiBlend} on={(v: Blend) => set({ hiBlend: v })} />
    {C('hi', 'Highlight Color')}
    <Row name="Opacity" v={e.hiOp} on={v => set({ hiOp: v })} min={0} max={100} unit="%" />
    <BlendSel name="Shadow Mode" v={e.loBlend} on={(v: Blend) => set({ loBlend: v })} />
    {C('lo', 'Shadow Color')}
    <Row name="Opacity" v={e.loOp} on={v => set({ loOp: v })} min={0} max={100} unit="%" />
    <h4 className="ph4">Shape and Texture</h4>
    <ContourSel v={e.contour} on={v => set({ contour: v })} />
    <Check
      name="Texture"
      v={!!e.texture}
      on={v => set({ texture: v ? { id: PATTERNS[0].id, scale: 100, depth: 100, invert: false } : undefined })}
    />
    {e.texture && (
      <>
        <PatPick v={e.texture} on={p => set({ texture: { ...e.texture!, ...p } })} />
        <Row
          name="Texture Depth"
          v={e.texture.depth}
          on={v => set({ texture: { ...e.texture!, depth: v } })}
          min={-1000}
          max={1000}
          unit="%"
        />
        <Check name="Invert" v={e.texture.invert} on={v => set({ texture: { ...e.texture!, invert: v } })} />
      </>
    )}
  </>
)
