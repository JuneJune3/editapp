import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Box,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Headphones,
  Lock,
  LockOpen,
  Magnet,
  Minus,
  Plus,
  Spline,
  Volume2,
  VolumeX,
  Wind,
  X,
  Flag,
} from 'lucide-react'
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import type { Asset, BlendMode, Comp, Key, Layer, MatteMode, Prop, PropRef } from '../core/types'
import { animated, sourceTime } from '../core/anim'
import { FX } from '../core/effects'
import { LABELS, meta, PROP_NAMES, shownProps } from '../core/factory'
import { peaks } from '../engine/audio'
import { assetBlob, available, openMedia } from '../engine/media'
import { Btn, cx, drag, Pick, popup } from './bits'
import { Graph } from './Graph'
import { preview, usePreviewTick, useTime } from './playback'
import { PropRow } from './Props'
import {
  addEffect,
  addMarker,
  allProps,
  applyPreset,
  clampIn,
  clampOut,
  closeTab,
  comp,
  easeKeys,
  editComp,
  editLayers,
  get,
  importMedia,
  moveKeys,
  openComp,
  placeAssets,
  placeComp,
  reorder,
  seek,
  set,
  setMatte,
  setParent,
  snapT,
  toast,
  useS,
} from './store'
import { PRESETS } from '../core/presets'
import { layerMenu, tc } from './Viewer'
import { MateHeads } from '../cloud/Cloud'
import { openTeam, TeamMarks } from '../cloud/Team'

export const BLENDS: [BlendMode, string][] = [
  ['normal', 'Normal'],
  ['add', 'Add'],
  ['screen', 'Screen'],
  ['multiply', 'Multiply'],
  ['overlay', 'Overlay'],
  ['softLight', 'Soft light'],
  ['hardLight', 'Hard light'],
  ['lighten', 'Lighten'],
  ['darken', 'Darken'],
  ['colorDodge', 'Color dodge'],
  ['colorBurn', 'Color burn'],
  ['difference', 'Difference'],
  ['exclusion', 'Exclusion'],
  ['subtract', 'Subtract'],
  ['hue', 'Hue'],
  ['saturation', 'Saturation'],
  ['color', 'Color'],
  ['luminosity', 'Luminosity'],
]
const HEAD = 460,
  ROW = 28,
  SUB = 23
interface Sub {
  r?: PropRef
  p?: Prop
  name: string
  head?: boolean
}
function subRows(l: Layer, mode?: string): Sub[] {
  if (!mode) return []
  const o: Sub[] = [],
    names = shownProps(l),
    P = (n: string): Sub => ({ r: { layer: l.id, group: 'p', name: n }, p: l.p[n], name: PROP_NAMES[n] ?? n })
  if (mode.startsWith('p:')) {
    for (const n of mode.slice(2).split(',')) if (names.includes(n)) o.push(P(n))
    return o
  }
  for (const n of names) if (mode === 'all' ? !(l.type === 'audio' && n === 'speed' && false) : animated(l.p[n])) o.push(P(n))
  for (const m of l.masks)
    for (const n in m.p)
      if (animated(m.p[n]) || (mode === 'all' && n === 'feather'))
        o.push({ r: { layer: l.id, group: 'mask', item: m.id, name: n }, p: m.p[n], name: `${m.name}: ${PROP_NAMES[n] ?? n}` })
  for (const e of l.effects) {
    const d = FX[e.type]
    if (!d) continue
    const a = d.params.filter(q => animated(e.p[q.id]))
    if (mode === 'all' && !a.length) o.push({ name: d.name, head: true })
    for (const q of a) o.push({ r: { layer: l.id, group: 'fx', item: e.id, name: q.id }, p: e.p[q.id], name: `${d.name}: ${q.name}` })
  }
  return o
}

// ---- clip pictures and waveforms ---------------------------------------
const waves = new Map<string, Float32Array | null>(),
  thumbs = new Map<string, { t: number; c: ImageBitmap }[] | null>(),
  subs = new Set<() => void>()
const ping = () => subs.forEach(f => f())
function wave(a: Asset) {
  if (!waves.has(a.id)) {
    waves.set(a.id, null)
    peaks(a)
      .then(p => {
        waves.set(a.id, p)
        ping()
      })
      .catch(() => {})
  }
  return waves.get(a.id)
}
function thumb(a: Asset) {
  if (!thumbs.has(a.id)) {
    thumbs.set(a.id, null)
    void (async () => {
      try {
        if (a.kind === 'image') {
          const b = await createImageBitmap(await assetBlob(a), {
            resizeHeight: 88,
            resizeWidth: Math.max(1, Math.round((88 * a.w) / a.h)),
            resizeQuality: 'high',
          })
          thumbs.set(a.id, [{ t: 0, c: b }])
          return ping()
        }
        const m = await openMedia(a)
        if (!m.video) return
        const k = new CanvasSink(m.video, { height: 44, fit: 'contain', poolSize: 0 } as any),
          n = Math.min(40, Math.max(3, Math.ceil(a.dur / 1.5))),
          list: { t: number; c: ImageBitmap }[] = []
        for await (const f of k.canvasesAtTimestamps(Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * a.dur)))
          if (f) list.push({ t: f.timestamp, c: await createImageBitmap(f.canvas as HTMLCanvasElement) })
        thumbs.set(a.id, list)
        ping()
      } catch {
        /* bars stay plain */
      }
    })()
  }
  return thumbs.get(a.id)
}
export const BarArt = memo(function BarArt({
  l,
  a,
  w,
  x0,
  pps,
  h = ROW - 6,
}: {
  l: Layer
  a: Asset
  w: number
  x0: number
  pps: number
  h?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick(x => x + 1)
    subs.add(f)
    return () => {
      subs.delete(f)
    }
  }, [])
  const ok = available(a),
    pk = a.hasAudio && ok ? wave(a) : null,
    th = a.kind !== 'audio' && l.type !== 'audio' && ok ? thumb(a) : null
  useLayoutEffect(() => {
    const c = ref.current
    if (!c) return
    const W = Math.max(1, Math.min(4000, Math.round(w))),
      H = h
    c.width = W
    c.height = H
    const x = c.getContext('2d')!,
      at = (px: number) => sourceTime(l, l.in + (px + x0) / pps, a.dur)
    if (th?.length) {
      const tw = (th[0].c.width / th[0].c.height) * H,
        first = Math.floor(x0 / tw) * tw - x0
      x.globalAlpha = 0.85
      for (let px = first; px < W; px += tw) {
        const s = at(Math.max(0, px + tw / 2))
        let b = th[0]
        for (const q of th) if (Math.abs(q.t - s) < Math.abs(b.t - s)) b = q
        x.drawImage(b.c, px, 0, tw, H)
      }
      x.globalAlpha = 1
      x.fillStyle = 'rgba(12,14,18,.34)'
      x.fillRect(0, 0, W, H)
    }
    if (pk) {
      const base = th ? H : H / 2,
        k = th ? H * 0.55 : H * 0.46
      x.fillStyle = th ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.62)'
      for (let px = 0; px < W; px++) {
        const i0 = Math.floor(at(px) * 50),
          i1 = Math.max(i0 + 1, Math.floor(at(px + 1) * 50))
        let m = 0
        for (let i = Math.max(0, i0); i < Math.min(pk.length, i1); i++) m = Math.max(m, pk[i])
        const h = Math.max(0.5, m * k)
        th ? x.fillRect(px, base - h, 1, h) : x.fillRect(px, base - h, 1, h * 2)
      }
    }
  }, [l, a, w, x0, pps, pk, th, h])
  return <canvas ref={ref} className="art" />
})

/** Times worth snapping to. */
function targets(c: Comp, skip: string[]): number[] {
  const o = [0, c.dur, get().time, ...c.markers.map(m => m.t)]
  for (const l of c.layers) if (!skip.includes(l.id)) o.push(l.in, l.out)
  return o
}
function snapTo(t: number, list: number[], pps: number): number {
  if (!get().snap) return t
  let b = t,
    d = 8 / pps
  for (const x of list)
    if (Math.abs(x - t) < d) {
      d = Math.abs(x - t)
      b = x
    }
  return b
}

function Bar({ l, c, pps, sel, vw, scroll }: { l: Layer; c: Comp; pps: number; sel: boolean; vw: number; scroll: number }) {
  const asset = useS(s => (l.asset ? s.project.assets[l.asset] : undefined))
  const pick = (e: React.PointerEvent) => {
    const s = get().sel
    if (e.shiftKey || e.ctrlKey) set({ sel: s.includes(l.id) ? s.filter(i => i !== l.id) : [...s, l.id], keys: [], fx: null, mask: null })
    else if (!s.includes(l.id)) set({ sel: [l.id], keys: [], fx: null, mask: null, tab: 'fx' })
    else set({ keys: [], fx: null, mask: null })
  }
  const move = (e: React.PointerEvent) => {
    if (e.button) return
    e.stopPropagation()
    pick(e)
    if (l.locked) return
    const ids = get().sel.includes(l.id) ? get().sel : [l.id],
      base = new Map(
        comp()
          .layers.filter(x => ids.includes(x.id))
          .map(x => [x.id, { s: x.start, i: x.in, o: x.out }]),
      ),
      list = targets(c, ids)
    drag(
      e,
      dx => {
        let d = dx / pps
        const a = snapTo(l.in + d, list, pps) - l.in,
          b = snapTo(l.out + d, list, pps) - l.out
        d = Math.abs(a - d) > 1e-9 && (Math.abs(a - d) <= Math.abs(b - d) || Math.abs(b - d) < 1e-9) ? a : Math.abs(b - d) > 1e-9 ? b : d
        const f = snapT(l.in + d, c) - l.in
        editLayers(
          'Move layer',
          ids,
          x => {
            const q = base.get(x.id)!
            x.start = q.s + f
            x.in = q.i + f
            x.out = q.o + f
          },
          'mv',
        )
      },
      undefined,
      'grabbing',
    )
  }
  const trim = (side: 'in' | 'out') => (e: React.PointerEvent) => {
    if (e.button) return
    e.stopPropagation()
    if (!get().sel.includes(l.id)) set({ sel: [l.id], keys: [] })
    if (l.locked) return
    const ids = get().sel,
      base = new Map(
        comp()
          .layers.filter(x => ids.includes(x.id))
          .map(x => [x.id, x[side]]),
      ),
      list = targets(c, [l.id]),
      f = 1 / c.fps
    drag(
      e,
      dx => {
        const d = snapT(snapTo(l[side] + dx / pps, list, pps), c) - l[side]
        editLayers(
          'Trim',
          ids,
          x => {
            const v = base.get(x.id)! + d
            if (side === 'in') x.in = Math.min(x.out - f, clampIn(x as Layer, v))
            else x.out = Math.max(x.in + f, clampOut(x as Layer, v))
          },
          'tr' + side,
        )
      },
      undefined,
      'ew-resize',
    )
  }
  const x = l.in * pps - scroll,
    w = (l.out - l.in) * pps,
    cl = Math.max(0, -x),
    cw = Math.min(w - cl, vw - Math.max(0, x))
  if (x + w < 0 || x > vw) return null
  return (
    <div
      className={cx('bar', sel && 'sel', l.locked && 'lk', !l.visible && l.type !== 'audio' && 'off')}
      style={{ left: x, width: Math.max(3, w), '--c': LABELS[l.color] } as any}
      onPointerDown={move}
      onDoubleClick={() => l.comp && openComp(l.comp)}
    >
      {asset && cw > 6 && (
        <div className="aw" style={{ left: cl, width: cw }}>
          <BarArt l={l} a={asset} w={cw} x0={cl} pps={pps} />
        </div>
      )}
      <span className="bn" style={{ left: cl + 9 }}>
        {l.name}
        {animated(l.p.speed) || l.remapOn ? (
          <em>velocity</em>
        ) : l.p.speed && l.p.speed.v !== 100 ? (
          <em>{(l.p.speed.v as number) / 100}x</em>
        ) : null}
      </span>
      <i className="eg l" onPointerDown={trim('in')} />
      <i className="eg r" onPointerDown={trim('out')} />
    </div>
  )
}
function Keys({ l, p, r, pps, scroll, sel }: { l: Layer; p: Prop; r: PropRef; pps: number; scroll: number; sel: string[] }) {
  return (
    <>
      {p.k?.map((k: Key) => {
        const x = (k.t + l.start) * pps - scroll,
          on = sel.includes(k.id),
          ez = k.hold ? 'hold' : k.e[0] === k.e[1] && k.e[2] === k.e[3] ? '' : 'ez'
        return (
          <i
            key={k.id}
            className={cx('key', on && 'on', ez)}
            style={{ left: x }}
            title={tc(k.t + l.start, comp().fps)}
            onPointerDown={e => {
              if (e.button) return
              e.stopPropagation()
              let ids = get().keys
              if (e.shiftKey) ids = ids.includes(k.id) ? ids.filter(i => i !== k.id) : [...ids, k.id]
              else if (!ids.includes(k.id)) ids = [k.id]
              set({ keys: ids, sel: get().sel.includes(l.id) ? get().sel : [l.id], active: r })
              if (l.locked) return
              const base = new Map<string, number>()
              for (const y of comp().layers)
                for (const [, q] of allProps(y)) for (const z of q.k ?? []) if (ids.includes(z.id)) base.set(z.id, z.t)
              const list = targets(comp(), [])
              drag(
                e,
                dx => {
                  const T = k.t + l.start,
                    d = snapT(snapTo(T + dx / pps, list, pps)) - T
                  moveKeys(base, d)
                },
                m => {
                  if (!m && !e.shiftKey) seek(k.t + l.start)
                },
                'ew-resize',
              )
            }}
            onContextMenu={e => {
              e.preventDefault()
              e.stopPropagation()
              if (!get().keys.includes(k.id)) set({ keys: [k.id] })
              popup(keyMenu(r), e.clientX, e.clientY)
            }}
          />
        )
      })}
    </>
  )
}
export const keyMenu = (r?: PropRef) => [
  { label: 'Easy ease', key: 'F9', run: () => easeKeys([0.33, 0, 0.67, 1]) },
  { label: 'Ease in', run: () => easeKeys('in') },
  { label: 'Ease out', run: () => easeKeys('out') },
  { label: 'Snap', run: () => easeKeys([0.85, 0, 0.15, 1]) },
  { label: 'Overshoot', run: () => easeKeys([0.34, 1.56, 0.64, 1]) },
  { label: 'Linear', run: () => easeKeys([0, 0, 1, 1]) },
  { label: 'Hold', run: () => easeKeys('hold') },
  '-' as const,
  ...(r ? [{ label: 'Open in graph editor', run: () => set({ active: r, graph: true }) }] : []),
  { label: 'Delete', key: 'Del', run: () => import('./store').then(s => s.deleteKeys()) },
]

function Name({ l }: { l: Layer }) {
  const [ed, setEd] = useState<string | null>(null)
  const done = () => {
    if (ed?.trim()) {
      const n = ed.trim()
      editComp('Rename', c => {
        c.layers.find(x => x.id === l.id)!.name = n
      })
    }
    setEd(null)
  }
  return ed !== null ? (
    <input
      className="ren"
      autoFocus
      value={ed}
      onFocus={e => e.target.select()}
      onChange={e => setEd(e.target.value)}
      onBlur={done}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Enter') done()
        if (e.key === 'Escape') setEd(null)
      }}
      onPointerDown={e => e.stopPropagation()}
    />
  ) : (
    <span
      className="ln"
      title={`${l.name} (double-click to rename)`}
      onDoubleClick={e => {
        e.stopPropagation()
        setEd(l.name)
      }}
    >
      {l.name}
    </span>
  )
}
const Head = memo(function Head({ l, i, c, sel, open }: { l: Layer; i: number; c: Comp; sel: boolean; open: boolean }) {
  const tog = (label: string, fn: (x: Layer) => void) => {
    const ids = sel ? get().sel : [l.id]
    editComp(label, k => {
      for (const x of k.layers) if (ids.includes(x.id)) fn(x)
    })
  }
  const pic = !['audio', 'camera', 'null'].includes(l.type),
    av = l.type === 'audio' || (l.asset ? get().project.assets[l.asset]?.hasAudio : !!l.comp)
  return (
    <div
      className={cx('lh', sel && 'sel')}
      onPointerDown={e => {
        if (e.button) return
        const s = get().sel
        if (e.shiftKey && s.length) {
          const a = c.layers.findIndex(x => x.id === s[0]),
            [p, q] = a < i ? [a, i] : [i, a]
          set({
            sel: [
              s[0],
              ...c.layers
                .slice(p, q + 1)
                .map(x => x.id)
                .filter(x => x !== s[0]),
            ],
          })
        } else if (e.ctrlKey) set({ sel: s.includes(l.id) ? s.filter(x => x !== l.id) : [...s, l.id] })
        else if (!s.includes(l.id) || s.length === 1) set({ sel: [l.id], tab: 'fx' })
        set({ fx: null, mask: null, keys: [] })
      }}
      onContextMenu={e => {
        e.preventDefault()
        if (!get().sel.includes(l.id)) set({ sel: [l.id] })
        popup(layerMenu(true), e.clientX, e.clientY)
      }}
    >
      <Btn
        title={l.type === 'audio' ? 'Sound only' : l.visible ? 'Hide' : 'Show'}
        disabled={l.type === 'audio'}
        onClick={() => {
          const v = !l.visible
          tog('Visibility', x => {
            x.visible = v
          })
        }}
      >
        {l.type === 'audio' ? null : l.visible ? <Eye size={13} /> : <EyeOff size={13} className="no" />}
      </Btn>
      <Btn
        title={l.audio ? 'Mute' : 'Unmute'}
        disabled={!av}
        onClick={() => {
          const v = !l.audio
          tog('Sound', x => {
            x.audio = v
          })
        }}
      >
        {av ? l.audio ? <Volume2 size={13} /> : <VolumeX size={13} className="no" /> : null}
      </Btn>
      <Btn
        title="Solo: show only this"
        on={l.solo}
        onClick={() => {
          const v = !l.solo
          tog('Solo', x => {
            x.solo = v
          })
        }}
      >
        <Headphones size={12} />
      </Btn>
      <Btn
        title={l.locked ? 'Unlock' : 'Lock'}
        on={l.locked}
        onClick={() => {
          const v = !l.locked
          tog('Lock', x => {
            x.locked = v
          })
        }}
      >
        {l.locked ? <Lock size={12} /> : <LockOpen size={12} />}
      </Btn>
      <button
        className="lc"
        title="Label color"
        style={{ background: LABELS[l.color] }}
        onClick={() =>
          tog('Label', x => {
            x.color = (l.color + 1) % LABELS.length
          })
        }
      />
      <Btn title={open ? 'Fold' : 'Unfold'} onClick={() => set(s => ({ twirl: { ...s.twirl, [l.id]: (open ? '' : 'all') as any } }))}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </Btn>
      <span
        className="li-n"
        draggable
        onDragStart={e => {
          e.stopPropagation()
          e.dataTransfer.setData('ea/layer', l.id)
        }}
      >
        {i + 1}
      </span>
      <Name l={l} />
      <Btn
        title="Effects on or off"
        on={l.fx && l.effects.length > 0}
        disabled={!l.effects.length}
        onClick={() => {
          const v = !l.fx
          tog('Effects', x => {
            x.fx = v
          })
        }}
      >
        <b className="fxi">fx</b>
      </Btn>
      <Btn
        title="Motion blur"
        on={l.motionBlur}
        disabled={!pic}
        onClick={() => {
          const v = !l.motionBlur
          tog('Motion blur', x => {
            x.motionBlur = v
          })
        }}
      >
        <Wind size={12} />
      </Btn>
      <Btn
        title="3D layer"
        on={l.threeD}
        disabled={!pic || l.type === 'adjust' || l.type === 'mesh'}
        onClick={() => {
          const v = !l.threeD
          tog('3D layer', x => {
            x.threeD = v
          })
        }}
      >
        <Box size={12} />
      </Btn>
      {pic ? (
        <Pick
          className="md"
          v={l.blend}
          label="Blend mode"
          opts={BLENDS}
          on={v =>
            tog('Blend mode', x => {
              x.blend = v
            })
          }
        />
      ) : (
        <span className="md" />
      )}
      {l.type !== 'audio' && l.type !== 'adjust' ? (
        <select
          className={cx('pick par', l.parent && 'has')}
          aria-label="Parent"
          title="Parent: follow another layer"
          value={l.parent ?? ''}
          onPointerDown={e => e.stopPropagation()}
          onChange={e => {
            setParent(l.id, e.target.value || undefined)
            e.currentTarget.blur()
          }}
        >
          <option value="">No parent</option>
          {c.layers.map((x, k) =>
            x.id !== l.id && x.p.pos && x.type !== 'camera' && x.type !== 'adjust' ? (
              <option key={x.id} value={x.id}>
                {k + 1}. {x.name}
              </option>
            ) : null,
          )}
        </select>
      ) : (
        <span className="par" />
      )}
    </div>
  )
})
export const matteItems = (l: Layer) => {
  const c = comp(),
    i = c.layers.findIndex(x => x.id === l.id),
    pic = c.layers.filter(x => x.id !== l.id && !['audio', 'camera', 'null', 'adjust'].includes(x.type)),
    above = c.layers[i - 1]
  return [
    { label: 'None', check: !l.matte, run: () => setMatte(l.id) },
    '-' as const,
    ...pic.slice(0, 20).map(x => ({
      label: x.name + (x === above ? ' (above)' : ''),
      check: l.matte?.layer === x.id,
      sub: (
        [
          ['alpha', 'Its shape'],
          ['alphaInv', 'Its shape, inverted'],
          ['luma', 'Its brightness'],
          ['lumaInv', 'Its brightness, inverted'],
        ] as [MatteMode, string][]
      ).map(([m, n]) => ({ label: n, check: l.matte?.layer === x.id && l.matte.mode === m, run: () => setMatte(l.id, x.id, m) })),
    })),
  ]
}

const NICE = [1 / 60, 1 / 30, 1 / 12, 1 / 6, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
function Ruler({ c, pps, scroll, w }: { c: Comp; pps: number; scroll: number; w: number }) {
  usePreviewTick()
  const st = NICE.find(n => n * pps >= 74) ?? 600,
    a = Math.max(0, Math.floor(scroll / pps / st)),
    n = Math.ceil(w / pps / st) + 1,
    ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const cv = ref.current!
    cv.width = Math.max(1, w)
    cv.height = 3
    const x = cv.getContext('2d')!
    x.fillStyle = '#3fbf7f'
    for (const f of preview.frames()) {
      const p = (f / c.fps) * pps - scroll
      if (p > -2 && p < w) x.fillRect(p, 0, Math.max(1, pps / c.fps + 0.5), 3)
    }
  })
  const scrub = (e: React.PointerEvent) => {
    if (e.button) return
    const b = e.currentTarget.getBoundingClientRect(),
      go = (x: number) => seek((x - b.left + get().scroll) / get().pps),
      was = get().playing
    if (was) preview.pause()
    go(e.clientX)
    drag(e, (_a, _b, ev) => go(ev.clientX))
  }
  const work = (i: 0 | 1) => (e: React.PointerEvent) => {
    e.stopPropagation()
    const w0 = c.work[i]
    drag(
      e,
      dx => {
        const v = snapT(w0 + dx / pps, c)
        editComp(
          'Work area',
          k => {
            k.work[i] = i ? Math.max(k.work[0] + 2 / k.fps, Math.min(k.dur, v)) : Math.max(0, Math.min(k.work[1] - 2 / k.fps, v))
          },
          'work',
        )
      },
      undefined,
      'ew-resize',
    )
  }
  return (
    <div
      className="ruler"
      onPointerDown={scrub}
      onContextMenu={e => {
        e.preventDefault()
        const t = snapT((e.clientX - e.currentTarget.getBoundingClientRect().left + scroll) / pps)
        popup(
          [
            { label: 'Add marker here', run: () => addMarker(t) },
            {
              label: 'Write a note here',
              key: 'Shift+N',
              run: () => {
                seek(t)
                openTeam('notes')
              },
            },
            {
              label: 'Start work area here',
              key: 'B',
              run: () =>
                editComp('Work area', k => {
                  k.work[0] = Math.min(t, k.work[1] - 0.1)
                }),
            },
            {
              label: 'End work area here',
              key: 'N',
              run: () =>
                editComp('Work area', k => {
                  k.work[1] = Math.max(t, k.work[0] + 0.1)
                }),
            },
            {
              label: 'Reset work area',
              run: () =>
                editComp('Work area', k => {
                  k.work = [0, k.dur]
                }),
            },
            '-',
            {
              label: 'Remove beat markers',
              off: !c.markers.some(m => m.kind === 'beat'),
              run: () =>
                editComp('Clear beats', k => {
                  k.markers = k.markers.filter(m => m.kind !== 'beat')
                }),
            },
            {
              label: 'Remove all markers',
              off: !c.markers.length,
              run: () =>
                editComp('Clear markers', k => {
                  k.markers = []
                }),
            },
          ],
          e.clientX,
          e.clientY,
        )
      }}
    >
      <div className="work" style={{ left: c.work[0] * pps - scroll, width: (c.work[1] - c.work[0]) * pps }}>
        <i onPointerDown={work(0)} />
        <i onPointerDown={work(1)} />
      </div>
      {Array.from({ length: n + 1 }, (_, i) => (a + i) * st).map(t => (
        <span key={t} className="tk" style={{ left: t * pps - scroll }}>
          {st >= 0.5
            ? t >= 60
              ? `${Math.floor(t / 60)}:${String(Math.round((t % 60) * 10) / 10).padStart(2, '0')}`
              : `${Math.round(t * 10) / 10}s`
            : tc(t, c.fps).slice(3)}
        </span>
      ))}
      {c.markers.map((m, i) => {
        const x = m.t * pps - scroll
        return x > -4 && x < w + 4 && <i key={i} className={cx('mark', m.kind)} style={{ left: x }} />
      })}
      <TeamMarks c={c} x={t => t * pps - scroll} w={w} />
      <canvas ref={ref} className="cachebar" />
    </div>
  )
}
function Playhead({ h }: { h: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const f = () => {
      const s = get()
      if (ref.current) {
        const x = s.time * s.pps - s.scroll
        ref.current.style.transform = `translateX(${x}px)`
        ref.current.style.visibility = x < -1 ? 'hidden' : 'visible'
      }
    }
    f()
    return useS.subscribe(f)
  }, [])
  return (
    <div className="ph" ref={ref} style={{ height: h }}>
      <b />
    </div>
  )
}
const Clock = () => {
  const t = useTime(),
    f = comp().fps
  return (
    <span className="clock" title="Current time">
      {tc(t, f)}
    </span>
  )
}

export function Timeline() {
  const c = useS(s => s.project.comps[s.comp]),
    sel = useS(s => s.sel),
    keys = useS(s => s.keys),
    pps = useS(s => s.pps),
    scroll = useS(s => s.scroll),
    twirl = useS(s => s.twirl) as Record<string, any>,
    open = useS(s => s.open),
    comps = useS(s => s.project.comps),
    graph = useS(s => s.graph),
    snap = useS(s => s.snap),
    t = useTime()
  const right = useRef<HTMLDivElement>(null),
    body = useRef<HTMLDivElement>(null),
    [w, setW] = useState(800),
    [h, setH] = useState(200),
    [ins, setIns] = useState(-1),
    [mq, setMq] = useState<number[] | null>(null)
  useEffect(() => {
    const o = new ResizeObserver(() => {
      setW(right.current!.clientWidth)
      setH(body.current!.clientHeight)
    })
    o.observe(right.current!)
    o.observe(body.current!)
    return () => o.disconnect()
  }, [])
  const maxS = (p = pps) => Math.max(0, (c.dur + 1) * p - w)
  const zoom = (k: number, at = w / 2) => {
    const s = get(),
      T = (s.scroll + at) / s.pps,
      n = Math.max(2, Math.min(3000, s.pps * k))
    set({ pps: n, scroll: Math.max(0, Math.min(Math.max(0, (c.dur + 1) * n - w), T * n - at)) })
  }
  const zoomFit = () => {
    const n = Math.max(2, (w - 30) / c.dur)
    set({ pps: n, scroll: 0 })
  }
  useEffect(zoomFit, [c.id, w > 0 && c.dur])
  useEffect(() => {
    const el = body.current!.parentElement!,
      f = (e: WheelEvent) => {
        const over = e.clientX - right.current!.getBoundingClientRect().left
        if (e.ctrlKey || e.altKey) {
          e.preventDefault()
          zoom(Math.exp(-e.deltaY * 0.002), Math.max(0, over))
        } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          e.preventDefault()
          set(s => ({ scroll: Math.max(0, Math.min(maxS(s.pps), s.scroll + (e.deltaX || e.deltaY))) }))
        }
      }
    el.addEventListener('wheel', f, { passive: false })
    return () => el.removeEventListener('wheel', f)
  })
  // keep the playhead in sight while playing
  useEffect(
    () =>
      useS.subscribe((s, p) => {
        if (s.time !== p.time && s.playing && s.follow) {
          const x = s.time * s.pps - s.scroll
          if (x > w - 20 || x < 0) set({ scroll: Math.max(0, Math.min(maxS(s.pps), s.time * s.pps - 60)) })
        }
      }),
    [w, c.dur],
  )
  const rows = c.layers.map((l, i) => ({ l, i, subs: subRows(l, twirl[l.id]) }))
  const dropAt = (e: React.DragEvent) => {
    const els = [...body.current!.querySelectorAll('.lr')]
    for (let i = 0; i < els.length; i++) {
      const b = els[i].getBoundingClientRect()
      if (e.clientY < b.top + ROW / 2) return i
    }
    return els.length
  }
  const drop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIns(-1)
    const g = (k: string) => e.dataTransfer.getData(k),
      b = right.current!.getBoundingClientRect(),
      T = e.clientX > b.left ? Math.max(0, snapT((e.clientX - b.left + scroll) / pps)) : get().time,
      el = (e.target as Element).closest?.('.lr') as HTMLElement | null,
      on = el?.dataset.id
    if (g('ea/layer')) return reorder(get().sel.includes(g('ea/layer')) ? get().sel : [g('ea/layer')], dropAt(e))
    if (g('ea/asset')) return placeAssets([g('ea/asset')], T)
    if (g('ea/comp')) return placeComp(g('ea/comp'), T)
    if (g('ea/newfx')) return on ? addEffect(g('ea/newfx'), [on]) : toast('Drop the effect on a layer')
    if (g('ea/preset')) {
      const p = [...PRESETS, ...get().userPresets].find(p => p.id === g('ea/preset'))
      return p && on ? applyPreset(p, [on]) : undefined
    }
    if (e.dataTransfer.files.length) void importMedia([...e.dataTransfer.files]).then(ids => ids?.length && placeAssets(ids, T))
  }
  /** Box-select keyframes, or layers when no keyframe rows are open. */
  const marquee = (e: React.PointerEvent) => {
    if (e.button) return
    ;(document.activeElement as HTMLElement)?.blur?.()
    const B = body.current!.getBoundingClientRect(),
      x0 = e.clientX,
      y0 = e.clientY
    let m: number[] | null = null
    drag(
      e,
      (_a, _b, ev) => {
        m = [
          Math.min(x0, ev.clientX) - B.left,
          Math.min(y0, ev.clientY) - B.top + body.current!.scrollTop,
          Math.abs(ev.clientX - x0),
          Math.abs(ev.clientY - y0),
        ]
        setMq(m)
      },
      moved => {
        setMq(null)
        if (!moved || !m) {
          if (!e.shiftKey) set({ sel: [], keys: [], fx: null, mask: null })
          return
        }
        const L = m[0] + B.left,
          T = m[1] + B.top - body.current!.scrollTop,
          R = L + m[2],
          D = T + m[3],
          X = right.current!.getBoundingClientRect().left,
          found: string[] = [],
          keyRows = [...body.current!.querySelectorAll<HTMLElement>('.r2[data-ref]')]
            .filter(r => {
              const b = r.getBoundingClientRect()
              return b.bottom > T && b.top < D
            })
            .map(r => r.dataset.ref!)
        for (const l of c.layers)
          for (const [r, p] of allProps(l))
            if (keyRows.includes(`${l.id}/${r.group}/${r.item ?? ''}/${r.name}`))
              for (const k of p.k ?? []) {
                const x = (k.t + l.start) * pps - scroll + X
                if (x > L && x < R) found.push(k.id)
              }
        if (found.length) return set({ keys: found })
        set({
          keys: [],
          sel: [...body.current!.querySelectorAll<HTMLElement>('.lr')]
            .filter(r => {
              const b = r.querySelector('.bar')?.getBoundingClientRect()
              return b && b.right > L && b.left < R && b.bottom > T && b.top < D
            })
            .map(r => r.dataset.id!),
        })
      },
    )
  }
  return (
    <div className="tl">
      <div className="tabsb">
        <div className="ct" role="tablist">
          {open.map(
            i =>
              comps[i] && (
                <span key={i} className={cx('tab', i === c.id && 'on')}>
                  <button role="tab" aria-selected={i === c.id} onClick={() => i !== c.id && openComp(i)}>
                    {comps[i].name}
                  </button>
                  {open.length > 1 && (
                    <Btn title="Close tab" onClick={() => closeTab(i)}>
                      <X size={11} />
                    </Btn>
                  )}
                </span>
              ),
          )}
        </div>
        <span className="sp" />
        <Btn title="Snap to edges, beats and the playhead" on={snap} onClick={() => set({ snap: !snap })}>
          <Magnet size={14} />
        </Btn>
        <Btn title="Add or remove a marker (M)" onClick={() => addMarker()}>
          <Flag size={14} />
        </Btn>
        <button
          className={cx('b2', graph && 'on')}
          aria-pressed={graph}
          title="Graph editor (Shift+F3)"
          onClick={() => set({ graph: !graph })}
        >
          <Spline size={13} />
          Graph
        </button>
        <span className="zm">
          <Btn title="Zoom out" onClick={() => zoom(1 / 1.4)}>
            <Minus size={13} />
          </Btn>
          <input
            type="range"
            aria-label="Timeline zoom"
            min={Math.log(2)}
            max={Math.log(3000)}
            step={0.01}
            value={Math.log(pps)}
            onChange={e => zoom(Math.exp(+e.target.value) / pps, Math.max(0, Math.min(w, get().time * pps - scroll)))}
          />
          <Btn title="Zoom in" onClick={() => zoom(1.4)}>
            <Plus size={13} />
          </Btn>
          <button className="chip" onClick={zoomFit}>
            Fit
          </button>
        </span>
      </div>
      <div
        className="tlg"
        onDragOver={e => {
          e.preventDefault()
          if (e.dataTransfer.types.includes('ea/layer')) setIns(dropAt(e))
        }}
        onDragLeave={() => setIns(-1)}
        onDrop={drop}
      >
        <div className="thead">
          <div className="thl" style={{ width: HEAD }}>
            <Clock />
            <span className="sp" />
            <span className="cl m">Mode</span>
            <span className="cl p">Parent</span>
          </div>
          <div className="thr" ref={right}>
            <Ruler c={c} pps={pps} scroll={scroll} w={w} />
          </div>
        </div>
        {graph ? (
          <div className="gwrap" ref={body}>
            <div className="gl" style={{ width: HEAD }}>
              <GraphList c={c} t={t} />
            </div>
            <Graph w={w} h={h} />
          </div>
        ) : (
          <div
            className="tbody"
            ref={body}
            onPointerDown={e => {
              if ((e.target as Element).closest('.trk,.tbody') && !(e.target as Element).closest('.lh,.bar,.key,.prop')) marquee(e)
            }}
          >
            {rows.map(({ l, i, subs }) => (
              <div
                key={l.id}
                className={cx('lr', ins === i && 'ins', ins === rows.length && i === rows.length - 1 && 'insb')}
                data-id={l.id}
              >
                <div className="r1">
                  <div style={{ width: HEAD }}>
                    <Head l={l} i={i} c={c} sel={sel.includes(l.id)} open={!!twirl[l.id]} />
                  </div>
                  <div className="trk">
                    <Beats c={c} pps={pps} scroll={scroll} w={w} />
                    <Bar l={l} c={c} pps={pps} sel={sel.includes(l.id)} vw={w} scroll={scroll} />
                    {!twirl[l.id] && <Ticks l={l} pps={pps} scroll={scroll} />}
                  </div>
                </div>
                {subs.map((s, k) => (
                  <div
                    key={k}
                    className="r2"
                    style={{ height: SUB }}
                    data-ref={s.r && `${l.id}/${s.r.group}/${s.r.item ?? ''}/${s.r.name}`}
                  >
                    <div style={{ width: HEAD }}>
                      {s.r ? (
                        <PropRow
                          compact
                          l={l}
                          t={t}
                          r={s.r}
                          p={s.p!}
                          name={s.name}
                          m={
                            s.r.group === 'fx'
                              ? undefined
                              : s.r.name === 'scale' && s.r.group === 'mask'
                                ? { kind: 'num', step: 1, unit: '%' }
                                : meta(s.r.name)
                          }
                          param={
                            s.r.group === 'fx'
                              ? FX[l.effects.find(e => e.id === s.r!.item)!.type].params.find(q => q.id === s.r!.name)
                              : undefined
                          }
                        />
                      ) : (
                        <span className="fxh">
                          <b className="fxi">fx</b>
                          {s.name}
                        </span>
                      )}
                    </div>
                    <div className="trk sr2">{s.r && <Keys l={l} p={s.p!} r={s.r} pps={pps} scroll={scroll} sel={keys} />}</div>
                  </div>
                ))}
              </div>
            ))}
            {!rows.length && <div className="tempty">Drag clips and songs here. Layers higher in the list sit in front.</div>}
            {mq && <div className="mq" style={{ left: mq[0], top: mq[1], width: mq[2], height: mq[3] }} />}
          </div>
        )}
        <div className="phw" style={{ left: HEAD, width: w }}>
          <MateHeads xOf={t => t * pps - scroll} />
          <Playhead h={h + 34} />
        </div>
      </div>
      <div className="hs" style={{ marginLeft: HEAD }}>
        <HScroll total={(c.dur + 1) * pps} w={w} />
      </div>
    </div>
  )
}
const Beats = memo(({ c, pps, scroll, w }: { c: Comp; pps: number; scroll: number; w: number }) => (
  <>
    {c.markers.map((m, i) => {
      const x = m.t * pps - scroll
      return x >= 0 && x < w ? <i key={i} className="bl" style={{ left: x }} /> : null
    })}
  </>
))
/** Keyframe hints on a folded layer. */
const Ticks = memo(({ l, pps, scroll }: { l: Layer; pps: number; scroll: number }) => {
  const s = new Set<number>()
  for (const [, p] of allProps(l)) for (const k of p.k ?? []) s.add(Math.round((k.t + l.start) * pps - scroll))
  return (
    <>
      {[...s].slice(0, 400).map(x => (
        <i key={x} className="tick" style={{ left: x }} />
      ))}
    </>
  )
})
function HScroll({ total, w }: { total: number; w: number }) {
  const s = useS(x => x.scroll),
    k = Math.min(1, w / total)
  if (k >= 1) return null
  return (
    <i
      style={{ left: s * k, width: Math.max(30, w * k) }}
      onPointerDown={e => {
        const s0 = s
        drag(e, dx => set({ scroll: Math.max(0, Math.min(total - w, s0 + dx / k)) }))
      }}
    />
  )
}
function GraphList({ c, t }: { c: Comp; t: number }) {
  const sel = useS(s => s.sel),
    rows = c.layers.filter(l => sel.includes(l.id)).flatMap(l => subRows(l, 'anim').map(s => ({ l, s }))),
    all = rows.length ? rows : c.layers.flatMap(l => subRows(l, 'anim').map(s => ({ l, s })))
  if (!all.length) return <p className="note">Nothing is animated yet. Press a stopwatch next to a property to add its first keyframe.</p>
  return (
    <>
      {all.map(
        ({ l, s }) =>
          s.r && (
            <div key={`${l.id}${s.r.group}${s.r.item}${s.r.name}`} className="gr">
              <small>{l.name}</small>
              <PropRow
                compact
                l={l}
                t={t}
                r={s.r}
                p={s.p!}
                name={s.name}
                m={s.r.group === 'fx' ? undefined : meta(s.r.name)}
                param={
                  s.r.group === 'fx' ? FX[l.effects.find(e => e.id === s.r!.item)!.type].params.find(q => q.id === s.r!.name) : undefined
                }
              />
            </div>
          ),
      )}
    </>
  )
}
void ALL_FORMATS
void BlobSource
void Input
