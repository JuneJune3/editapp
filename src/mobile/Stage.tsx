import { SpotsLeft } from '../templates/Templates'
import { useEffect, useMemo, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { Comp, Layer } from '../core/types'
import { num, vec } from '../core/anim'
import { contentBox, flatten } from '../engine/raster'
import { Fly } from '../space/Fly'
import { layerMVP, layerSize, outline, project } from '../engine/renderer'
import { cx } from '../ui/bits'
import { preview, useTime } from '../ui/playback'
import { editMask, endMerge, get, layer, set, setProp, useS } from '../ui/store'
import { hit, posDelta, unproject } from '../ui/Viewer'
import { open, useM } from './ops'
import { useRoom } from '../cloud/room'

/** The picture. Tap picks a layer, one finger moves it, two fingers scale and turn it. */
export function Stage() {
  const box = useRef<HTMLDivElement>(null),
    cv = useRef<HTMLCanvasElement>(null),
    c = useS(s => s.project.comps[s.comp]),
    sel = useS(s => s.sel[0]),
    mask = useS(s => s.mask),
    playing = useS(s => s.playing),
    missing = useS(s => s.missing.length),
    full = useM(s => s.full),
    fly = useM(s => s.sheet?.n === 'cam'),
    shared = useRoom(s => !!s.id),
    t = useTime()
  const [sz, setSz] = useState({ w: 390, h: 400 }),
    [sn, setSn] = useState<{ x?: boolean; y?: boolean; r?: boolean }>({})
  useEffect(() => {
    preview.attach(cv.current)
    const o = new ResizeObserver(([e]) => setSz({ w: e.contentRect.width, h: e.contentRect.height }))
    o.observe(box.current!)
    return () => {
      o.disconnect()
      preview.attach(null)
    }
  }, [])
  const m = full ? 0 : 12,
    z = Math.max(0.02, Math.min((sz.w - m * 2) / c.w, (sz.h - m) / c.h)),
    ox = (sz.w - c.w * z) / 2,
    oy = (sz.h - c.h * z) / 2,
    G = useRef<any>(null)
  G.current = { c, z, ox, oy }
  useEffect(() => {
    const el = box.current!,
      P = new Map<number, [number, number]>()
    let st: any = null
    const at = (x: number, y: number): [number, number] => {
      const b = el.getBoundingClientRect(),
        g = G.current
      return [(x - b.left - g.ox) / g.z, (y - b.top - g.oy) / g.z]
    }
    const base = (l: Layer) => {
      const T = get().time,
        lt = T - l.start
      return { id: l.id, T, pos: vec(l.p.pos, lt), sc: vec(l.p.scale, lt, [100, 100, 100]), rot: num(l.p.rot, lt) }
    }
    const two = () => {
      const [a, b] = [...P.values()]
      return {
        d: Math.hypot(a[0] - b[0], a[1] - b[1]),
        g: Math.atan2(b[1] - a[1], b[0] - a[0]),
        x: (a[0] + b[0]) / 2,
        y: (a[1] + b[1]) / 2,
      }
    }
    const down = (e: PointerEvent) => {
      if (e.button) return
      ;(document.activeElement as HTMLElement)?.blur?.()
      P.set(e.pointerId, [e.clientX, e.clientY])
      const c: Comp = G.current.c
      if (P.size === 1) {
        const p = at(e.clientX, e.clientY),
          cur = layer(get().sel[0]),
          over = hit(c, p[0], p[1], get().time),
          here =
            cur &&
            cur.p.pos &&
            !cur.locked &&
            !['adjust', 'camera', 'audio'].includes(cur.type) &&
            get().time >= cur.in &&
            get().time < cur.out
              ? cur
              : null
        const mk = here && get().mask ? here.masks.find(m => m.id === get().mask) : undefined
        st = {
          x: e.clientX,
          y: e.clientY,
          over,
          grab: here ?? null,
          mk: mk && JSON.parse(JSON.stringify(mk)),
          moved: false,
          b: here ? base(here) : null,
          p,
        }
      } else if (P.size === 2 && st?.grab) {
        st.two = two()
        st.b = base(layer(st.grab.id)!)
        if (st.mk) st.mk = JSON.parse(JSON.stringify(layer(st.grab.id)!.masks.find(m => m.id === get().mask)))
        st.moved = true
      }
      if (get().playing) preview.pause()
    }
    const move = (e: PointerEvent) => {
      if (!P.has(e.pointerId) || !st) return
      P.set(e.pointerId, [e.clientX, e.clientY])
      const g = G.current,
        c: Comp = g.c
      if (!st.moved) {
        if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 7) return
        st.moved = true
        if (!st.grab && st.over) {
          set({ sel: [st.over.id], keys: [] })
          st.grab = st.over
          st.b = base(st.over)
        }
        document.body.classList.add('dragging')
      }
      if (!st.grab) return
      const l = layer(st.grab.id)
      if (!l) return
      const R = (n: string, v: any, label: string) => setProp({ layer: l.id, group: 'p', name: n }, v, label)
      if (st.mk) {
        // shape the mask instead of the clip
        const M = layerMVP(c, l, st.b.T),
          q0 = unproject(c, M, ...(st.p as [number, number]))
        if (st.two && P.size === 2) {
          const n = two(),
            k = n.d / st.two.d,
            a = n.g - st.two.g,
            pts = st.mk.pts as any[],
            X = pts.reduce((s, p) => s + p.x, 0) / pts.length,
            Y = pts.reduce((s, p) => s + p.y, 0) / pts.length,
            co = Math.cos(a) * k,
            si = Math.sin(a) * k,
            r = (x: number, y: number) => [co * x - si * y, si * x + co * y]
          editMask(
            l.id,
            st.mk.id,
            'Mask',
            s => {
              s.pts = pts.map(p => {
                const [x, y] = r(p.x - X, p.y - Y),
                  [ix, iy] = r(p.ix, p.iy),
                  [ox, oy] = r(p.ox, p.oy)
                return { x: X + x, y: Y + y, ix, iy, ox, oy }
              })
            },
            'mk',
          )
          return
        }
        const q = unproject(c, M, ...at(e.clientX, e.clientY))
        if (q && q0 && !st.two)
          editMask(
            l.id,
            st.mk.id,
            'Mask',
            s => {
              s.pts = st.mk.pts.map((p: any) => ({ ...p, x: p.x + q[0] - q0[0], y: p.y + q[1] - q0[1] }))
            },
            'mk',
          )
        return
      }
      if (st.two && P.size === 2) {
        const n = two(),
          k = n.d / st.two.d
        let a = st.b.rot + ((n.g - st.two.g) * 180) / Math.PI
        const near = Math.round(a / 90) * 90,
          r = Math.abs(a - near) < 3
        if (r) a = near
        R(
          'scale',
          st.b.sc.map((v: number, i: number) => (i < 2 ? Math.round(v * k * 10) / 10 : v)),
          'Scale',
        )
        R('rot', Math.round(a * 10) / 10, 'Rotate')
        const d = posDelta(c, l, st.b.T, (n.x - st.two.x) / g.z, (n.y - st.two.y) / g.z)
        R(
          'pos',
          st.b.pos.map((v: number, i: number) => Math.round((v + d[i]) * 10) / 10),
          'Move',
        )
        setSn({ r })
        return
      }
      if (st.two) return
      let dx = (e.clientX - st.x) / g.z,
        dy = (e.clientY - st.y) / g.z
      const s: { x?: boolean; y?: boolean } = {}
      if (!l.threeD && !l.parent) {
        if (Math.abs(st.b.pos[0] + dx - c.w / 2) < 9 / g.z) {
          dx = c.w / 2 - st.b.pos[0]
          s.x = true
        }
        if (Math.abs(st.b.pos[1] + dy - c.h / 2) < 9 / g.z) {
          dy = c.h / 2 - st.b.pos[1]
          s.y = true
        }
      }
      setSn(s)
      const d = posDelta(c, l, st.b.T, dx, dy)
      R(
        'pos',
        st.b.pos.map((v: number, i: number) => Math.round((v + d[i]) * 10) / 10),
        'Move',
      )
    }
    const up = (e: PointerEvent) => {
      if (!P.delete(e.pointerId) || !st) return
      if (!P.size) {
        if (!st.moved && e.type === 'pointerup') {
          const id = st.over?.id
          if (id && id === get().sel[0] && st.over.type === 'text') open('text')
          else if (!get().mask) set({ sel: id ? [id] : [], keys: [] })
        }
        document.body.classList.remove('dragging')
        endMerge()
        st = null
        setSn({})
      }
    }
    const wh = (e: WheelEvent) => {
      const l = layer(get().sel[0])
      if (!l?.p.scale || l.locked) return
      e.preventDefault()
      const b = base(l),
        k = Math.exp(-e.deltaY * 0.0012)
      setProp(
        { layer: l.id, group: 'p', name: 'scale' },
        b.sc.map((v, i) => (i < 2 ? Math.round(v * k * 10) / 10 : v)),
        'Scale',
      )
    }
    el.addEventListener('pointerdown', down)
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    el.addEventListener('wheel', wh, { passive: false })
    return () => {
      el.removeEventListener('pointerdown', down)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wh)
    }
  }, [])
  const over = useMemo(() => {
    const l = c.layers.find(l => l.id === sel)
    if (playing || !l || !l.p.pos || ['adjust', 'camera', 'audio'].includes(l.type) || t < l.in || t >= l.out) return null
    const M = layerMVP(c, l, t),
      b = contentBox(l, layerSize(get().project, c, l), t, c),
      pt = (x: number, y: number) => {
        const v = project(c, M, x, y)
        return v ? [v[0] * z + ox, v[1] * z + oy] : null
      },
      hull = l.mesh && outline(c, l, t),
      q = hull
        ? hull.map(v => [v[0] * z + ox, v[1] * z + oy])
        : [
            [b[0], b[1]],
            [b[2], b[1]],
            [b[2], b[3]],
            [b[0], b[3]],
          ].map(p => pt(p[0], p[1]))
    if (q.some(p => !p)) return null
    const k = l.masks.find(m => m.id === mask),
      mp =
        k &&
        flatten(k.pts, true)
          .map(p => pt(p[0], p[1]))
          .filter(Boolean)
    return (
      <>
        <polygon className="m-sel" points={q.map(p => p!.join()).join(' ')} />
        {!mask && !hull && q.map((p, i) => <circle key={i} cx={p![0]} cy={p![1]} r="4.5" className="m-dot" />)}
        {mp && <polygon className="m-mask" points={mp.map(p => p!.join()).join(' ')} />}
      </>
    )
  }, [c, sel, t, z, ox, oy, playing, mask])
  return (
    <div className="m-stage" ref={box}>
      <canvas ref={cv} style={{ left: ox, top: oy, width: c.w * z, height: c.h * z }} />
      <svg className={cx('m-over')}>
        {sn.x && <line x1={sz.w / 2} x2={sz.w / 2} y1={oy} y2={oy + c.h * z} />}
        {sn.y && <line y1={sz.h / 2} y2={sz.h / 2} x1={ox} x2={ox + c.w * z} />}
        {over}
      </svg>
      <SpotsLeft />
      {fly && <Fly z={z} />}
      {missing > 0 && (
        <button className="m-lost" onClick={() => open('missing')}>
          <TriangleAlert size={14} />
          {missing} missing {missing === 1 ? 'clip' : 'clips'}.{' '}
          {shared ? 'Tap to add your own copy.' : `Tap to find ${missing === 1 ? 'it' : 'them'}.`}
        </button>
      )}
    </div>
  )
}
