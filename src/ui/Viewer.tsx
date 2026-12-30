import { change, useSettings } from '../account/settings'
import { SpotsLeft } from '../templates/Templates'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Grid3x3,
  Maximize,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  TriangleAlert,
  Camera,
  Wind,
} from 'lucide-react'
import type { Comp, Layer, MaskPoint } from '../core/types'
import { animated, num, vec } from '../core/anim'
import { apply, invert, mul, type M4 } from '../core/mat'
import { contentBox, flatten } from '../engine/raster'
import { cameraAt, layerMVP, layerSize, project, worldMatrix } from '../engine/renderer'
import { Btn, cx, drag, Pick, popup, type Item } from './bits'
import { desktop, download, safeName } from './platform'
import { preview, usePreviewTick, useTime } from './playback'
import { add } from './Props'
import {
  addLayer,
  editMask,
  fail,
  get,
  importMedia,
  newLayer,
  placeAssets,
  placeComp,
  seek,
  set,
  setProp,
  step,
  toast,
  useS,
} from './store'
import { mkLayer, pr } from '../core/factory'
import { Cursors } from '../cloud/Cloud'
import { point, useRoom } from '../cloud/room'
import { addEffect, applyPreset } from './store'
import { PRESETS } from '../core/presets'

export const tc = (t: number, fps: number) => {
  const f = Math.round(t * fps),
    r = Math.round(fps),
    s = Math.floor(f / r),
    p = (n: number) => String(n).padStart(2, '0')
  return `${p(Math.floor(s / 60))}:${p(s % 60)}:${p(f % r)}`
}

/** Comp pixel -> layer pixel, through whatever perspective the layer has. */
export function unproject(c: Comp, m: M4, X: number, Y: number): [number, number] | null {
  const x = (X / c.w) * 2 - 1,
    y = (Y / c.h) * 2 - 1
  // rows of the plane homography: clip.x, clip.y, clip.w as functions of (u, v, 1)
  const a = m[0] - x * m[3],
    b = m[4] - x * m[7],
    e = m[12] - x * m[15],
    d = m[1] - y * m[3],
    f = m[5] - y * m[7],
    g = m[13] - y * m[15],
    D = a * f - b * d
  if (Math.abs(D) < 1e-12) return null
  const u = (-e * f + b * g) / D,
    v = (-a * g + e * d) / D
  return m[3] * u + m[7] * v + m[15] > 0 ? [u, v] : null
}
const visible = (l: Layer, t: number) => l.visible && t >= l.in && t < l.out && !['audio', 'adjust'].includes(l.type)
export function hit(c: Comp, x: number, y: number, t: number): Layer | null {
  const p = get().project
  for (const l of c.layers) {
    if (!visible(l, t) || l.type === 'camera' || l.locked) continue
    const q = unproject(c, layerMVP(c, l, t), x, y)
    if (!q) continue
    const b = contentBox(l, layerSize(p, c, l), t, c),
      pad = l.type === 'text' || l.type === 'shape' ? 8 : 0
    if (q[0] >= b[0] - pad && q[0] <= b[2] + pad && q[1] >= b[1] - pad && q[1] <= b[3] + pad) return l
  }
  return null
}
/** Turn a comp-space drag into a change of the layer's position value. */
export function posDelta(c: Comp, l: Layer, t: number, dx: number, dy: number): number[] {
  let d = [dx, dy, 0]
  if (l.threeD) {
    const cam = cameraAt(c, t),
      w = worldMatrix(c, l.id, t),
      pos = vec(l.p.anchor, t - l.start),
      z = Math.max(1, apply(mul(cam.view, w), pos[0], pos[1], 0)[2]),
      k = z / cam.zoom,
      v = cam.view
    d = [(v[0] * dx + v[1] * dy) * k, (v[4] * dx + v[5] * dy) * k, (v[8] * dx + v[9] * dy) * k]
  }
  if (l.parent) {
    const i = invert(worldMatrix(c, l.parent, t))
    if (i) {
      const o = apply(i, 0, 0, 0),
        q = apply(i, d[0], d[1], d[2])
      d = [q[0] - o[0], q[1] - o[1], q[2] - o[2]]
    }
  }
  return d
}

export function Viewer() {
  const box = useRef<HTMLDivElement>(null),
    cv = useRef<HTMLCanvasElement>(null)
  const c = useS(s => s.project.comps[s.comp]),
    sel = useS(s => s.sel),
    tool = useS(s => s.tool),
    maskId = useS(s => s.mask),
    quality = useS(s => s.quality),
    ease = useSettings(s => s.ease),
    guides = useS(s => s.guides),
    missing = useS(s => s.missing),
    playing = useS(s => s.playing),
    loop = useS(s => s.loop),
    blur = useS(s => s.blur),
    shapeKind = useS(s => s.shape),
    assets = useS(s => s.project.assets)
  const t = useTime()
  usePreviewTick()
  const shared = useRoom(s => !!s.id)
  const [size, setSize] = useState({ w: 800, h: 500 }),
    [zoom, setZoom] = useState<number | null>(null),
    [pan, setPan] = useState([0, 0]),
    [pen, setPen] = useState<MaskPoint[]>([]),
    [ghost, setGhost] = useState<number[] | null>(null),
    [snapL, setSnapL] = useState<{ x?: number; y?: number }>({})
  useEffect(() => {
    preview.attach(cv.current)
    const o = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    o.observe(box.current!)
    return () => {
      o.disconnect()
      preview.attach(null)
    }
  }, [])
  useEffect(() => {
    setPen([])
  }, [tool, c.id])
  const fitZ = Math.max(0.02, Math.min((size.w - 48) / c.w, (size.h - 48) / c.h)),
    z = zoom ?? fitZ,
    ox = size.w / 2 - (c.w * z) / 2 + (zoom ? pan[0] : 0),
    oy = size.h / 2 - (c.h * z) / 2 + (zoom ? pan[1] : 0)
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const b = box.current!.getBoundingClientRect()
    return [(e.clientX - b.left - ox) / z, (e.clientY - b.top - oy) / z]
  }
  const zoomAt = (k: number, e: { clientX: number; clientY: number }) => {
    const b = box.current!.getBoundingClientRect(),
      mx = e.clientX - b.left - size.w / 2,
      my = e.clientY - b.top - size.h / 2,
      n = Math.max(0.03, Math.min(16, z * k)),
      px = zoom ? pan[0] : 0,
      py = zoom ? pan[1] : 0
    setZoom(n)
    setPan([mx - ((mx - px) * n) / z, my - ((my - py) * n) / z])
  }
  useEffect(() => {
    const el = box.current!,
      w = (e: WheelEvent) => {
        e.preventDefault()
        if (get().tool === 'camera' && !e.ctrlKey) return dolly(e.deltaY)
        zoomAt(Math.exp(-e.deltaY * 0.0015), e)
      }
    el.addEventListener('wheel', w, { passive: false })
    return () => el.removeEventListener('wheel', w)
  })

  const finishPen = (closed: boolean, pts = pen) => {
    setPen([])
    if (pts.length < 2) return
    const l = c.layers.find(l => l.id === get().sel[0])
    if (tool === 'mask') {
      if (!l) return
      const m = layerMVP(c, l, get().time),
        conv = (x: number, y: number) => unproject(c, m, x, y)
      const q = pts.map(p => {
        const a = conv(p.x, p.y),
          i = conv(p.x + p.ix, p.y + p.iy),
          o = conv(p.x + p.ox, p.y + p.oy)
        return a && i && o ? { x: a[0], y: a[1], ix: i[0] - a[0], iy: i[1] - a[1], ox: o[0] - a[0], oy: o[1] - a[1] } : null
      })
      if (q.every(Boolean) && pts.length > 2) add(l, q as MaskPoint[])
      set({ tool: 'select' })
      return
    }
    const n = newLayer(
      'shape',
      { shape: { kind: 'Path', closed, pts: pts.map(p => ({ ...p, x: p.x - c.w / 2, y: p.y - c.h / 2 })) } },
      closed ? {} : { fillOp: pr(0), strokeW: pr(10) },
    )
    void n
    set({ tool: 'select' })
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!pen.length) return
      if (e.key === 'Enter') {
        e.stopPropagation()
        finishPen(false)
      }
      if (e.key === 'Escape') {
        e.stopPropagation()
        setPen([])
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  })

  function camera(): Layer {
    let k = c.layers.find(l => l.type === 'camera')
    if (!k) {
      k = mkLayer('camera', c, { name: 'Camera 1', in: 0, start: 0, out: c.dur })
      addLayer(k)
      if (!c.layers.some(l => l.threeD)) toast('Camera added. Turn on 3D for the layers it should move around.')
    }
    return k
  }
  function dolly(dy: number) {
    const k = camera(),
      lt = get().time - k.start,
      p = vec(k.p.pos, lt),
      q = vec(k.p.poi, lt),
      f = Math.exp(dy * 0.001)
    setProp(
      { layer: k.id, group: 'p', name: 'pos' },
      p.map((v, i) => q[i] + (v - q[i]) * f),
      'Move camera',
    )
  }
  const down = (e: React.PointerEvent) => {
    ;(document.activeElement as HTMLElement)?.blur?.()
    const T = get().time,
      [x, y] = at(e)
    if (e.button === 1 || tool === 'hand' || (e.button === 0 && document.body.dataset.space)) {
      const p0 = zoom ? pan : [0, 0],
        z0 = z
      return drag(
        e,
        (dx, dy) => {
          setZoom(z0)
          setPan([p0[0] + dx, p0[1] + dy])
        },
        undefined,
        'grabbing',
      )
    }
    if (e.button) return
    if (tool === 'zoom') return zoomAt(e.altKey ? 0.5 : 2, e)
    if (tool === 'camera') {
      const k = camera(),
        lt = T - k.start,
        p = vec(k.p.pos, lt),
        q = vec(k.p.poi, lt),
        d = p.map((v, i) => v - q[i]),
        R = Math.hypot(...d),
        yaw = Math.atan2(d[0], -d[2]),
        pit = Math.asin(Math.max(-1, Math.min(1, d[1] / R)))
      return drag(
        e,
        (dx, dy, ev) => {
          if (ev.shiftKey) {
            const s = R / num(k!.p.zoom, lt, 1000) / z
            const mv = [-dx * s * Math.cos(yaw), -dy * s, -dx * s * Math.sin(yaw)]
            setProp(
              { layer: k!.id, group: 'p', name: 'poi' },
              q.map((v, i) => v + mv[i]),
            )
            setProp(
              { layer: k!.id, group: 'p', name: 'pos' },
              p.map((v, i) => v + mv[i]),
            )
            return
          }
          const a = yaw - dx * 0.006,
            b = Math.max(-1.5, Math.min(1.5, pit - dy * 0.006))
          setProp(
            { layer: k!.id, group: 'p', name: 'pos' },
            [q[0] + R * Math.sin(a) * Math.cos(b), q[1] + R * Math.sin(b), q[2] - R * Math.cos(a) * Math.cos(b)],
            'Orbit camera',
          )
        },
        undefined,
        'move',
      )
    }
    if (tool === 'text') {
      const l = newLayer('text', {}, { pos: pr([Math.round(x), Math.round(y), 0]) })
      void l
      set({ tool: 'select' })
      setTimeout(() => {
        const b = document.getElementById('textbox') as HTMLTextAreaElement | null
        b?.focus()
        b?.select()
      }, 60)
      return
    }
    if (tool === 'shape') {
      let r = [x, y, x, y]
      return drag(
        e,
        (dx, dy, ev) => {
          let w = dx / z,
            h = dy / z
          if (ev.shiftKey) {
            const m = Math.max(Math.abs(w), Math.abs(h))
            w = Math.sign(w || 1) * m
            h = Math.sign(h || 1) * m
          }
          r = [x, y, x + w, y + h]
          setGhost(r)
        },
        moved => {
          setGhost(null)
          const w = moved ? Math.abs(r[2] - r[0]) : c.w / 3,
            h = moved ? Math.abs(r[3] - r[1]) : c.w / 3
          newLayer(
            'shape',
            { shape: { kind: shapeKind }, name: shapeKind },
            {
              pos: pr([Math.round((r[0] + r[2]) / 2), Math.round((r[1] + r[3]) / 2), 0]),
              w: pr(Math.round(w)),
              h: pr(Math.round(shapeKind === 'Line' ? 0 : h)),
              ...(shapeKind === 'Line' ? { strokeW: pr(10) } : {}),
            },
          )
          set({ tool: 'select' })
        },
        'crosshair',
      )
    }
    if (tool === 'pen' || tool === 'mask') {
      if (tool === 'mask' && !c.layers.some(l => l.id === sel[0] && visible(l, T))) return toast('Select the layer to mask first')
      if (pen.length > 1 && Math.hypot(pen[0].x - x, pen[0].y - y) * z < 10) return finishPen(true)
      const base = [...pen, { x, y, ix: 0, iy: 0, ox: 0, oy: 0 }]
      setPen(base)
      return drag(e, (dx, dy) => setPen([...pen, { x, y, ox: dx / z, oy: dy / z, ix: -dx / z, iy: -dy / z }]))
    }
    const l = hit(c, x, y, T)
    if (!l) {
      if (!e.shiftKey) set({ sel: [], keys: [], fx: null, mask: null })
      return
    }
    const cur = get().sel,
      ids = e.shiftKey ? (cur.includes(l.id) ? cur.filter(i => i !== l.id) : [...cur, l.id]) : cur.includes(l.id) ? cur : [l.id]
    set({ sel: ids, fx: null, mask: null, keys: [] })
    moveSel(e, ids, T, tool === 'rotate')
  }
  const moveSel = (e: React.PointerEvent, ids: string[], T: number, rot: boolean) => {
    const items = c.layers
      .filter(l => ids.includes(l.id) && l.p.pos && !l.locked && !(l.parent && ids.includes(l.parent)))
      .map(l => ({ l, p: vec(l.p.pos, T - l.start), r: num(l.p.rot, T - l.start) }))
    if (!items.length) return
    const m = layerMVP(c, items[0].l, T),
      an = vec(items[0].l.p.anchor, T - items[0].l.start),
      o = project(c, m, an[0], an[1]) ?? [0, 0],
      s0 = at(e)
    const b = contentBox(items[0].l, layerSize(get().project, c, items[0].l), T, c),
      cs = [
        [b[0], b[1]],
        [b[2], b[1]],
        [b[2], b[3]],
        [b[0], b[3]],
      ]
        .map(q => project(c, m, q[0], q[1]))
        .filter(Boolean) as number[][],
      X = cs.map(q => q[0]),
      Y = cs.map(q => q[1]),
      bx = [Math.min(...X), (Math.min(...X) + Math.max(...X)) / 2, Math.max(...X)],
      by = [Math.min(...Y), (Math.min(...Y) + Math.max(...Y)) / 2, Math.max(...Y)]
    drag(
      e,
      (dx, dy, ev) => {
        if (rot) {
          const p = at(ev),
            a = ((Math.atan2(p[1] - o[1], p[0] - o[0]) - Math.atan2(s0[1] - o[1], s0[0] - o[0])) * 180) / Math.PI
          for (const i of items)
            setProp(
              { layer: i.l.id, group: 'p', name: 'rot' },
              ev.shiftKey ? Math.round((i.r + a) / 15) * 15 : Math.round((i.r + a) * 10) / 10,
              'Rotate',
            )
          return
        }
        let x = dx / z,
          y = dy / z
        if (ev.shiftKey) Math.abs(x) > Math.abs(y) ? (y = 0) : (x = 0)
        const g: { x?: number; y?: number } = {}
        if (get().snap && !ev.ctrlKey) {
          const tol = 7 / z
          for (const [i, tx] of [0, c.w / 2, c.w].entries()) {
            const k = bx[i === 1 ? 1 : i === 0 ? 0 : 2]
            if (Math.abs(k + x - tx) < tol) {
              x = tx - k
              g.x = tx
              break
            }
            if (i !== 1 && Math.abs(bx[1] + x - c.w / 2) < tol) {
              x = c.w / 2 - bx[1]
              g.x = c.w / 2
              break
            }
          }
          for (const [i, ty] of [0, c.h / 2, c.h].entries()) {
            if (Math.abs(by[i] + y - ty) < tol) {
              y = ty - by[i]
              g.y = ty
              break
            }
          }
        }
        setSnapL(g)
        for (const i of items) {
          const d = posDelta(c, i.l, T, x, y)
          setProp(
            { layer: i.l.id, group: 'p', name: 'pos' },
            [i.p[0] + d[0], i.p[1] + d[1], (i.p[2] ?? 0) + d[2]].map(v => Math.round(v * 10) / 10),
            'Move',
          )
        }
      },
      () => setSnapL({}),
    )
  }
  const scaleSel = (e: React.PointerEvent, l: Layer, hx: number, hy: number) => {
    e.stopPropagation()
    const T = get().time,
      m = layerMVP(c, l, T),
      an = vec(l.p.anchor, T - l.start),
      s = vec(l.p.scale, T - l.start, [100, 100, 100]),
      q0 = unproject(c, m, ...at(e))
    if (!q0) return
    drag(e, (_x, _y, ev) => {
      const q = unproject(c, m, ...at(ev))
      if (!q) return
      const r = (i: number) => (Math.abs(q0[i] - an[i]) < 1 ? 1 : (q[i] - an[i]) / (q0[i] - an[i]))
      let kx = hx ? r(0) : 1,
        ky = hy ? r(1) : 1
      if (hx && hy && !ev.shiftKey) {
        const D = [q0[0] - an[0], q0[1] - an[1]],
          k = ((q[0] - an[0]) * D[0] + (q[1] - an[1]) * D[1]) / (D[0] * D[0] + D[1] * D[1])
        kx = ky = k
      }
      setProp(
        { layer: l.id, group: 'p', name: 'scale' },
        [Math.round(s[0] * kx * 10) / 10, Math.round(s[1] * ky * 10) / 10, s[2] ?? 100],
        'Scale',
      )
    })
  }
  const moveAnchor = (e: React.PointerEvent, l: Layer) => {
    e.stopPropagation()
    const T = get().time,
      lt = T - l.start,
      an = vec(l.p.anchor, lt),
      pos = vec(l.p.pos, lt),
      m = layerMVP(c, l, T),
      x0 = at(e)
    drag(e, (_a, _b, ev) => {
      const q = unproject(c, m, ...at(ev))
      if (!q) return
      const p = at(ev),
        d = posDelta(c, l, T, p[0] - x0[0], p[1] - x0[1])
      setProp({ layer: l.id, group: 'p', name: 'anchor' }, [Math.round(q[0]), Math.round(q[1]), an[2] ?? 0], 'Move anchor')
      setProp({ layer: l.id, group: 'p', name: 'pos' }, [pos[0] + d[0], pos[1] + d[1], (pos[2] ?? 0) + d[2]], 'Move anchor')
    })
  }

  const P = (x: number, y: number) => `${x * z + ox},${y * z + oy}`
  const overlay = useMemo(() => {
    if (playing) return null
    const p = get().project,
      out: React.ReactNode[] = []
    for (const l of c.layers) {
      if (!sel.includes(l.id) || l.type === 'audio' || l.type === 'adjust' || l.type === 'camera' || t < l.in || t >= l.out) continue
      const m = layerMVP(c, l, t),
        b = contentBox(l, layerSize(p, c, l), t, c),
        q = [
          [b[0], b[1]],
          [b[2], b[1]],
          [b[2], b[3]],
          [b[0], b[3]],
        ].map(v => project(c, m, v[0], v[1]))
      if (q.some(v => !v)) continue
      const Q = q as [number, number][],
        an = vec(l.p.anchor, t - l.start),
        a = project(c, m, an[0], an[1]),
        mid = (i: number, j: number): [number, number] => [(Q[i][0] + Q[j][0]) / 2, (Q[i][1] + Q[j][1]) / 2]
      const single = sel.length === 1 && !l.locked,
        H: [[number, number], number, number][] = [
          [Q[0], 1, 1],
          [Q[1], 1, 1],
          [Q[2], 1, 1],
          [Q[3], 1, 1],
          [mid(0, 1), 0, 1],
          [mid(1, 2), 1, 0],
          [mid(2, 3), 0, 1],
          [mid(3, 0), 1, 0],
        ]
      const pp = l.p.pos
      if (single && animated(pp) && !l.parent) {
        const pts: string[] = [],
          k0 = pp.k[0].t + l.start,
          k1 = pp.k[pp.k.length - 1].t + l.start,
          n = Math.min(200, Math.max(2, Math.round((k1 - k0) * c.fps)))
        for (let i = 0; i <= n; i++) {
          const T = k0 + ((k1 - k0) * i) / n,
            A = vec(l.p.anchor, T - l.start),
            v = project(c, layerMVP(c, l, T), A[0], A[1])
          if (v) pts.push(P(v[0], v[1]))
        }
        out.push(<polyline key={'mp' + l.id} points={pts.join(' ')} className="mpath" />)
        for (const k of pp.k) {
          const A = vec(l.p.anchor, k.t),
            v = project(c, layerMVP(c, l, k.t + l.start), A[0], A[1])
          if (v) out.push(<rect key={k.id} className="mkey" x={v[0] * z + ox - 3} y={v[1] * z + oy - 3} width={6} height={6} />)
        }
      }
      out.push(<polygon key={l.id} points={Q.map(v => P(v[0], v[1])).join(' ')} className="sel" />)
      if (single && tool !== 'mask')
        for (const [i, [v, hx, hy]] of H.entries())
          out.push(
            <rect
              key={'h' + i}
              className="hd"
              x={v[0] * z + ox - 4}
              y={v[1] * z + oy - 4}
              width={8}
              height={8}
              onPointerDown={e => scaleSel(e, l, hx, hy)}
            />,
          )
      if (single && a) {
        out.push(
          <g
            key="an"
            className="anc"
            transform={`translate(${a[0] * z + ox} ${a[1] * z + oy})`}
            onPointerDown={e => {
              if (tool === 'anchor' || e.altKey) moveAnchor(e, l)
            }}
          >
            <circle r="5" />
            <path d="M-9 0H9M0-9V9" />
          </g>,
        )
        if (l.type !== 'null') {
          const top = mid(0, 1),
            dx = top[0] - (Q[0][0] + Q[2][0]) / 2,
            dy = top[1] - (Q[0][1] + Q[2][1]) / 2,
            D = Math.hypot(dx, dy) || 1,
            hx = top[0] * z + ox + (dx / D) * 24,
            hy = top[1] * z + oy + (dy / D) * 24
          out.push(
            <g key="rot">
              <line className="sel" x1={top[0] * z + ox} y1={top[1] * z + oy} x2={hx} y2={hy} />
              <circle
                className="hd rt"
                cx={hx}
                cy={hy}
                r="5"
                onPointerDown={e => {
                  e.stopPropagation()
                  moveSel(e, [l.id], get().time, true)
                }}
              />
            </g>,
          )
        }
      }
      if (single)
        for (const k of l.masks) {
          const f = flatten(k.pts, k.closed),
            pr2 = (x: number, y: number) => {
              const v = project(c, m, x, y)
              return v ? P(v[0], v[1]) : '0,0'
            }
          out.push(<polygon key={k.id} points={f.map(v => pr2(v[0], v[1])).join(' ')} className={cx('mask', maskId === k.id && 'on')} />)
          if (maskId === k.id)
            k.pts.forEach((pt, i) => {
              const mv = (kind: 'p' | 'i' | 'o') => (e: React.PointerEvent) => {
                e.stopPropagation()
                const o0 = { ...pt }
                drag(e, (_x, _y, ev) => {
                  const q = unproject(c, m, ...at(ev))
                  if (!q) return
                  editMask(
                    l.id,
                    k.id,
                    'Edit mask',
                    s => {
                      const w = s.pts[i]
                      if (kind === 'p') {
                        w.x = q[0]
                        w.y = q[1]
                      } else if (kind === 'i') {
                        w.ix = q[0] - o0.x
                        w.iy = q[1] - o0.y
                        if (!ev.altKey) {
                          w.ox = -w.ix
                          w.oy = -w.iy
                        }
                      } else {
                        w.ox = q[0] - o0.x
                        w.oy = q[1] - o0.y
                        if (!ev.altKey) {
                          w.ix = -w.ox
                          w.iy = -w.oy
                        }
                      }
                    },
                    'mask' + k.id,
                  )
                })
              }
              const s = (x: number, y: number) => pr2(x, y).split(',').map(Number),
                A = s(pt.x, pt.y)
              for (const kd of ['i', 'o'] as const) {
                const hx = kd === 'i' ? pt.ix : pt.ox,
                  hy = kd === 'i' ? pt.iy : pt.oy
                if (hx || hy) {
                  const B = s(pt.x + hx, pt.y + hy)
                  out.push(
                    <g key={kd + i}>
                      <line x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} className="mask on" />
                      <circle cx={B[0]} cy={B[1]} r="4" className="hd" onPointerDown={mv(kd)} />
                    </g>,
                  )
                }
              }
              out.push(
                <rect
                  key={'mp' + i}
                  x={A[0] - 4}
                  y={A[1] - 4}
                  width="8"
                  height="8"
                  className="hd mk"
                  onPointerDown={mv('p')}
                  onDoubleClick={() =>
                    editMask(l.id, k.id, 'Corner or curve', s => {
                      const w = s.pts[i],
                        n = s.pts.length
                      if (w.ox || w.oy || w.ix || w.iy) {
                        w.ix = w.iy = w.ox = w.oy = 0
                      } else {
                        const a = s.pts[(i + n - 1) % n],
                          b = s.pts[(i + 1) % n]
                        w.ox = (b.x - a.x) / 6
                        w.oy = (b.y - a.y) / 6
                        w.ix = -w.ox
                        w.iy = -w.oy
                      }
                    })
                  }
                />,
              )
            })
        }
    }
    return out
  }, [c, sel, t, z, ox, oy, tool, maskId, playing, assets])
  const drop = (e: React.DragEvent) => {
    e.preventDefault()
    const g = (k: string) => e.dataTransfer.getData(k),
      [x, y] = at(e),
      l = hit(c, x, y, get().time)
    if (g('ea/asset')) return placeAssets([g('ea/asset')])
    if (g('ea/comp')) return placeComp(g('ea/comp'))
    if (g('ea/newfx')) return addEffect(g('ea/newfx'), l ? [l.id] : get().sel)
    if (g('ea/preset')) {
      const p = [...PRESETS, ...get().userPresets].find(p => p.id === g('ea/preset'))
      if (p) applyPreset(p, l ? [l.id] : get().sel)
      return
    }
    if (e.dataTransfer.files.length) {
      e.stopPropagation()
      void importMedia([...e.dataTransfer.files], true)
    }
  }
  const ctx = (e: React.MouseEvent) => {
    e.preventDefault()
    const [x, y] = at(e),
      l = hit(c, x, y, get().time)
    if (l && !get().sel.includes(l.id)) set({ sel: [l.id] })
    popup(layerMenu(!!l || get().sel.length > 0), e.clientX, e.clientY)
  }
  const save = async () => {
    try {
      const b = await preview.still(),
        n = `${safeName(c.name)} ${tc(get().time, c.fps).replace(/:/g, '-')}.png`
      if (desktop) {
        if (await desktop.saveFile(n, 'png', new Uint8Array(await b.arrayBuffer()))) toast('Frame saved')
      } else download(n, b)
    } catch (e) {
      fail(e)
    }
  }
  const cursor = {
    select: 'default',
    hand: 'grab',
    zoom: 'zoom-in',
    rotate: 'default',
    anchor: 'default',
    shape: 'crosshair',
    pen: 'crosshair',
    mask: 'crosshair',
    text: 'text',
    camera: 'move',
  }[tool]
  return (
    <div className="viewer">
      <div
        className="stage"
        ref={box}
        style={{ cursor }}
        onPointerDown={down}
        onPointerMove={e => {
          const [x, y] = at(e)
          point(x >= 0 && y >= 0 && x <= c.w && y <= c.h ? x : undefined, y)
        }}
        onPointerLeave={() => point()}
        onContextMenu={ctx}
        onDragOver={e => e.preventDefault()}
        onDrop={drop}
        onDoubleClick={e => {
          const l = hit(c, ...at(e), get().time)
          if (l?.type === 'text') {
            set({ sel: [l.id], tab: 'fx' })
            setTimeout(() => {
              const b = document.getElementById('textbox') as HTMLTextAreaElement | null
              b?.focus()
              b?.select()
            }, 30)
          } else if (l?.type === 'comp') {
            set({ time: Math.max(0, get().time - l.start) })
            void import('./store').then(s => s.openComp(l.comp!))
          }
        }}
      >
        <canvas
          ref={cv}
          className="screen"
          style={{ left: ox, top: oy, width: c.w * z, height: c.h * z, imageRendering: z > 3 ? 'pixelated' : 'auto' }}
        />
        <svg className="over">
          {guides && (
            <g className="guide">
              <path
                d={[1, 2].map(i => `M${ox + (c.w * z * i) / 3} ${oy}v${c.h * z}M${ox} ${oy + (c.h * z * i) / 3}h${c.w * z}`).join('')}
              />
              <rect x={ox + c.w * z * 0.05} y={oy + c.h * z * 0.05} width={c.w * z * 0.9} height={c.h * z * 0.9} />
            </g>
          )}
          {snapL.x !== undefined && <line className="snap" x1={ox + snapL.x * z} x2={ox + snapL.x * z} y1={oy} y2={oy + c.h * z} />}
          {snapL.y !== undefined && <line className="snap" y1={oy + snapL.y * z} y2={oy + snapL.y * z} x1={ox} x2={ox + c.w * z} />}
          {overlay}
          {ghost && (
            <rect
              className="sel"
              x={Math.min(ghost[0], ghost[2]) * z + ox}
              y={Math.min(ghost[1], ghost[3]) * z + oy}
              width={Math.abs(ghost[2] - ghost[0]) * z}
              height={Math.abs(ghost[3] - ghost[1]) * z}
            />
          )}
          {pen.length > 0 && (
            <g>
              <polyline
                className="mask on"
                points={flatten(pen, false)
                  .map(p => P(p[0], p[1]))
                  .join(' ')}
              />
              {pen.map((p, i) => (
                <rect key={i} className="hd mk" x={p.x * z + ox - 4} y={p.y * z + oy - 4} width="8" height="8" pointerEvents="none" />
              ))}
            </g>
          )}
          <Cursors z={z} ox={ox} oy={oy} comp={c.id} />
        </svg>
        <SpotsLeft />
        {missing.length > 0 && (
          <button className="lostbar" onPointerDown={e => e.stopPropagation()} onClick={() => set({ tab: 'project' })}>
            <TriangleAlert size={14} />
            {missing.length} media {missing.length === 1 ? 'file is' : 'files are'} missing.{' '}
            {shared ? 'Clips stay on each person’s own device: add your copy in the Project panel.' : 'Relink in the Project panel.'}
          </button>
        )}
        {!c.layers.length && (
          <div className="hint">
            <b>Drop a clip here to start</b>
            <span>or press Ctrl+I to import</span>
          </div>
        )}
        {pen.length > 0 && (
          <div className="tip">Click the first point to close the path{tool === 'pen' ? ', or press Enter to leave it open' : ''}</div>
        )}
      </div>
      <div className="vbar">
        <Pick
          v={zoom === null ? 0 : -1}
          label="Zoom"
          on={v => {
            if (v === 0) {
              setZoom(null)
              setPan([0, 0])
            } else if (v > 0) {
              setZoom(v)
              setPan([0, 0])
            }
          }}
          opts={[
            [0, `Fit (${Math.round(fitZ * 100)}%)`],
            ...(zoom !== null ? [[-1, `${Math.round(z * 100)}%`] as [number, string]] : []),
            [0.25, '25%'],
            [0.5, '50%'],
            [1, '100%'],
            [2, '200%'],
          ]}
        />
        <Pick
          v={ease ? 0 : quality}
          label="Preview quality"
          on={v => {
            change({ ease: !v })
            preview.fresh()
            set({ quality: v || 0.5 })
          }}
          opts={[
            [0, 'Auto'],
            [1, 'Full'],
            [0.5, 'Half'],
            [0.33, 'Third'],
            [0.25, 'Quarter'],
          ]}
        />
        <Btn title="Show motion blur in the preview" on={blur} onClick={() => set({ blur: !blur })}>
          <Wind size={14} />
        </Btn>
        <Btn title="Grid and safe area" on={guides} onClick={() => set({ guides: !guides })}>
          <Grid3x3 size={14} />
        </Btn>
        <Btn title="Save this frame as a picture" onClick={save}>
          <Camera size={14} />
        </Btn>
        <span className="sp" />
        <Btn title="Go to start (Home)" onClick={() => seek(0)}>
          <SkipBack size={14} />
        </Btn>
        <Btn title="Back one frame (Page Up)" onClick={() => step(-1)}>
          <StepBack size={14} />
        </Btn>
        <Btn className="play" title={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={() => preview.toggle()}>
          {playing ? <Pause size={17} /> : <Play size={17} />}
        </Btn>
        <Btn title="Forward one frame (Page Down)" onClick={() => step(1)}>
          <StepForward size={14} />
        </Btn>
        <Btn title="Go to end (End)" onClick={() => seek(c.dur)}>
          <SkipForward size={14} />
        </Btn>
        <Btn title="Loop" on={loop} onClick={() => set({ loop: !loop })}>
          <Repeat size={14} />
        </Btn>
        <span className="sp" />
        <span className="tcode">
          {tc(t, c.fps)}
          <i>/ {tc(c.dur, c.fps)}</i>
        </span>
        {playing && preview.fps > 0 && (
          <span
            className={cx('fps', preview.fps < c.fps * 0.8 && 'low')}
            title="Preview speed. It plays smoothly once the frames are cached, and exports are always full quality."
          >
            {preview.fps} fps
          </span>
        )}
        {playing && ease && preview.eased < 1 && (
          <span
            className="fps"
            title="This part is heavy for this device, so it plays a little softer to stay smooth. It’s sharp again when you pause, and exports are always full quality."
          >
            softer
          </span>
        )}
        <Btn
          title="Fit in view"
          onClick={() => {
            setZoom(null)
            setPan([0, 0])
          }}
        >
          <Maximize size={14} />
        </Btn>
      </div>
    </div>
  )
}
let menuFn: (has: boolean) => Item[] = () => []
export const setLayerMenu = (f: typeof menuFn) => {
  menuFn = f
}
export const layerMenu = (has: boolean) => menuFn(has)
