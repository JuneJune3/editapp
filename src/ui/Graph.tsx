import { bezier, animated, EASES, evalProp } from '../core/anim'
import type { Ease, Val } from '../core/types'
import { FX } from '../core/effects'
import { meta } from '../core/factory'
import { cx, drag, popup } from './bits'
import { comp, easeKeys, get, layer, propOf, seek, set, setEase, setKeyAt, snapT, useS } from './store'
import { useTime } from './playback'
import { keyMenu } from './Timeline'

const COL = ['#ff7a59', '#53c98f', '#6aa5ff']
/** Value-over-time editor for the active property. Handles are the ease between neighbouring keyframes. */
export function Graph({ w, h }: { w: number; h: number }) {
  const act = useS(s => s.active),
    c = useS(s => s.project.comps[s.comp]),
    pps = useS(s => s.pps),
    scroll = useS(s => s.scroll),
    keys = useS(s => s.keys),
    sel0 = useS(s => s.sel[0])
  useTime()
  const ref = act ?? { layer: sel0 ?? '', group: 'p' as const, name: 'speed' },
    l = c.layers.find(x => x.id === ref.layer),
    p = l && propOf(l, ref)
  const H = h - 34
  if (!l || !animated(p) || typeof p.k[0].v === 'boolean' || typeof p.k[0].v === 'string')
    return (
      <div className="graph none" style={{ width: w }}>
        <p className="note">Pick an animated property on the left to see its curve.</p>
      </div>
    )
  const color =
    (ref.group === 'p' && ['fill', 'stroke'].includes(ref.name)) ||
    (ref.group === 'fx' && FX[l.effects.find(e => e.id === ref.item)!.type].params.find(q => q.id === ref.name)?.kind === 'color')
  const m = ref.group === 'p' ? meta(ref.name) : null,
    all = p.k.map(k => (Array.isArray(k.v) ? k.v : [k.v as number])),
    dims = Math.min(
      3,
      Math.max(1, ref.group === 'p' && !l.threeD && l.type !== 'camera' && m?.kind === 'vec' && !m.dims ? 2 : all[0].length),
    ),
    uni = dims > 1 && ref.name === 'scale' && all.every(v => Math.abs(v[0] - v[1]) < 0.05) ? 1 : dims
  let lo = Infinity,
    hi = -Infinity
  for (let i = 0; i < p.k.length; i++) {
    for (let d = 0; d < uni; d++) {
      const v = all[i][d]
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
      const n = p.k[i + 1]
      if (n && !p.k[i].hold)
        for (let u = 1; u < 12; u++) {
          const q = v + (all[i + 1][d] - v) * bezier(p.k[i].e, u / 12)
          lo = Math.min(lo, q)
          hi = Math.max(hi, q)
        }
    }
  }
  if (hi - lo < 1e-3) {
    const k = Math.max(1, Math.abs(hi) * 0.2)
    hi += k
    lo -= k
  }
  const pad = (hi - lo) * 0.14
  hi += pad
  lo -= pad
  const X = (t: number) => (t + l.start) * pps - scroll,
    Y = (v: number) => 10 + (1 - (v - lo) / (hi - lo)) * (H - 20),
    V = (y: number) => lo + (1 - (y - 10) / (H - 20)) * (hi - lo)
  const paths = Array.from({ length: uni }, (_, d) => {
    let s = `M0 ${Y(all[0][d])}L${X(p.k[0].t)} ${Y(all[0][d])}`
    for (let i = 0; i < p.k.length - 1; i++) {
      const a = p.k[i],
        b = p.k[i + 1],
        x0 = X(a.t),
        x1 = X(b.t)
      if (a.hold) {
        s += `H${x1}V${Y(all[i + 1][d])}`
        continue
      }
      const n = Math.max(8, Math.min(80, Math.round((x1 - x0) / 5)))
      for (let j = 1; j <= n; j++)
        s += `L${(x0 + ((x1 - x0) * j) / n).toFixed(1)} ${Y(all[i][d] + (all[i + 1][d] - all[i][d]) * bezier(a.e, j / n)).toFixed(1)}`
    }
    return s + `H${w}`
  })
  const grid = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 5),
    dec = hi - lo > 40 ? 0 : hi - lo > 4 ? 1 : 2
  const keyDown = (i: number, d: number) => (e: React.PointerEvent) => {
    if (e.button) return
    e.stopPropagation()
    const k = p.k[i],
      v0 = k.v
    set({ keys: e.shiftKey ? [...new Set([...get().keys, k.id])] : [k.id], sel: [l.id] })
    const y0 = Y(all[i][d])
    drag(
      e,
      (dx, dy, ev) => {
        const t = ev.shiftKey && Math.abs(dy) > Math.abs(dx) ? k.t : snapT(k.t + l.start + dx / pps) - l.start,
          nv = ev.shiftKey && Math.abs(dx) >= Math.abs(dy) ? all[i][d] : Math.round(V(y0 + dy) * 100) / 100
        let v: Val = nv
        if (Array.isArray(v0)) {
          const q = [...v0]
          q[d] = nv
          if (uni < dims) q[1] = nv
          v = q
        }
        setKeyAt(ref, k.id, t, color ? k.v : v)
      },
      mv => {
        if (!mv) seek(k.t + l.start)
      },
    )
  }
  const handles = p.k.flatMap((k, i) => {
    const n = p.k[i + 1]
    if (!n || k.hold || !(keys.includes(k.id) || keys.includes(n.id) || p.k.length < 4)) return []
    let d = 0
    for (let q = 1; q < uni; q++) if (Math.abs(all[i + 1][q] - all[i][q]) > Math.abs(all[i + 1][d] - all[i][d])) d = q
    const x0 = X(k.t),
      x1 = X(n.t),
      y0 = Y(all[i][d]),
      y1 = Y(all[i + 1][d]),
      flat = Math.abs(y1 - y0) < 1,
      S = flat ? -(H / 4) : y1 - y0
    const mk = (a: 0 | 2) => {
      const hx = x0 + (x1 - x0) * k.e[a],
        hy = y0 + S * k.e[a + 1],
        ax = a ? x1 : x0,
        ay = a ? y0 + S : y0
      return (
        <g key={k.id + a}>
          <line x1={ax} y1={a ? (flat ? y1 : ay) : ay} x2={hx} y2={hy} />
          <circle
            cx={hx}
            cy={hy}
            r={5}
            onPointerDown={e => {
              e.stopPropagation()
              const b = (e.currentTarget.ownerSVGElement as SVGElement).getBoundingClientRect()
              drag(e, (_x, _y, ev) => {
                const q = [...k.e] as Ease
                q[a] = Math.max(0, Math.min(1, (ev.clientX - b.left - x0) / (x1 - x0)))
                q[a + 1] = Math.max(-2, Math.min(3, (ev.clientY - b.top - y0) / S))
                if (ev.shiftKey) q[a + 1] = a ? 1 : 0
                setEase(ref, k.id, q.map(z => Math.round(z * 1000) / 1000) as Ease)
              })
            }}
          />
        </g>
      )
    }
    return [mk(0), mk(2)]
  })
  const sel = keys.filter(k => p.k.some(x => x.id === k))
  return (
    <div className="graph" style={{ width: w }}>
      <svg
        width={w}
        height={H}
        onPointerDown={() => set({ keys: [] })}
        onDoubleClick={e => {
          const b = e.currentTarget.getBoundingClientRect(),
            t = (e.clientX - b.left + scroll) / pps
          seek(t)
          void import('./store').then(s => {
            const lt = get().time - l.start
            if (!p.k.some(k => Math.abs(k.t - lt) < 1e-3)) s.setProp(ref, evalProp(p, lt), 'Add keyframe')
          })
        }}
      >
        {grid.map(v => (
          <g key={v}>
            <line className="gd" x1={0} x2={w} y1={Y(v)} y2={Y(v)} />
            <text x={6} y={Y(v) - 4}>
              {v.toFixed(dec)}
              {m?.unit}
            </text>
          </g>
        ))}
        <rect className="lay" x={l.in * pps - scroll} width={(l.out - l.in) * pps} y={0} height={H} />
        {c.markers.map((k, i) => (
          <line key={i} className="bk" x1={k.t * pps - scroll} x2={k.t * pps - scroll} y1={0} y2={H} />
        ))}
        {paths.map((d, i) => (
          <path key={i} d={d} stroke={uni === 1 ? COL[0] : COL[i]} />
        ))}
        {handles}
        {p.k.map((k, i) =>
          Array.from({ length: uni }, (_, d) => (
            <rect
              key={k.id + d}
              className={cx('gk', keys.includes(k.id) && 'on')}
              x={X(k.t) - 4.5}
              y={Y(all[i][d]) - 4.5}
              width={9}
              height={9}
              transform={`rotate(45 ${X(k.t)} ${Y(all[i][d])})`}
              style={{ stroke: uni === 1 ? COL[0] : COL[d] }}
              onPointerDown={keyDown(i, d)}
              onContextMenu={e => {
                e.preventDefault()
                e.stopPropagation()
                if (!get().keys.includes(k.id)) set({ keys: [k.id] })
                popup(keyMenu(), e.clientX, e.clientY)
              }}
            />
          )),
        )}
      </svg>
      <div className="gbar">
        {Object.entries(EASES).map(([n, e]) => (
          <button key={n} className="chip ez" title={n} onClick={() => easeKeys(e, sel.length ? sel : p.k.map(k => k.id))}>
            <svg viewBox="-2 -5 24 28">
              <path d={Array.from({ length: 21 }, (_, i) => `${i ? 'L' : 'M'}${i} ${20 - bezier(e, i / 20) * 20 * 0.8 - 2}`).join('')} />
            </svg>
            {n}
          </button>
        ))}
        <button className="chip" onClick={() => easeKeys('hold', sel.length ? sel : p.k.map(k => k.id))}>
          Hold
        </button>
      </div>
    </div>
  )
}
void comp
void layer
