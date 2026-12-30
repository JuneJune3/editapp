import { Presets } from './Presets'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Aperture,
  Blend as BlendI,
  Bold,
  Box,
  Camera,
  CaseUpper,
  ChevronDown,
  ChevronRight,
  Circle,
  Contrast,
  Droplets,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Folder,
  FolderPlus,
  Italic,
  Link2,
  Lock,
  LockKeyhole,
  Move,
  Brush as BrushIc,
  Palette,
  Pause,
  Pipette,
  Play,
  Plus,
  Rainbow,
  RotateCcw,
  Shapes,
  SlidersHorizontal,
  Spline,
  Square,
  SquareDashed,
  SquareDashedMousePointer,
  SquareStack,
  Strikethrough,
  SunMedium,
  Trash2,
  Type,
  Underline,
  Waves,
} from 'lucide-react'
import type { Brush, Control, Doc, Dyn, Layer, PathItem, TextStyle } from '../types'
import { act, brushOf, doc, edit, go, open, opt, pick, ps, pset, quiet, seal, setBrush, setOpt, undo, usePhoto, setView } from '../store'
import { active, applyFrame, find, patch, snap, walk } from '../doc'
import * as O from '../ops'
import { ADJUST, adjDef } from '../adjust'
import { filter } from '../filters'
import { AdjustPanel, askGrad, HistSvg } from './adjusts'
import { ANGLES } from './names'
import { FX, layerMenu, openFilter, styleDlg, togglePanel, unlockBg } from './menus'
import {
  Angle,
  askColor,
  BlendSel,
  Check,
  cx,
  drag,
  drawThumb,
  GradChip,
  hexOf,
  LazyPic,
  NumBox,
  popup,
  Row,
  Seg,
  Sel,
  Sli,
  Sw,
  usePhone,
  useSteady,
} from './kit'
import { Field, Hex, Swatches, useHue } from './color'
import { liveGrad, setTool, colorAt, ov, workPath } from '../tools'
import { cssOf, fromHsb, toHsb } from '../paint'
import { PATTERNS } from '../presets/patterns'
import { CUSTOM_SHAPES } from '../presets/shapes'
import { GRADIENTS } from '../presets/gradients'
import { BRUSHES } from '../presets/brushes'
import { TIPS } from '../presets/tips'
import { own } from '../patterns'
import { mine, saveOwn } from '../io/keep'
import { patPic, strokePic, StyleGrid, tipPic } from './pics'
import { PatPick } from './styles'
import { picture, seen, size, toDoc, zoomAt } from '../engine'
import { toPath } from '../path'
import { typing } from '../typing'
import { WARP_NAMES } from '../transform'
import { addFontFile, FONTS, loadFont } from '../../ui/persist'
import { BUILT, cmd, rec, runAction, type Action } from '../actions'
import { ownTips } from '../paintops'
import { uid } from '../../core/anim'

const none = <p className="note pad">Open a picture to use this.</p>
export const AICON: Record<string, any> = {
  brightness: SunMedium,
  levels: SlidersHorizontal,
  curves: Spline,
  exposure: Aperture,
  vibrance: Palette,
  huesat: Rainbow,
  balance: BlendI,
  bw: Contrast,
  photofilter: Camera,
  mixer: Droplets,
  lookup: Box,
  invert: FlipHorizontal2,
  posterize: SquareStack,
  threshold: Circle,
  gradmap: Waves,
  selective: Pipette,
}
/** The layer's picture, or a sign for what kind it is. */
export function LayerPic({ l, d, n = 34 }: { l: Layer; d: Doc; n?: number }) {
  const el = useRef<HTMLCanvasElement>(null),
    ar = d.w / d.h,
    w = Math.max(8, Math.round(ar >= 1 ? n : n * ar)),
    h = Math.max(8, Math.round(ar >= 1 ? n / ar : n))
  useEffect(() => {
    if (el.current && l.pix) drawThumb(el.current, l.pix, l.x, l.y, d.w, d.h)
  }, [l.pix, l.x, l.y, d.w, d.h, w, h])
  if (l.kind === 'adjust') {
    const I = AICON[l.adj!.k] ?? SlidersHorizontal
    return (
      <i className="lpic ic" style={{ width: n, height: n }}>
        <I size={n * 0.52} />
      </i>
    )
  }
  if (l.kind === 'group')
    return (
      <i className="lpic ic g" style={{ width: n * 0.7, height: n }}>
        <Folder size={n * 0.5} />
      </i>
    )
  if (l.kind === 'fill')
    return (
      <i
        className="lpic"
        style={{
          width: w,
          height: h,
          background:
            l.paint!.k === 'color'
              ? cssOf(l.paint!.c)
              : l.paint!.k === 'gradient'
                ? `linear-gradient(${90 - l.paint!.angle}deg,${l.paint!.grad.stops.map(s => cssOf(s.c) + ' ' + s.at * 100 + '%').join()})`
                : '#777',
        }}
      />
    )
  if (l.kind === 'text')
    return (
      <i className="lpic ic t" style={{ width: n, height: n }}>
        <Type size={n * 0.52} />
      </i>
    )
  const I = l.kind === 'smart' ? Box : l.kind === 'shape' ? Shapes : null
  return (
    <i className="lpic ck" style={{ width: w, height: h }}>
      <canvas ref={el} width={w * 2} height={h * 2} />
      {I && (
        <b>
          <I size={10} />
        </b>
      )}
    </i>
  )
}
const MaskPic = ({ l, d, n = 34 }: { l: Layer; d: Doc; n?: number }) => {
  const el = useRef<HTMLCanvasElement>(null),
    m = l.mask!,
    ar = d.w / d.h,
    w = Math.max(8, Math.round(ar >= 1 ? n : n * ar)),
    h = Math.max(8, Math.round(ar >= 1 ? n / ar : n))
  useEffect(() => {
    if (el.current) drawThumb(el.current, m.s, m.x, m.y, d.w, d.h, true)
  }, [m.s, m.x, m.y, d.w, d.h])
  return (
    <i className={cx('lpic', !m.on && 'off')} style={{ width: w, height: h }}>
      <canvas ref={el} width={w * 2} height={h * 2} />
    </i>
  )
}
const how = (e: { shiftKey: boolean; altKey: boolean }) =>
  e.shiftKey && e.altKey ? ('int' as const) : e.shiftKey ? ('add' as const) : e.altKey ? ('sub' as const) : ('new' as const)
/** What a click on a layer does: pick it, or with Ctrl load its shape as a selection. */
function clickPic(e: React.MouseEvent, l: Layer, k: 'pix' | 'mask') {
  e.stopPropagation()
  if (e.ctrlKey || e.metaKey) return O.loadLayer(l.id, how(e), k === 'mask')
  if (k === 'mask' && e.shiftKey) {
    pick([l.id], 'mask')
    return O.maskOp('toggle')
  }
  if (k === 'mask' && e.altKey) {
    pick([l.id], 'mask')
    return pset(s => ({ chan: s.chan === l.id ? null : l.id }))
  }
  pick([l.id], k)
  if (l.kind === 'adjust' || l.kind === 'fill') togglePanel('properties', true)
}
function openLayer(l: Layer) {
  if (l.kind === 'smart') return O.openSmart(l.id)
  if (l.kind === 'text') {
    setTool('type')
    typing.start(l.id, 0)
    typing.all()
    typing.focus()
    return
  }
  if (l.kind === 'fill' && l.paint!.k === 'color')
    return askColor(
      l.paint!.c,
      c => edit('Color Fill', d => patch(d, l.id, q => ({ ...q, paint: { k: 'color', c } })), { merge: 'solid' + l.id }),
      'Solid Color',
    )
  if (l.kind === 'fill' || l.kind === 'adjust' || l.kind === 'shape') return togglePanel('properties', true)
  if (l.name === 'Background' && l.lock?.pos) return unlockBg(l.id)
  styleDlg()
}
function Layers() {
  const d = useSteady(),
    phone = usePhone(),
    [ren, setRen] = useState<string | null>(null),
    [ins, setIns] = useState<{ id: string; how: 'above' | 'below' | 'in' } | null>(null),
    [find_, setFind] = useState(''),
    [kind, setKind] = useState(''),
    last = useRef<string | null>(null),
    box = useRef<HTMLDivElement>(null)
  if (!d) return none
  const a = active(d),
    n = phone ? 44 : 34,
    all = [...walk(d.layers)],
    rows = all.filter(
      w =>
        (w.up.every(u => u.open !== false) || !!find_ || !!kind) &&
        (!find_ || w.l.name.toLowerCase().includes(find_.toLowerCase())) &&
        (!kind || w.l.kind === kind),
    ),
    set = (label: string, v: Partial<Layer>, merge?: string) =>
      edit(label, d => patch(d, d.act, l => ({ ...l, ...v })), { merge: merge && merge + d.act.join() }),
    lk = a?.lock ?? {},
    lock = (k: 'trans' | 'paint' | 'pos' | 'all') => set(lk[k] ? 'Unlock Layer' : 'Lock Layer', { lock: { ...lk, [k]: !lk[k] } })
  const sel = (e: React.MouseEvent, id: string) => {
    if (e.altKey && !e.shiftKey && !(e.ctrlKey || e.metaKey)) {
      /* Alt+click on the line between two layers clips the upper one to the lower one */ const b = e.currentTarget.getBoundingClientRect(),
        i = rows.findIndex(r => r.l.id === id),
        u = e.clientY > b.bottom - 7 ? rows[i] : e.clientY < b.top + 7 ? rows[i - 1] : null
      if (u)
        return edit(u.l.clip ? 'Release Clipping Mask' : 'Create Clipping Mask', d =>
          patch(d, u.l.id, q => ({ ...q, clip: !q.clip || undefined })),
        )
    }
    if (e.shiftKey && last.current) {
      const i = rows.findIndex(r => r.l.id === last.current),
        j = rows.findIndex(r => r.l.id === id)
      return pick(rows.slice(Math.min(i, j), Math.max(i, j) + 1).map(r => r.l.id))
    }
    if (e.ctrlKey || e.metaKey) return pick(d.act.includes(id) ? d.act.filter(x => x !== id) : [...d.act, id])
    last.current = id
    pick([id], d.act[0] === id ? d.on : 'pix')
  }
  /** Drag rows to reorder. On phones it starts after holding for a moment. */
  const grab = (e: React.PointerEvent, l: Layer) => {
    if (e.button || (e.target as Element).closest('button,input,.lpic')) return
    const el = box.current!,
      touch = e.pointerType === 'touch',
      copy = e.altKey
    const startDrag = () => {
      let to: typeof ins = null
      if (touch) navigator.vibrate?.(12)
      drag(
        e,
        (_x, _y, ev) => {
          const r = [...el.querySelectorAll<HTMLElement>('[data-id]')].find(r => {
            const b = r.getBoundingClientRect()
            return ev.clientY >= b.top && ev.clientY < b.bottom
          })
          if (!r) {
            to = null
            return setIns(null)
          }
          const b = r.getBoundingClientRect(),
            t = (ev.clientY - b.top) / b.height,
            q = find(d.layers, r.dataset.id!)!
          to = { id: q.id, how: q.kids && t > 0.3 && t < 0.8 ? 'in' : t < 0.5 ? 'above' : 'below' }
          setIns(to)
        },
        m => {
          setIns(null)
          if (!m || !to) return
          if (!copy) return O.moveTo(d.act.includes(l.id) ? d.act : [l.id], to.id, to.how)
          if (!d.act.includes(l.id)) pick([l.id])
          O.dup()
          O.moveTo(doc().act, to.id, to.how)
        },
      )
    }
    if (!touch) return startDrag()
    const y = e.clientY,
      t = setTimeout(() => {
        off()
        el.style.touchAction = 'none'
        startDrag()
        addEventListener(
          'pointerup',
          () => {
            el.style.touchAction = ''
          },
          { once: true },
        )
      }, 280),
      mv = (q: PointerEvent) => {
        if (Math.abs(q.clientY - y) > 8) off()
      },
      off = () => {
        clearTimeout(t)
        removeEventListener('pointermove', mv)
        removeEventListener('pointerup', off)
        removeEventListener('pointercancel', off)
      }
    addEventListener('pointermove', mv)
    addEventListener('pointerup', off)
    addEventListener('pointercancel', off)
  }
  const fxRows = (l: Layer, dep: number) =>
    l.fx && (
      <div className="lfx" style={{ paddingLeft: 46 + dep * 14 }}>
        <button
          className="ib"
          aria-label="Show or hide effects"
          onClick={() => edit('Layer Effects', d => patch(d, l.id, q => ({ ...q, fx: { ...q.fx!, on: !q.fx!.on } })))}
        >
          {l.fx.on ? <Eye size={12} /> : <EyeOff size={12} />}
        </button>
        <span>Effects</span>
        {FX.flatMap(([k, n]) => {
          const v = (l.fx as any)[k],
            many = Array.isArray(v)
          if (!v || (many && !v.length)) return []
          const on = many ? v.some((x: any) => x.on) : v.on
          return [
            <div key={k} className="fr">
              <button
                className="ib"
                aria-label={`Show or hide ${n}`}
                onClick={() =>
                  edit('Layer Effects', d =>
                    patch(d, l.id, q => ({
                      ...q,
                      fx: { ...q.fx!, [k]: many ? v.map((x: any) => ({ ...x, on: !on })) : { ...v, on: !on } },
                    })),
                  )
                }
              >
                {on ? <Eye size={12} /> : <EyeOff size={12} />}
              </button>
              <button
                className={cx('e', on || 'off')}
                title="Change this effect"
                onClick={() => {
                  pick([l.id])
                  styleDlg(k)
                }}
              >
                {n}
              </button>
            </div>,
          ]
        })}
      </div>
    )
  const smRows = (l: Layer, dep: number) =>
    l.smart &&
    l.smart.filters.length > 0 && (
      <div className="lfx sm" style={{ paddingLeft: 46 + dep * 14 }}>
        <button className="ib" aria-label="Show or hide smart filters" onClick={() => O.setSmart(l.id, s => ({ ...s, fon: !s.fon }))}>
          {l.smart.fon ? <Eye size={12} /> : <EyeOff size={12} />}
        </button>
        Smart Filters
        {[...l.smart.filters].reverse().map(u => (
          <span key={u.id} className={cx('sf', !u.on && 'off')}>
            <button
              className="ib"
              aria-label="Show or hide this filter"
              onClick={() => O.setSmart(l.id, s => ({ ...s, filters: s.filters.map(x => (x.id === u.id ? { ...x, on: !x.on } : x)) }))}
            >
              {u.on ? <Eye size={11} /> : <EyeOff size={11} />}
            </button>
            <button
              className="e"
              onClick={() => {
                pick([l.id])
                if (u.f !== 'adjust') pset({ dlg: { k: 'filter', id: u.f, p: u.p, use: u.id } })
              }}
            >
              {u.f === 'adjust' ? adjDef(u.p.k).name : filter(u.f)?.name}
            </button>
            <button
              className="ib"
              aria-label="Filter options"
              onClick={e => {
                const r = e.currentTarget.getBoundingClientRect(),
                  i = l.smart!.filters.findIndex(x => x.id === u.id),
                  up = (f: (fs: NonNullable<Layer['smart']>['filters']) => NonNullable<Layer['smart']>['filters']) =>
                    O.setSmart(l.id, s => ({ ...s, filters: f(s.filters) }))
                popup(
                  [
                    {
                      label: 'Opacity',
                      sub: [100, 75, 50, 25].map(o => ({
                        label: o + '%',
                        check: u.op === o,
                        run: () => up(fs => fs.map(x => (x.id === u.id ? { ...x, op: o } : x))),
                      })),
                    },
                    {
                      label: 'Move Up',
                      off: i === l.smart!.filters.length - 1,
                      run: () =>
                        up(fs => {
                          const n = [...fs]
                          ;[n[i], n[i + 1]] = [n[i + 1], n[i]]
                          return n
                        }),
                    },
                    {
                      label: 'Move Down',
                      off: !i,
                      run: () =>
                        up(fs => {
                          const n = [...fs]
                          ;[n[i], n[i - 1]] = [n[i - 1], n[i]]
                          return n
                        }),
                    },
                    '-',
                    { label: 'Delete', run: () => up(fs => fs.filter(x => x.id !== u.id)) },
                  ],
                  r.left,
                  r.bottom,
                )
              }}
            >
              <SlidersHorizontal size={11} />
            </button>
          </span>
        ))}
      </div>
    )
  return (
    <div className="lays">
      {!phone && (
        <div className="lfind">
          <input
            placeholder="Find a layer"
            aria-label="Find a layer"
            value={find_}
            onChange={e => setFind(e.target.value)}
            onKeyDown={e => e.stopPropagation()}
          />
          <Sel
            v={kind}
            on={setKind}
            title="Kind of layer"
            opts={[
              ['', 'All'],
              ['pixel', 'Pixels'],
              ['adjust', 'Adjustments'],
              ['text', 'Type'],
              ['shape', 'Shapes'],
              ['smart', 'Smart objects'],
              ['fill', 'Fills'],
              ['group', 'Groups'],
            ]}
          />
        </div>
      )}
      <div className="lopt">
        <BlendSel
          v={a?.blend ?? 'normal'}
          group={a?.kind === 'group'}
          on={v => set('Blending Change', { blend: v })}
          w={phone ? undefined : 118}
        />
        <Drag100 name="Opacity" v={a?.op ?? 100} on={v => set('Opacity', { op: v }, 'op')} off={!a} />
      </div>
      <div className="lopt">
        <span className="lk">
          Lock:
          {(
            [
              ['trans', SquareDashed, 'Lock transparent pixels'],
              ['paint', BrushIc, 'Lock image pixels'],
              ['pos', Move, 'Lock position'],
              ['all', Lock, 'Lock all'],
            ] as const
          ).map(([k, I, t]) => (
            <button
              key={k}
              className={cx('ib', (lk as any)[k] && 'on')}
              title={t}
              aria-label={t}
              aria-pressed={!!(lk as any)[k]}
              disabled={!a}
              onClick={() => lock(k)}
            >
              <I size={13} />
            </button>
          ))}
        </span>
        <Drag100 name="Fill" v={a?.fill ?? 100} on={v => set('Fill', { fill: v }, 'fill')} off={!a} />
      </div>
      <div
        className="llist"
        ref={box}
        onClick={e => {
          if (e.target === e.currentTarget) pick([])
        }}
      >
        {rows.map(({ l, up }) => {
          const on = d.act.includes(l.id)
          return (
            <div key={l.id} className={cx('lw', ins?.id === l.id && 'i-' + ins.how)}>
              <div
                data-id={l.id}
                className={cx('lrow', on && 'on', !l.vis && 'hid', l.clip && 'clip')}
                style={{ paddingLeft: up.length * 14 }}
                onPointerDown={e => grab(e, l)}
                onClick={e => sel(e, l.id)}
                onDoubleClick={e => {
                  if (!(e.target as Element).closest('.nm,button,.lpic')) styleDlg()
                }}
                onContextMenu={e => {
                  e.preventDefault()
                  if (!on) pick([l.id])
                  popup(layerMenu(), e.clientX, e.clientY)
                }}
              >
                <button
                  className="ib eye"
                  aria-label={l.vis ? 'Hide layer' : 'Show layer'}
                  title="Show or hide (Alt+click: only this one)"
                  onClick={e => {
                    e.stopPropagation()
                    O.toggleVis(l.id, e.altKey)
                  }}
                >
                  {l.vis ? <Eye size={phone ? 18 : 14} /> : <i />}
                </button>
                {l.kids && (
                  <button
                    className="ib tw"
                    aria-label="Open or close group"
                    onClick={e => {
                      e.stopPropagation()
                      quiet(d => patch(d, l.id, q => ({ ...q, open: q.open === false })))
                    }}
                  >
                    {l.open !== false ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                )}
                {l.clip && <span className="cl">↳</span>}
                <span
                  className={cx('pw', on && d.on === 'pix' && 'cur')}
                  onClick={e => clickPic(e, l, 'pix')}
                  onDoubleClick={e => {
                    e.stopPropagation()
                    openLayer(l)
                  }}
                  title={l.kind === 'smart' ? 'Double-click to edit what’s inside' : 'Ctrl+click: select what’s on this layer'}
                >
                  <LayerPic l={l} d={d} n={n} />
                </span>
                {l.mask && (
                  <>
                    <button
                      className={cx('ib lnk', !l.mask.linked && 'no')}
                      aria-label="Link the mask to the layer"
                      onClick={e => {
                        e.stopPropagation()
                        pick([l.id], 'mask')
                        O.maskOp('link')
                      }}
                    >
                      <Link2 size={10} />
                    </button>
                    <span
                      className={cx('pw', on && d.on === 'mask' && 'cur')}
                      onClick={e => clickPic(e, l, 'mask')}
                      title="Paint black to hide, white to show"
                    >
                      <MaskPic l={l} d={d} n={n} />
                    </span>
                  </>
                )}
                {ren === l.id ? (
                  <input
                    className="ptx"
                    autoFocus
                    defaultValue={l.name}
                    onFocus={e => e.target.select()}
                    onClick={e => e.stopPropagation()}
                    onBlur={e => {
                      const v = e.target.value.trim()
                      setRen(null)
                      if (v && v !== l.name) edit('Rename Layer', d => patch(d, l.id, q => ({ ...q, name: v })))
                    }}
                    onKeyDown={e => {
                      e.stopPropagation()
                      if (e.key === 'Enter') e.currentTarget.blur()
                      if (e.key === 'Escape') setRen(null)
                    }}
                  />
                ) : (
                  <span
                    className="nm"
                    onDoubleClick={e => {
                      e.stopPropagation()
                      const g = document.createRange()
                      g.selectNodeContents(e.currentTarget)
                      if (e.clientX > g.getBoundingClientRect().right + 8 && !phone)
                        return l.name === 'Background' && l.lock?.pos ? unlockBg(l.id) : styleDlg()
                      setRen(l.id)
                    }}
                  >
                    {l.name}
                  </span>
                )}
                {l.fx && (
                  <button
                    className="fxi"
                    title="Layer styles"
                    onClick={e => {
                      e.stopPropagation()
                      pick([l.id])
                      styleDlg(FX.find(([k]) => (l.fx as any)[k])?.[0])
                    }}
                  >
                    fx
                  </button>
                )}
                {(l.lock?.all || l.lock?.pos || l.lock?.trans || l.lock?.paint) && (
                  <button
                    className="ib"
                    aria-label="Unlock layer"
                    title="Unlock"
                    onClick={e => {
                      e.stopPropagation()
                      l.name === 'Background' ? unlockBg(l.id) : edit('Unlock Layer', d => patch(d, l.id, q => ({ ...q, lock: undefined })))
                    }}
                  >
                    {l.lock.all ? <LockKeyhole size={13} /> : <Lock size={13} />}
                  </button>
                )}
              </div>
              {l.fx && fxRows(l, up.length)}
              {l.smart && smRows(l, up.length)}
            </div>
          )
        })}
        {!rows.length && <p className="note pad">{d.layers.length ? 'No layers match.' : 'No layers yet.'}</p>}
      </div>
      <div className="lbar">
        <button
          className="ib"
          title="Layer style"
          aria-label="Layer style"
          disabled={!a}
          onClick={e => {
            const r = e.currentTarget.getBoundingClientRect()
            popup(
              [
                { label: 'Blending Options…', run: () => styleDlg() },
                '-',
                ...FX.map(([k, n]) => ({ label: n + '…', run: () => styleDlg(k) })),
              ],
              r.left,
              r.top - 290,
            )
          }}
        >
          <span className="fxi">fx</span>
        </button>
        <button
          className="ib"
          title="Add layer mask (Alt: black)"
          aria-label="Add layer mask"
          disabled={!a || !!a.mask}
          onClick={e => O.maskOp(d.sel ? (e.altKey ? 'addhide' : 'add') : e.altKey ? 'hide' : 'reveal')}
        >
          <SquareDashedMousePointer size={16} />
        </button>
        <button
          className="ib"
          title="New fill or adjustment layer"
          aria-label="New fill or adjustment layer"
          onClick={e => {
            const r = e.currentTarget.getBoundingClientRect(),
              m = layerMenu().filter((i: any) => i && /New Fill|New Adjustment/.test(i.label)) as any[]
            popup([...m[0].sub, '-', ...m[1].sub], r.left, Math.max(8, r.top - 480))
          }}
        >
          <Contrast size={16} />
        </button>
        <button className="ib" title="New group" aria-label="New group" onClick={() => O.group()}>
          <FolderPlus size={16} />
        </button>
        <button className="ib" title="New layer" aria-label="New layer" onClick={() => O.newLayer()}>
          <Plus size={17} />
        </button>
        <button className="ib" title="Delete layer" aria-label="Delete layer" disabled={!a} onClick={() => O.del()}>
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  )
}
/** A percentage: drag the word, type, or open the slider. */
function Drag100({ name, v, on, off }: { name: string; v: number; on: (v: number) => void; off?: boolean }) {
  const [o, setO] = useState(false),
    el = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!o) return
    const f = (e: PointerEvent) => {
      if (!el.current?.contains(e.target as Node)) setO(false)
    }
    addEventListener('pointerdown', f, true)
    return () => removeEventListener('pointerdown', f, true)
  }, [o])
  return (
    <span className={cx('d100', off && 'dim')} ref={el}>
      <b
        onPointerDown={e => {
          const s = v
          drag(e, dx => on(Math.max(0, Math.min(100, Math.round(s + dx / 2)))), seal, 'ew-resize')
        }}
      >
        {name}:
      </b>
      <NumBox v={v} on={on} min={0} max={100} unit="%" label={name} w={46} />
      <button className="ib" aria-label={`${name} slider`} onClick={() => setO(!o)}>
        <ChevronDown size={11} />
      </button>
      {o && (
        <span className="pop">
          <Sli v={v} on={on} min={0} max={100} label={name} />
        </span>
      )}
    </span>
  )
}
function Channels() {
  const d = useSteady(),
    chan = usePhoto(s => s.chan),
    ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!d) return
    const c = picture(d, 88),
      im = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    ref.current?.querySelectorAll<HTMLCanvasElement>('canvas[data-c]').forEach(k => {
      const q = k.dataset.c!
      k.width = c.width
      k.height = c.height
      const o = new ImageData(c.width, c.height)
      for (let i = 0; i < im.length; i += 4) {
        const g = q === 'r' ? im[i] : q === 'g' ? im[i + 1] : im[i + 2]
        o.data[i] = q ? g : im[i]
        o.data[i + 1] = q ? g : im[i + 1]
        o.data[i + 2] = q ? g : im[i + 2]
        o.data[i + 3] = 255
      }
      k.getContext('2d')!.putImageData(o, 0, 0)
    })
  }, [d])
  if (!d) return none
  const row = (id: string | null, name: string, k: string, pic: ReactNode, end?: ReactNode) => (
      <div
        key={name + id}
        className={cx('lrow', chan === id && 'on')}
        onClick={e => {
          if (e.ctrlKey || e.metaKey) return O.chanSel(id ?? 'rgb', how(e))
          pset({ chan: chan === id ? null : id })
        }}
      >
        <span className="eye ib">{(!chan || chan === id) && <Eye size={14} />}</span>
        {pic}
        <span className="nm">{name}</span>
        {end ?? <kbd>{k}</kbd>}
      </div>
    ),
    C = (c: string) => (
      <i className="lpic">
        <canvas data-c={c} style={{ width: 34 }} />
      </i>
    ),
    l = active(d)
  return (
    <div className="lays" ref={ref}>
      <div className="llist">
        {row(null, 'RGB', 'Ctrl+2', C(''))}
        {row('r', 'Red', 'Ctrl+3', C('r'))}
        {row('g', 'Green', 'Ctrl+4', C('g'))}
        {row('b', 'Blue', 'Ctrl+5', C('b'))}
        {l?.mask && row(l.id, l.name + ' Mask', '', <MaskPic l={l} d={d} />)}
        {d.chans.map(c =>
          row(
            c.id,
            c.name,
            '',
            <i className="lpic ic">
              <Square size={16} />
            </i>,
            <button
              className="ib"
              aria-label="Delete channel"
              onClick={e => {
                e.stopPropagation()
                pset({ chan: null })
                edit('Delete Channel', d => ({ ...d, chans: d.chans.filter(x => x.id !== c.id) }))
              }}
            >
              <Trash2 size={13} />
            </button>,
          ),
        )}
      </div>
      <div className="lbar">
        <button
          className="ib"
          title="Load channel as selection"
          aria-label="Load channel as selection"
          onClick={() => O.chanSel(chan ?? 'rgb')}
        >
          <SquareDashed size={16} />
        </button>
        <button
          className="ib"
          title="Save selection as channel"
          aria-label="Save selection as channel"
          disabled={!d.sel}
          onClick={() => O.saveSel()}
        >
          <Plus size={17} />
        </button>
      </div>
    </div>
  )
}
function Paths() {
  const d = useSteady(),
    [ren, setRen] = useState<string | null>(null)
  if (!d) return none
  const l = active(d)
  void l
  const pic = (p: PathItem) => {
      const k = 34 / Math.max(d.w, d.h)
      return (
        <i className="lpic">
          <svg width={d.w * k} height={d.h * k} viewBox={`0 0 ${d.w} ${d.h}`} style={{ background: '#fff' }}>
            <path d={svgOf(p)} fill="#c9ccd2" stroke="#222" strokeWidth={1 / k} />
          </svg>
        </i>
      )
    },
    cur = d.path
  return (
    <div className="lays">
      <div
        className="llist"
        onClick={e => {
          if (e.target === e.currentTarget) quiet(d => ({ ...d, path: null }))
        }}
      >
        {d.paths.map(p => (
          <div
            key={p.id}
            className={cx('lrow', cur === p.id && 'on')}
            onClick={e => {
              if (e.ctrlKey) return void O.pathSel(how(e), 0, p.subs)
              quiet(d => ({ ...d, path: p.id }))
              pset({ pathPts: [], pathSub: -1 })
            }}
          >
            {pic(p)}
            {ren === p.id ? (
              <input
                className="ptx"
                autoFocus
                defaultValue={p.name}
                onBlur={e => {
                  const n = e.target.value.trim()
                  setRen(null)
                  if (n)
                    edit('Rename Path', d => ({ ...d, paths: d.paths.map(x => (x.id === p.id ? { ...x, name: n } : x)) }), {
                      dirty: [0, 0, 0, 0],
                    })
                }}
                onKeyDown={e => {
                  e.stopPropagation()
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
            ) : (
              <span className="nm" onDoubleClick={() => setRen(p.id)}>
                {p.name}
              </span>
            )}
          </div>
        ))}
        {!d.paths.length && <p className="note pad">Paths you draw with the Pen Tool show up here.</p>}
      </div>
      <div className="lbar">
        <button
          className="ib"
          title="Fill path with foreground color"
          aria-label="Fill path"
          disabled={!cur}
          onClick={() => {
            const w = workPath()
            if (w) {
              void O.pathSel('new', 0, w.subs).then(() => {
                O.fillWith({ k: 'color', c: ps().fg }, 'Fill Path')
                O.deselect()
              })
            }
          }}
        >
          <Circle size={15} fill="currentColor" />
        </button>
        <button
          className="ib"
          title="Stroke path with brush"
          aria-label="Stroke path"
          disabled={!cur}
          onClick={() => pset({ dlg: { k: 'pathstroke' } })}
        >
          <Circle size={15} />
        </button>
        <button
          className="ib"
          title="Load path as a selection"
          aria-label="Load path as a selection"
          disabled={!cur}
          onClick={() => void O.pathSel()}
        >
          <SquareDashed size={15} />
        </button>
        <button
          className="ib"
          title="Make work path from selection"
          aria-label="Make work path from selection"
          disabled={!d.sel}
          onClick={() => void O.selPath()}
        >
          <Spline size={15} />
        </button>
        <button className="ib" title="Add a mask from the path" aria-label="Mask from path" disabled={!cur} onClick={O.vmaskFromPath}>
          <SquareDashedMousePointer size={15} />
        </button>
        <button
          className="ib"
          title="New path"
          aria-label="New path"
          onClick={() =>
            edit(
              'New Path',
              d => {
                const p = { id: uid('w'), name: `Path ${d.paths.length + 1}`, subs: [] }
                return { ...d, paths: [...d.paths, p], path: p.id }
              },
              { dirty: [0, 0, 0, 0] },
            )
          }
        >
          <Plus size={16} />
        </button>
        <button
          className="ib"
          title="Delete path"
          aria-label="Delete path"
          disabled={!cur}
          onClick={() =>
            edit('Delete Path', d => ({ ...d, paths: d.paths.filter(p => p.id !== cur), path: null }), { dirty: [0, 0, 0, 0] })
          }
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  )
}
const svgOf = (p: PathItem) =>
  p.subs
    .map(s => {
      const k = s.pts
      if (!k.length) return ''
      let o = `M${k[0].x} ${k[0].y}`
      for (let i = 1; i < k.length + (s.closed ? 1 : 0); i++) {
        const a = k[i - 1],
          b = k[i % k.length]
        o += `C${a.ox} ${a.oy} ${b.ix} ${b.iy} ${b.x} ${b.y}`
      }
      return o + (s.closed ? 'Z' : '')
    })
    .join('')
function History() {
  const o = usePhoto(s => open(s)),
    el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    el.current?.querySelector('.lrow.on')?.scrollIntoView({ block: 'nearest' })
  }, [o?.at])
  if (!o) return none
  return (
    <div className="lays">
      <div className="llist hist" ref={el}>
        {o.hist.map((h, i) => (
          <div key={i} className={cx('lrow', i === o.at && 'on', i > o.at && 'hid')} onClick={() => go(i)}>
            <button
              className={cx('ib', o.src === i && 'on')}
              title="The History Brush paints from here"
              aria-label="Paint from this step"
              onClick={e => {
                e.stopPropagation()
                pset(s => ({ docs: s.docs.map(x => (x.id === s.cur ? { ...x, src: i } : x)) }))
              }}
            >
              {o.src === i ? <BrushIc size={12} /> : <i />}
            </button>
            {h.snap && <Camera size={13} />}
            <span className="nm">{h.label}</span>
          </div>
        ))}
      </div>
      <div className="lbar">
        <button
          className="ib"
          title="New snapshot"
          aria-label="New snapshot"
          onClick={() => edit('Snapshot ' + (o.hist.filter(h => h.snap).length + 1), d => ({ ...d }), { dirty: [0, 0, 0, 0] })}
        >
          <Camera size={15} />
        </button>
        <button
          className="ib"
          title="New document from this step"
          aria-label="New document from this step"
          onClick={() => void import('../store').then(s => s.openDoc({ ...o.doc, id: uid('f'), name: o.doc.name + ' copy' }))}
        >
          <Plus size={16} />
        </button>
        <button className="ib" title="Step back" aria-label="Step back" disabled={o.at < 1} onClick={undo}>
          <RotateCcw size={14} />
        </button>
      </div>
    </div>
  )
}
function Color() {
  const fg = usePhoto(s => s.fg),
    bg = usePhoto(s => s.bg),
    [w, setW] = useState<'fg' | 'bg'>('fg'),
    c = w === 'fg' ? fg : bg,
    [hue, setH] = useHue(c),
    on = (x: any) => pset({ [w]: x }),
    h = toHsb(c)
  return (
    <div className="pcol">
      <div className="cw">
        <button
          className={cx(w === 'fg' && 'on')}
          title="Foreground color"
          aria-label="Foreground color"
          style={{ background: cssOf(fg) }}
          onClick={() => setW('fg')}
          onDoubleClick={() => askColor(fg, c => pset({ fg: c }), 'Foreground Color')}
        />
        <button
          className={cx(w === 'bg' && 'on')}
          title="Background color"
          aria-label="Background color"
          style={{ background: cssOf(bg) }}
          onClick={() => setW('bg')}
          onDoubleClick={() => askColor(bg, c => pset({ bg: c }), 'Background Color')}
        />
      </div>
      <Field c={c} on={on} h={hue} setH={setH} />
      <div className="prow">
        {(['H', 'S', 'B'] as const).map((n, i) => (
          <label key={n} className="pcn">
            <span>{n}</span>
            <NumBox
              v={Math.round(i ? h[i] : hue)}
              on={v => {
                const q = [hue, h[1], h[2]] as [number, number, number]
                q[i] = v
                if (!i) setH(v)
                on(fromHsb(q))
              }}
              min={0}
              max={i ? 100 : 360}
              label={n}
            />
          </label>
        ))}
        <Hex c={c} on={on} />
      </div>
    </div>
  )
}
const SwatchPanel = () => (
  <div className="pad2">
    <Swatches edit on={c => pset({ fg: c })} />
  </div>
)
const GradPanel = () => {
  const cur = usePhoto(s => s.grad),
    fg = usePhoto(s => s.fg),
    bg = usePhoto(s => s.bg)
  void fg
  void bg
  return (
    <div className="pad2 pgps">
      {[...(mine.grads.length ? [{ group: 'Mine', items: mine.grads }] : []), ...GRADIENTS].map((x, i) => (
        <details key={x.group} open={i < 2}>
          <summary>{x.group}</summary>
          <div>
            {x.items.map((g: any, k: number) => (
              <span key={k} className={cx(cur === g && 'sel')}>
                <GradChip
                  g={liveGrad(g)}
                  title={g.name}
                  on={() => {
                    pset({ grad: g })
                    const l = act()
                    if (l?.kind === 'fill' && l.paint?.k === 'gradient')
                      edit('Gradient Fill', d => patch(d, l.id, q => ({ ...q, paint: { ...(q.paint as any), grad: liveGrad(g) } })))
                    else if (ps().tool !== 'gradient' && ps().tool !== 'bucket') setTool('gradient')
                  }}
                />
              </span>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}
const PatternPanel = () => {
  const cur = usePhoto(s => s.pattern),
    t = usePhoto(s => s.tick)
  void t
  const gs = [
    ...(own.list.length ? [['Mine', own.list] as [string, any[]]] : []),
    ...[...new Set(PATTERNS.map(p => p.group))].map(g => [g, PATTERNS.filter(p => p.group === g)] as [string, any[]]),
  ]
  return (
    <div className="pad2">
      {gs.map(([g, l], i) => (
        <details key={g} open={i < 3} className="pdt">
          <summary>{g}</summary>
          <div className="ppats">
            {l.map(p => (
              <button
                key={p.id}
                title={p.name}
                aria-label={p.name}
                aria-pressed={cur === p.id}
                onClick={() => {
                  pset({ pattern: p.id })
                  const l = act()
                  if (l?.kind === 'fill' && l.paint?.k === 'pattern')
                    edit('Pattern Fill', d =>
                      patch(d, l.id, q => ({ ...q, paint: { k: 'pattern', pat: { ...(q.paint as any).pat, id: p.id } } })),
                    )
                }}
              >
                <LazyPic k={'pat-' + p.id} make={() => patPic(p.id)} />
              </button>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}
const ShapePic = ({ s, n = 30 }: { s: (typeof CUSTOM_SHAPES)[number]; n?: number }) => {
  const el = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = el.current!,
      x = c.getContext('2d')!
    c.width = c.height = n * 2
    x.fillStyle = '#d9dce1'
    const w = s.ar >= 1 ? 1 : s.ar,
      h = s.ar >= 1 ? 1 / s.ar : 1,
      k = n * 1.8
    x.translate(n - (w * k) / 2, n - (h * k) / 2)
    x.scale(w * k, h * k)
    s.subs.forEach(p => {
      x.globalCompositeOperation = p.op === 'sub' ? 'destination-out' : 'source-over'
      x.fill(toPath([p]))
    })
  }, [s, n])
  return <canvas ref={el} style={{ width: n, height: n }} />
}
export const ShapePanel = ({ on }: { on?: () => void }) => {
  const cur = usePhoto(s => s.shape) || CUSTOM_SHAPES[0].id,
    gs = [...new Set(CUSTOM_SHAPES.map(p => p.group))]
  return (
    <div className="pad2">
      {gs.map((g, i) => (
        <details key={g} open={i < 3 || CUSTOM_SHAPES.find(s => s.id === cur)?.group === g} className="pdt">
          <summary>{g}</summary>
          <div className="pshp">
            {CUSTOM_SHAPES.filter(s => s.group === g).map(s => (
              <button
                key={s.id}
                title={s.name}
                aria-label={s.name}
                aria-pressed={cur === s.id}
                onClick={() => {
                  pset({ shape: s.id })
                  setTool('custom')
                  on?.()
                }}
              >
                <ShapePic s={s} />
              </button>
            ))}
          </div>
        </details>
      ))}
    </div>
  )
}
function Navigator() {
  const d = useSteady(),
    v = usePhoto(s => open(s)?.view),
    el = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!d || !el.current) return
    const c = picture(d, 440),
      k = el.current
    k.width = c.width
    k.height = c.height
    k.getContext('2d')!.drawImage(c, 0, 0)
  }, [d])
  if (!d || !v) return none
  const { w, h } = size(),
    q = [toDoc(0, 0, v), toDoc(w, 0, v), toDoc(w, h, v), toDoc(0, h, v)],
    mv = (e: { clientX: number; clientY: number }) => {
      const b = el.current!.getBoundingClientRect(),
        x = ((e.clientX - b.left) / b.width) * d.w,
        y = ((e.clientY - b.top) / b.height) * d.h,
        c = toDoc(w / 2, h / 2, open()!.view!),
        V = open()!.view!,
        dx = (c[0] - x) * V.z,
        dy = (c[1] - y) * V.z,
        C = Math.cos(V.r),
        S = Math.sin(V.r)
      setView({ x: V.x + dx * C - dy * S, y: V.y + dx * S + dy * C })
    }
  return (
    <div className="pnav">
      <div
        onPointerDown={e => {
          mv(e)
          drag(e, (_x, _y, ev) => mv(ev))
        }}
      >
        <canvas ref={el} />
        <svg viewBox={`0 0 ${d.w} ${d.h}`} preserveAspectRatio="none">
          <polygon points={q.map(p => p.join()).join(' ')} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="prow">
        <NumBox v={Math.round(v.z * 1000) / 10} on={z => zoomAt(z / 100)} min={1} max={6400} step={0.1} unit="%" label="Zoom" w={64} />
        <Sli v={v.z * 100} on={z => zoomAt(z / 100)} min={2} max={3200} curve label="Zoom" />
      </div>
    </div>
  )
}
function Histogram() {
  const d = useSteady(),
    [c, setC] = useState('all'),
    h = useMemo(() => {
      if (!d) return null
      const px = seen(),
        st = Math.max(1, Math.round((d.w * d.h) / 5e5)) * 4,
        H = [0, 1, 2, 3].map(() => new Uint32Array(256))
      let n = 0,
        s = 0,
        s2 = 0
      for (let i = 0; i < px.length; i += st)
        if (px[i + 3] > 8) {
          const l = Math.round(0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2])
          H[0][px[i]]++
          H[1][px[i + 1]]++
          H[2][px[i + 2]]++
          H[3][l]++
          n++
          s += l
          s2 += l * l
        }
      let m = 0,
        k = 0
      while (k < 255 && (m += H[3][k]) < n / 2) k++
      return { H, mean: s / Math.max(1, n), sd: Math.sqrt(Math.max(0, s2 / Math.max(1, n) - (s / Math.max(1, n)) ** 2)), med: k }
    }, [d])
  if (!d || !h) return none
  return (
    <div className="pad2">
      <Sel
        name="Channel"
        v={c}
        on={setC}
        opts={[
          ['all', 'Colors'],
          ['l', 'Luminosity'],
          ['r', 'Red'],
          ['g', 'Green'],
          ['b', 'Blue'],
        ]}
      />
      <div className="phs">
        {c === 'all' ? (
          <>
            <HistSvg h={h.H[0]} c="#ff4d4dAA" />
            <HistSvg h={h.H[1]} c="#4dff66AA" />
            <HistSvg h={h.H[2]} c="#4d7dffAA" />
          </>
        ) : (
          <HistSvg h={h.H[{ r: 0, g: 1, b: 2, l: 3 }[c]!]} c={{ r: '#ff5a5a', g: '#55d46a', b: '#5b93ff', l: '#d9dce1' }[c]} />
        )}
      </div>
      <p className="note">
        Mean {h.mean.toFixed(1)} · Spread {h.sd.toFixed(1)} · Median {h.med}
      </p>
    </div>
  )
}
function Info() {
  usePhoto(s => s.tick)
  const [, f] = useState(0),
    pts = usePhoto(s => s.samples),
    sel = useSteady()?.sel
  useEffect(() => {
    const t = setInterval(() => f(n => n + 1), 120)
    return () => clearInterval(t)
  }, [])
  const h = ov.hover,
    d = open()?.doc
  if (!d) return none
  const c = h && h.x >= 0 && h.y >= 0 && h.x < d.w && h.y < d.h && !ps().dlg ? colorAt(h.x, h.y, 1, true) : null,
    rgb = c?.map(v => Math.round(v * 255))
  return (
    <div className="pad2 pinfo">
      <p>
        <span>X, Y</span>
        <b>{h ? `${Math.floor(h.x)}, ${Math.floor(h.y)}` : '–'}</b>
      </p>
      <p>
        <span>RGB</span>
        <b>{rgb?.join(', ') ?? '–'}</b>
      </p>
      <p>
        <span>Hex</span>
        <b>{c ? '#' + hexOf(c) : '–'}</b>
      </p>
      <p>
        <span>W × H</span>
        <b>{sel ? `${sel.box[2] - sel.box[0]} × ${sel.box[3] - sel.box[1]}` : '–'}</b>
      </p>
      {pts.map((p, i) => {
        const q = colorAt(p[0], p[1])
        return (
          <p key={i}>
            <span>#{i + 1}</span>
            <b>{q ? q.map(v => Math.round(v * 255)).join(', ') : '–'}</b>
          </p>
        )
      })}
      <p>
        <span>Document</span>
        <b>
          {d.w} × {d.h}
        </b>
      </p>
    </div>
  )
}
const Adjustments = () => {
  const [clip, setClip] = [usePhoto(s => !!s.opt['adjust.clip']), (v: boolean) => setOpt('adjust', 'clip', v)],
    n = usePhoto(s => s.cur),
    [hv, setHv] = useState('')
  if (!n) return none
  return (
    <div className="pad2">
      <p className="note tight">{hv || 'Add an adjustment'}</p>
      <div className="padjs">
        {ADJUST.map(a => {
          const I = AICON[a.k]
          return (
            <button
              key={a.k}
              title={a.name}
              aria-label={a.name}
              onPointerEnter={() => setHv(a.name)}
              onPointerLeave={() => setHv('')}
              onClick={() => cmd('newAdjust', a.k, undefined as any)}
            >
              <I size={17} />
              <span>{a.name}</span>
            </button>
          )
        })}
      </div>
      <Check name="Clip to the layer below" v={clip} on={setClip} />
    </div>
  )
}
const StylePanel = () => {
  const l = useSteady()
  if (!l) return none
  return (
    <div className="pad2">
      <StyleGrid on={fx => cmd('styles', structuredClone(fx))} />
    </div>
  )
}
// ---- brushes ----
export function Brushes({ onPick }: { onPick?: () => void }) {
  const t = usePhoto(s => s.tool),
    mineB = usePhoto(s => s.ownBrushes),
    b = usePhoto(s => s.brush[s.tool] ?? s.brush.brush),
    key = usePhoto(s => (s.brush[s.tool] ? s.tool : 'brush')),
    [q, setQ] = useState('')
  void t
  const all = [...mineB, ...BRUSHES],
    gs = [...new Set(all.map(x => x.group))],
    put = (x: Brush) => {
      const c = brushOf(key)!
      setBrush({ ...x, op: x.op !== 100 ? x.op : c.op, blend: x.blend, smoothing: c.smoothing }, key)
      if (!ps().brush[ps().tool]) setTool('brush')
      onPick?.()
    }
  return (
    <div className="pbrs">
      <div className="pad2">
        <Row name="Size" v={b.size} on={v => setBrush({ size: v }, key)} min={1} max={3000} unit="px" curve />
        {!b.tip && <Row name="Hardness" v={b.hard} on={v => setBrush({ hard: v }, key)} min={0} max={100} unit="%" />}
        <input
          className="ptx"
          placeholder="Search brushes"
          aria-label="Search brushes"
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => e.stopPropagation()}
        />
      </div>
      <div className="pbl">
        {gs.map((g, i) => {
          const l = all.filter(x => x.group === g && (!q || (x.name + g).toLowerCase().includes(q.toLowerCase())))
          return (
            l.length > 0 && (
              <details key={g} open={!!q || i < 2 || b.group === g}>
                <summary>{g}</summary>
                {l.map(x => (
                  <button key={x.id} aria-pressed={b.id === x.id} onClick={() => put(x)} title={x.name}>
                    <LazyPic k={'br-' + x.id} make={() => strokePic(x)} />
                    <span>{x.name}</span>
                    <em>{Math.round(x.size)}</em>
                  </button>
                ))}
              </details>
            )
          )
        })}
      </div>
      <div className="lbar">
        <button className="ib" title="Brush settings" aria-label="Brush settings" onClick={() => togglePanel('brushset', true)}>
          <SlidersHorizontal size={15} />
        </button>
        <button
          className="ib"
          title="Create new brush from these settings"
          aria-label="Create new brush"
          onClick={() => {
            const n: Brush = { ...brushOf(key)!, id: uid('b'), name: `${b.name} ${Math.round(b.size)}`, group: 'My brushes' }
            pset(s => ({ ownBrushes: [n, ...s.ownBrushes] }))
            void saveOwn()
          }}
        >
          <Plus size={16} />
        </button>
        <button
          className="ib"
          title="Delete brush"
          aria-label="Delete brush"
          disabled={!mineB.some(x => x.id === b.id)}
          onClick={() => {
            pset(s => ({ ownBrushes: s.ownBrushes.filter(x => x.id !== b.id) }))
            void saveOwn()
          }}
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  )
}
const CTL: [Control, string][] = [
  ['off', 'Off'],
  ['fade', 'Fade'],
  ['pressure', 'Pen Pressure'],
  ['tilt', 'Pen Tilt'],
]
function BrushSettings() {
  const key = usePhoto(s => (s.brush[s.tool] ? s.tool : 'brush')),
    b = usePhoto(s => s.brush[key]),
    [tab, setTab] = useState('tip'),
    set = (v: Partial<Brush>) => setBrush(v, key),
    D = (n: string, d: Dyn, on: (d: Dyn) => void, o: { max?: number; dir?: boolean; min?: boolean } = {}) => (
      <>
        <Row name={n + ' Jitter'} v={d.jit} on={v => on({ ...d, jit: v })} min={0} max={o.max ?? 100} unit="%" curve={(o.max ?? 0) > 200} />
        <div className="prow sub">
          <span className="plb">Control</span>
          <Sel
            v={d.ctl}
            on={v => on({ ...d, ctl: v })}
            title={n + ' control'}
            opts={[
              ...CTL,
              ...(o.dir
                ? ([
                    ['dir', 'Direction'],
                    ['init', 'Initial Direction'],
                  ] as [Control, string][])
                : []),
            ]}
          />
          {d.ctl === 'fade' && <NumBox v={d.fade} on={v => on({ ...d, fade: v })} min={1} max={9999} label="Fade steps" w={54} />}
        </div>
        {o.min && <Row name={'Minimum ' + n} v={d.min} on={v => on({ ...d, min: v })} min={0} max={100} unit="%" />}
      </>
    )
  const SEC: [string, string, boolean | null, ((v: boolean) => void) | null][] = [
    ['tip', 'Brush Tip Shape', null, null],
    ['shape', 'Shape Dynamics', b.shape.on, v => set({ shape: { ...b.shape, on: v } })],
    ['scatter', 'Scattering', b.scatter.on, v => set({ scatter: { ...b.scatter, on: v } })],
    ['tex', 'Texture', b.tex.on, v => set({ tex: { ...b.tex, on: v, pat: b.tex.pat || PATTERNS[0].id } })],
    ['dual', 'Dual Brush', b.dual.on, v => set({ dual: { ...b.dual, on: v } })],
    ['color', 'Color Dynamics', b.color.on, v => set({ color: { ...b.color, on: v } })],
    ['xfer', 'Transfer', b.xfer.on, v => set({ xfer: { ...b.xfer, on: v } })],
    ['noise', 'Noise', b.noise, v => set({ noise: v })],
    ['wet', 'Wet Edges', b.wet, v => set({ wet: v })],
    ['build', 'Build-up', b.build, v => set({ build: v })],
    ['smooth', 'Smoothing', b.smooth, v => set({ smooth: v, smoothing: v ? Math.max(10, b.smoothing) : 0 })],
  ]
  const tips = [...ownTips.values(), ...TIPS] as { id: string; name: string }[],
    TipGrid = ({ v, on }: { v?: string; on: (id?: string) => void }) => (
      <div className="ptips">
        <button aria-pressed={!v} title="Round" aria-label="Round" onClick={() => on(undefined)}>
          <LazyPic k="tip-round" make={() => tipPic({ ...b, tip: undefined, hard: 60, round: 100, size: 40 })} />
        </button>
        {tips.map(t => (
          <button key={t.id} title={t.name} aria-label={t.name} aria-pressed={v === t.id} onClick={() => on(t.id)}>
            <LazyPic
              k={'tip-' + t.id}
              make={() => tipPic({ ...b, tip: t.id, angle: 0, round: 100, flipX: false, flipY: false, size: 40 })}
            />
          </button>
        ))}
      </div>
    ),
    live = `${JSON.stringify(b)}`
  return (
    <div className="pbs">
      <nav>
        {SEC.map(([k, n, v, on]) => (
          <div key={k} className={cx(tab === k && 'on')}>
            {v !== null && <input type="checkbox" aria-label={n} checked={v} onChange={e => on!(e.target.checked)} />}
            <button
              onClick={() => {
                setTab(['noise', 'wet', 'build', 'smooth'].includes(k) ? tab : k)
                if (v === false) on!(true)
                else if (['noise', 'wet', 'build', 'smooth'].includes(k)) on!(!v)
              }}
            >
              {n}
            </button>
          </div>
        ))}
      </nav>
      <div className="pbb">
        {tab === 'tip' && (
          <>
            <TipGrid v={b.tip} on={tip => set({ tip })} />
            <Row name="Size" v={b.size} on={v => set({ size: v })} min={1} max={3000} unit="px" curve />
            <div className="prow">
              <Check name="Flip X" v={b.flipX} on={v => set({ flipX: v })} />
              <Check name="Flip Y" v={b.flipY} on={v => set({ flipY: v })} />
            </div>
            <Angle v={b.angle} on={v => set({ angle: v })} />
            <Row name="Roundness" v={b.round} on={v => set({ round: v })} min={1} max={100} unit="%" />
            {!b.tip && <Row name="Hardness" v={b.hard} on={v => set({ hard: v })} min={0} max={100} unit="%" />}
            <Row name="Spacing" v={b.space} on={v => set({ space: v, spaceOn: true })} min={1} max={1000} unit="%" curve />
          </>
        )}
        {tab === 'shape' && (
          <>
            {D('Size', b.shape.size, d => set({ shape: { ...b.shape, on: true, size: d } }), { min: true })}
            {D('Angle', b.shape.angle, d => set({ shape: { ...b.shape, on: true, angle: d } }), { dir: true })}
            {D('Roundness', b.shape.round, d => set({ shape: { ...b.shape, on: true, round: d } }), { min: true })}
            <div className="prow">
              <Check name="Flip X Jitter" v={b.shape.flipX} on={v => set({ shape: { ...b.shape, flipX: v } })} />
              <Check name="Flip Y Jitter" v={b.shape.flipY} on={v => set({ shape: { ...b.shape, flipY: v } })} />
            </div>
          </>
        )}
        {tab === 'scatter' && (
          <>
            <Row
              name="Scatter"
              v={b.scatter.amt.jit}
              on={v => set({ scatter: { ...b.scatter, on: true, amt: { ...b.scatter.amt, jit: v } } })}
              min={0}
              max={1000}
              unit="%"
              curve
            />
            <Check name="Both Axes" v={b.scatter.both} on={v => set({ scatter: { ...b.scatter, both: v } })} />
            <Row name="Count" v={b.scatter.count} on={v => set({ scatter: { ...b.scatter, on: true, count: v } })} min={1} max={16} />
            <Row
              name="Count Jitter"
              v={b.scatter.cjit.jit}
              on={v => set({ scatter: { ...b.scatter, cjit: { ...b.scatter.cjit, jit: v } } })}
              min={0}
              max={100}
              unit="%"
            />
          </>
        )}
        {tab === 'tex' && (
          <>
            <PatPick v={{ id: b.tex.pat, scale: b.tex.scale }} on={p => set({ tex: { ...b.tex, on: true, pat: p.id, scale: p.scale } })} />
            <Check name="Invert" v={b.tex.invert} on={v => set({ tex: { ...b.tex, invert: v } })} />
            <Check name="Texture Each Tip" v={b.tex.each} on={v => set({ tex: { ...b.tex, each: v } })} />
            <Sel
              name="Mode"
              v={b.tex.mode}
              on={v => set({ tex: { ...b.tex, mode: v } })}
              opts={[
                ['multiply', 'Multiply'],
                ['subtract', 'Subtract'],
                ['darken', 'Darken'],
                ['overlay', 'Overlay'],
                ['height', 'Height'],
              ]}
            />
            <Row name="Depth" v={b.tex.depth} on={v => set({ tex: { ...b.tex, depth: v } })} min={0} max={100} unit="%" />
          </>
        )}
        {tab === 'dual' && (
          <>
            <TipGrid v={b.dual.tip} on={tip => set({ dual: { ...b.dual, on: true, tip } })} />
            <Sel
              name="Mode"
              v={b.dual.mode}
              on={v => set({ dual: { ...b.dual, mode: v } })}
              opts={[
                ['multiply', 'Multiply'],
                ['darken', 'Darken'],
                ['overlay', 'Overlay'],
                ['colordodge', 'Color Dodge'],
                ['linearburn', 'Linear Burn'],
              ]}
            />
            <Row name="Size" v={b.dual.size} on={v => set({ dual: { ...b.dual, size: v } })} min={1} max={1000} unit="px" curve />
            <Row name="Spacing" v={b.dual.space} on={v => set({ dual: { ...b.dual, space: v } })} min={1} max={1000} unit="%" curve />
            <Row name="Scatter" v={b.dual.scatter} on={v => set({ dual: { ...b.dual, scatter: v } })} min={0} max={1000} unit="%" curve />
            <Row name="Count" v={b.dual.count} on={v => set({ dual: { ...b.dual, count: v } })} min={1} max={16} />
          </>
        )}
        {tab === 'color' && (
          <>
            <Check name="Apply Per Tip" v={b.color.each} on={v => set({ color: { ...b.color, each: v } })} />
            {D('Foreground/Background', b.color.fb, d => set({ color: { ...b.color, on: true, fb: d } }))}
            {(
              [
                ['hue', 'Hue Jitter', 0],
                ['sat', 'Saturation Jitter', 0],
                ['bri', 'Brightness Jitter', 0],
                ['pure', 'Purity', -100],
              ] as const
            ).map(([k, n, m]) => (
              <Row key={k} name={n} v={b.color[k]} on={v => set({ color: { ...b.color, on: true, [k]: v } })} min={m} max={100} unit="%" />
            ))}
          </>
        )}
        {tab === 'xfer' && (
          <>
            {D('Opacity', b.xfer.op, d => set({ xfer: { ...b.xfer, on: true, op: d } }), { min: true })}
            {D('Flow', b.xfer.flow, d => set({ xfer: { ...b.xfer, on: true, flow: d } }), { min: true })}
          </>
        )}
      </div>
      <StrokeLive k={live} b={b} />
    </div>
  )
}
const StrokeLive = ({ b, k }: { b: Brush; k: string }) => {
  const [u, setU] = useState('')
  useEffect(() => {
    let live = true,
      o = ''
    const t = setTimeout(
      () =>
        void strokePic(b, 340, 84).then(x => {
          if (live) {
            o = x
            setU(x)
          }
        }),
      120,
    )
    return () => {
      live = false
      clearTimeout(t)
      if (o) setTimeout(() => URL.revokeObjectURL(o), 500)
    }
  }, [k])
  return <div className="plive">{u && <img src={u} alt="How a stroke looks" />}</div>
}
// ---- type ----
export const fontList = () => [...new Set([...(ps().opt['type.fonts'] ?? []), ...FONTS])] as string[]
export const WEIGHTS: [number, string][] = [
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'Semibold'],
  [700, 'Bold'],
  [800, 'Extra Bold'],
  [900, 'Black'],
]
export const setStyle = (v: Partial<TextStyle>, label = 'Set Character Style', merge?: string) => {
  typing.style(s => ({ ...s, ...v }), label, merge && merge + (typing.id ?? doc().act[0]))
  if (v.font || v.weight) {
    const s = typing.now()
    void loadFont(v.font ?? s?.font ?? 'Montserrat', v.weight ?? s?.weight ?? 600, s?.italic ?? false).then(() => {
      const l = act()
      if (l?.kind === 'text') quiet(d => patch(d, l.id, q => ({ ...q })))
      redrawText()
    })
  }
}
const redrawText = () =>
  void import('../smart').then(m => {
    const l = act()
    if (l?.kind === 'text')
      void import('../store').then(s => {
        s.quiet(d => patch(d, l.id, q => m.redo(q, d)))
        s.watch.dirty(null)
      })
  })
function Character() {
  usePhoto(s => s.tick)
  const d = useSteady(),
    l = act(),
    s = {
      font: 'Montserrat',
      weight: 600,
      size: 48,
      track: 0,
      lead: 0,
      base: 0,
      sx: 100,
      sy: 100,
      c: ps().fg,
      caps: '',
      ...opt('type', 'style', {} as object),
      ...typing.now(),
    } as TextStyle
  if (!d) return none
  const t = l?.text,
    tg = (k: keyof TextStyle, on: any, off: any, I: any, n: string) => (
      <button
        className={cx('ib', (s as any)[k] === on && 'on')}
        title={n}
        aria-label={n}
        aria-pressed={(s as any)[k] === on}
        onClick={() => setStyle({ [k]: (s as any)[k] === on ? off : on })}
      >
        <I size={14} />
      </button>
    ),
    N = (k: keyof TextStyle, n: string, a: number, b: number, u?: string, st = 1) => (
      <div className="prow">
        <span className="plb">{n}</span>
        <NumBox
          v={(s as any)[k]}
          on={v => setStyle({ [k]: v }, 'Set Character Style', 'ch' + k)}
          min={a}
          max={b}
          unit={u}
          step={st}
          label={n}
        />
      </div>
    )
  return (
    <div className="pad2 pchar">
      <Sel
        v={s.font}
        on={f => setStyle({ font: f })}
        title="Font"
        opts={fontList().map(f => [f, f.replace(' Variable', '')] as [string, string])}
      />
      <div className="prow">
        <Sel v={s.weight} on={w => setStyle({ weight: w })} title="Font style" opts={WEIGHTS} />
        <button
          className="b2 lite"
          onClick={() =>
            void addFontFile().then((f: any) => {
              if (f) {
                setOpt('type', 'fonts', [...(ps().opt['type.fonts'] ?? []), f])
                setStyle({ font: f })
              }
            })
          }
        >
          Add a font…
        </button>
      </div>
      {N('size', 'Size', 1, 2000, 'px')}
      <div className="prow">
        <span className="plb">Leading</span>
        <Sel
          v={s.lead ? 'set' : 'auto'}
          on={v => setStyle({ lead: v === 'auto' ? 0 : Math.round(s.size * 1.2) })}
          title="Leading"
          opts={[
            ['auto', 'Auto'],
            ['set', 'Set'],
          ]}
        />
        {s.lead > 0 && (
          <NumBox v={s.lead} on={v => setStyle({ lead: v }, 'Leading', 'chlead')} min={1} max={4000} unit="px" label="Leading" w={64} />
        )}
      </div>
      {N('track', 'Tracking', -500, 2000)}
      {N('sy', 'Vertical Scale', 1, 1000, '%')}
      {N('sx', 'Horizontal Scale', 1, 1000, '%')}
      {N('base', 'Baseline Shift', -1000, 1000, 'px')}
      <div className="prow">
        <span className="plb">Color</span>
        <Sw
          c={s.c}
          on={c => {
            setStyle({ c }, 'Set Text Color', 'chc')
            pset({ fg: c })
          }}
          title="Text color"
        />
      </div>
      <div className="prow ibs">
        {tg('fauxBold', true, false, Bold, 'Faux bold')}
        {tg('italic', true, false, Italic, 'Italic')}
        {tg('caps', 'all', '', CaseUpper, 'All caps')}
        <button
          className={cx('ib', s.caps === 'small' && 'on')}
          title="Small caps"
          aria-label="Small caps"
          onClick={() => setStyle({ caps: s.caps === 'small' ? '' : 'small' })}
        >
          <b style={{ fontSize: 11 }}>
            T<small>T</small>
          </b>
        </button>
        {tg('under', true, false, Underline, 'Underline')}
        {tg('strike', true, false, Strikethrough, 'Strikethrough')}
      </div>
      {t && l && (
        <>
          <h4 className="ph4">Paragraph</h4>
          <Seg
            v={t.align}
            on={a => {
              setOpt('type', 'align', a)
              O.setText(l.id, t => ({ ...t, align: a }), 'Align Text')
            }}
            opts={[
              ['left', 'Left'],
              ['center', 'Center'],
              ['right', 'Right'],
              ['justify', 'Justify'],
            ]}
            title="Alignment"
          />
          <div className="prow">
            <button
              className="b2"
              onClick={() =>
                O.setText(
                  l.id,
                  t => ({ ...t, box: t.box ? undefined : { w: Math.round(d.w * 0.6), h: Math.round(d.h * 0.3) } }),
                  t.box ? 'Convert to Point Text' : 'Convert to Paragraph Text',
                )
              }
            >
              {t.box ? 'Make point text' : 'Make a text box'}
            </button>
            <button className="b2" onClick={() => pset({ dlg: { k: 'textwarp' } })}>
              <Waves size={14} />
              {t.warp && t.warp.style !== 'none' ? WARP_NAMES[t.warp.style] : 'Warp…'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
const Source = () => {
  const c = usePhoto(s => s.clone)
  usePhoto(s => s.opt)
  const N = (k: string, n: string, d: number, a: number, b: number, u: string) => (
    <Row name={n} v={opt('source', k, d)} on={v => setOpt('source', k, v)} min={a} max={b} unit={u} />
  )
  return (
    <div className="pad2">
      <p className="note tight">
        {c.set
          ? `Copying from ${Math.round(c.x)}, ${Math.round(c.y)}`
          : 'Alt+click the picture with the Clone Stamp or Healing Brush to set the source.'}
      </p>
      {N('scale', 'Scale', 100, 10, 400, '%')}
      {N('angle', 'Rotate', 0, -180, 180, '°')}
      <Check name="Flip horizontally" v={opt('source', 'flip', false)} on={v => setOpt('source', 'flip', v)} />
      <button
        className="b2 lite"
        onClick={() => {
          setOpt('source', 'scale', 100)
          setOpt('source', 'angle', 0)
          setOpt('source', 'flip', false)
        }}
      >
        Reset
      </button>
    </div>
  )
}
// ---- properties: whatever belongs to the picked layer ----
function Properties() {
  const d = useSteady()
  usePhoto(s => s.tick)
  if (!d) return none
  const l = active(d)
  if (!l)
    return (
      <div className="pad2 pinfo">
        <p>
          <span>Document</span>
          <b>
            {d.w} × {d.h} px
          </b>
        </p>
        <div className="prow">
          <button className="b2" onClick={() => pset({ dlg: { k: 'imgsize' } })}>
            Image Size
          </button>
          <button className="b2" onClick={() => pset({ dlg: { k: 'canvas' } })}>
            Canvas Size
          </button>
        </div>
      </div>
    )
  const b = O.layerBox(l),
    up = (label: string, f: (l: Layer) => Layer, m?: string) => edit(label, d => patch(d, l.id, f), { merge: m && m + l.id })
  if (d.on === 'mask' && l.mask)
    return (
      <div className="pad2">
        <h4 className="ph4">Layer Mask</h4>
        <Row
          name="Density"
          v={l.mask.density}
          on={v => up('Mask Density', q => ({ ...q, mask: { ...q.mask!, density: v } }), 'md')}
          min={0}
          max={100}
          unit="%"
        />
        <Row
          name="Feather"
          v={l.mask.feather}
          on={v => up('Mask Feather', q => ({ ...q, mask: { ...q.mask!, feather: v } }), 'mf')}
          min={0}
          max={250}
          step={0.1}
          unit="px"
          curve
        />
        <div className="prow wrap">
          <button
            className="b2"
            onClick={() =>
              void import('../refine').then(r => {
                if (d.sel) O.deselect()
                r.start()
              })
            }
          >
            Select and Mask…
          </button>
          <button className="b2" onClick={() => O.maskOp('invert')}>
            Invert
          </button>
          <button className="b2" onClick={() => O.maskOp('toggle')}>
            {l.mask.on ? 'Disable' : 'Enable'}
          </button>
          <button className="b2" onClick={() => O.loadLayer(l.id, 'new', true)}>
            Load as selection
          </button>
          <button className="b2" onClick={() => O.maskOp('apply')}>
            Apply
          </button>
        </div>
        {l.kind === 'adjust' && (
          <button className="b2 lite" onClick={() => pick([l.id])}>
            Show the adjustment
          </button>
        )}
      </div>
    )
  if (l.kind === 'adjust') {
    const def = adjDef(l.adj!.k),
      I = AICON[l.adj!.k]
    return (
      <div className="pad2">
        <h4 className="ph4">
          <I size={15} />
          {def.name}
        </h4>
        <AdjustPanel key={l.id} k={l.adj!.k} v={l.adj!.v} on={v => O.setAdjust(l.id, v)} />
        <div className="lbar in">
          <button
            className={cx('ib', l.clip && 'on')}
            title="Clip to the layer below"
            aria-label="Clip to the layer below"
            onClick={O.clip}
          >
            ↳
          </button>
          <button
            className="ib"
            title="See before"
            aria-label="See before"
            onPointerDown={() => {
              O.toggleVis(l.id)
              addEventListener('pointerup', () => undo(), { once: true })
            }}
          >
            <Eye size={14} />
          </button>
          <button className="ib" title="Reset" aria-label="Reset" onClick={() => O.setAdjust(l.id, def.d(), 'reset')}>
            <RotateCcw size={14} />
          </button>
          <button className="ib" title="Delete" aria-label="Delete" onClick={() => O.del()}>
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    )
  }
  const pos = b && (
    <div className="pgridn">
      <label>
        W<NumBox v={b[2] - b[0]} on={v => sizeTo(l, v, 0)} min={1} unit="px" label="Width" />
      </label>
      <label>
        H<NumBox v={b[3] - b[1]} on={v => sizeTo(l, 0, v)} min={1} unit="px" label="Height" />
      </label>
      <label>
        X<NumBox v={b[0]} on={v => O.nudge(Math.round(v - b[0]), 0)} unit="px" label="X" />
      </label>
      <label>
        Y<NumBox v={b[1]} on={v => O.nudge(0, Math.round(v - b[1]))} unit="px" label="Y" />
      </label>
    </div>
  )
  if (l.kind === 'fill') {
    const p = l.paint!
    return (
      <div className="pad2">
        <h4 className="ph4">Fill</h4>
        {p.k === 'color' ? (
          <div className="prow">
            <span className="plb">Color</span>
            <Sw c={p.c} on={c => up('Color Fill', q => ({ ...q, paint: { k: 'color', c } }), 'pf')} />
          </div>
        ) : p.k === 'gradient' ? (
          <>
            <div className="prow">
              <span className="plb">Gradient</span>
              <GradChip
                g={p.grad}
                w={150}
                on={() => askGrad(p.grad, g => up('Gradient Fill', q => ({ ...q, paint: { ...(q.paint as any), grad: g } }), 'pf'))}
              />
            </div>
            <Sel
              name="Style"
              v={p.kind}
              on={v => up('Gradient Fill', q => ({ ...q, paint: { ...(q.paint as any), kind: v } }))}
              opts={ANGLES}
            />
            <Angle v={p.angle} on={v => up('Gradient Fill', q => ({ ...q, paint: { ...(q.paint as any), angle: v } }), 'pfa')} />
            <Row
              name="Scale"
              v={p.scale}
              on={v => up('Gradient Fill', q => ({ ...q, paint: { ...(q.paint as any), scale: v } }), 'pfs')}
              min={1}
              max={1000}
              unit="%"
              curve
            />
            <Check
              name="Reverse"
              v={!!p.reverse}
              on={v => up('Gradient Fill', q => ({ ...q, paint: { ...(q.paint as any), reverse: v } }))}
            />
          </>
        ) : (
          <PatPick v={p.pat} on={pat => up('Pattern Fill', q => ({ ...q, paint: { k: 'pattern', pat } }), 'pfp')} />
        )}
      </div>
    )
  }
  if (l.kind === 'text') return <Character />
  if (l.kind === 'shape') {
    const s = l.shape!,
      v = s.live,
      up2 = (x: Partial<typeof s>, m?: string) => O.setShape(l.id, q => ({ ...q, ...x }), 'Edit Shape', m),
      liveUp = (x: Partial<NonNullable<typeof v>>, m: string) =>
        void import('../path').then(P => {
          const n = { ...v!, ...x }
          O.setShape(l.id, q => ({ ...q, live: n, subs: P.liveSubs(n, CUSTOM_SHAPES.find(c => c.id === n.id)?.subs) }), 'Edit Shape', m)
        })
    return (
      <div className="pad2">
        <h4 className="ph4">Shape</h4>
        {pos}
        <PaintRow name="Fill" p={s.fill} on={fill => up2({ fill }, 'shf')} />
        <PaintRow name="Stroke" p={s.stroke} on={stroke => up2({ stroke }, 'shs')} />
        {s.stroke.k !== 'none' && (
          <>
            <Row name="Stroke Width" v={s.sw} on={sw => up2({ sw }, 'shw')} min={0.5} max={300} step={0.5} unit="px" curve />
            <Seg
              v={s.align}
              on={align => up2({ align })}
              opts={[
                ['inside', 'Inside'],
                ['center', 'Center'],
                ['outside', 'Outside'],
              ]}
              title="Stroke position"
            />
            <Sel
              name="Line"
              v={(s.dash ?? []).join() || 'solid'}
              on={x => up2({ dash: x === 'solid' ? undefined : x.split(',').map(Number) })}
              opts={[
                ['solid', 'Solid'],
                ['4,2', 'Dashed'],
                ['0.01,2', 'Dotted'],
                ['8,3,2,3', 'Dash and dot'],
              ]}
            />
            <Sel
              name="Caps"
              v={s.cap}
              on={cap => up2({ cap })}
              opts={[
                ['butt', 'Flat'],
                ['round', 'Round'],
                ['square', 'Square'],
              ]}
            />
            <Sel
              name="Corners"
              v={s.join}
              on={join => up2({ join })}
              opts={[
                ['miter', 'Sharp'],
                ['round', 'Round'],
                ['bevel', 'Cut'],
              ]}
            />
          </>
        )}
        {v && (v.k === 'rect' || v.k === 'polygon' || v.k === 'star') && (
          <Row
            name="Corner Radius"
            v={v.r?.[0] ?? 0}
            on={r => liveUp({ r: [r, r, r, r] }, 'shr')}
            min={0}
            max={Math.round(Math.min(v.w, v.h) / 2) || 1}
            unit="px"
          />
        )}
        {v?.k === 'rect' && (
          <div className="pgridn">
            {['Top left', 'Top right', 'Bottom right', 'Bottom left'].map((n, i) => (
              <label key={n} title={n}>
                {'◜◝◞◟'[i]}
                <NumBox
                  v={v.r?.[i] ?? 0}
                  on={r => liveUp({ r: [0, 1, 2, 3].map(k => (k === i ? r : (v.r?.[k] ?? 0))) }, 'shr')}
                  min={0}
                  unit="px"
                  label={n}
                />
              </label>
            ))}
          </div>
        )}
        {v && (v.k === 'polygon' || v.k === 'star') && (
          <Row name={v.k === 'star' ? 'Points' : 'Sides'} v={v.sides ?? 5} on={sides => liveUp({ sides }, 'shn')} min={3} max={60} />
        )}
        {v?.k === 'star' && <Row name="Star Ratio" v={v.inset ?? 50} on={inset => liveUp({ inset }, 'shi')} min={1} max={99} unit="%" />}
      </div>
    )
  }
  if (l.kind === 'smart') {
    const i = d.inner[l.smart!.doc]
    return (
      <div className="pad2">
        <h4 className="ph4">Smart Object</h4>
        {pos}
        <p className="note tight">
          Inside: {i?.w} × {i?.h} px, kept at full quality
        </p>
        <div className="prow wrap">
          <button className="b2" onClick={() => O.openSmart(l.id)}>
            Edit Contents
          </button>
          <button className="b2" onClick={() => void import('../stack').then(s => s.replaceInner())}>
            Replace…
          </button>
          <button className="b2" onClick={() => O.rasterize([l.id])}>
            Turn into Pixels
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="pad2">
      <h4 className="ph4">{l.kind === 'group' ? 'Group' : 'Pixel Layer'}</h4>
      {pos}
      <h4 className="ph4">Quick Actions</h4>
      <div className="prow wrap">
        {l.kind === 'pixel' && (
          <>
            <button className="b2" onClick={() => void import('../tools').then(t => t.removeBackground())}>
              Remove Background
            </button>
            <button className="b2" onClick={() => void import('../tools').then(t => t.selectSubject())}>
              Select Subject
            </button>
            <button className="b2" onClick={() => openFilter('light')}>
              Light & Color…
            </button>
          </>
        )}
        <button className="b2" onClick={() => O.toSmart()}>
          Make a Smart Object
        </button>
        <button className="b2" onClick={() => styleDlg()}>
          Layer Style…
        </button>
      </div>
      {l.blendIf && <p className="note">Blend If is on for this layer.</p>}
    </div>
  )
}
function sizeTo(l: Layer, w: number, h: number) {
  const b = O.layerBox(l)
  if (!b) return
  const kx = w ? w / (b[2] - b[0]) : 1,
    ky = h ? h / (b[3] - b[1]) : 1
  edit(
    'Free Transform',
    d =>
      patch(d, l.id, q =>
        O.transformed(
          q,
          { m: [kx, 0, b[0] - kx * b[0], 0, ky, b[1] - ky * b[1], 0, 0, 1], from: [b[0], b[1], b[2], b[1], b[2], b[3], b[0], b[3]] },
          d,
        ),
      ),
    { merge: 'size' + l.id },
  )
}
import type { Paint } from '../types'
export function PaintRow({ name, p, on }: { name: string; p: Paint; on: (p: Paint) => void }) {
  return (
    <div className="prow">
      <span className="plb">{name}</span>
      <Sel
        v={p.k}
        title={name}
        on={k =>
          on(
            k === 'none'
              ? { k }
              : k === 'color'
                ? { k, c: ps().fg }
                : k === 'gradient'
                  ? { k, grad: liveGrad(), kind: 'linear', angle: 90, scale: 100 }
                  : { k: 'pattern', pat: { id: ps().pattern || PATTERNS[0].id, scale: 100 } },
          )
        }
        opts={[
          ['none', 'None'],
          ['color', 'Color'],
          ['gradient', 'Gradient'],
          ['pattern', 'Pattern'],
        ]}
      />
      {p.k === 'color' && <Sw c={p.c} on={c => on({ k: 'color', c })} title={name + ' color'} />}
      {p.k === 'gradient' && <GradChip g={p.grad} w={70} on={() => askGrad(p.grad, g => on({ ...p, grad: g }))} />}
    </div>
  )
}
// ---- frames ----
let playing = 0
function Frames() {
  const d = useSteady(),
    [play, setPlay] = useState(false),
    el = useRef<HTMLDivElement>(null)
  useEffect(() => () => clearTimeout(playing), [])
  if (!d) return none
  const f = d.frames,
    to = (i: number) =>
      quiet(x => {
        const cur = x.frames!,
          saved = { ...cur, list: cur.list.map((q, k) => (k === cur.cur ? { ...q, st: snap(x) } : q)) }
        const n = applyFrame({ ...x, frames: { ...saved, cur: i } }, saved.list[i])
        return n
      })
  const step = (i: number) => {
      to(i)
      void import('../store').then(s => s.watch.dirty(null))
      playing = window.setTimeout(
        () => {
          const n = open()?.doc.frames
          if (n) step((n.cur + 1) % n.list.length)
        },
        Math.max(20, open()!.doc.frames!.list[i].delay),
      )
    },
    stop = () => {
      clearTimeout(playing)
      setPlay(false)
    },
    up = (g: (f: NonNullable<Doc['frames']>, d: Doc) => NonNullable<Doc['frames']>, label = 'Frames') =>
      edit(label, d => {
        const s = d.frames!,
          cur = { ...s, list: s.list.map((q, k) => (k === s.cur ? { ...q, st: snap(d) } : q)) },
          n = g(cur, d)
        return applyFrame({ ...d, frames: n }, n.list[n.cur])
      })
  if (!f)
    return (
      <div className="pad2">
        <p className="note tight">
          Make a moving picture: each frame remembers which layers show, where they are and how see-through they are.
        </p>
        <button
          className="b2 pri"
          onClick={() =>
            edit('Create Frame Animation', d => ({ ...d, frames: { cur: 0, loop: 0, list: [{ id: uid('g'), delay: 100, st: snap(d) }] } }))
          }
        >
          Create Frame Animation
        </button>
        <button
          className="b2"
          disabled={d.layers.length < 2}
          onClick={() =>
            edit('Make Frames From Layers', d => {
              const vis = [...d.layers].reverse(),
                all = snap(d)
              return applyFrame(
                {
                  ...d,
                  frames: {
                    cur: 0,
                    loop: 0,
                    list: vis.map(l => ({
                      id: uid('g'),
                      delay: 100,
                      st: Object.fromEntries(
                        Object.entries(all).map(([k, v]) => [k, d.layers.some(x => x.id === k) ? { ...v, vis: k === l.id } : v]),
                      ),
                    })),
                  },
                },
                { id: '', delay: 0, st: {} },
              )
            })
          }
        >
          Make Frames From Layers
        </button>
      </div>
    )
  return (
    <div className="pfrm">
      <div className="fl" ref={el}>
        {f.list.map((q, i) => (
          <div
            key={q.id}
            className={cx(i === f.cur && 'on')}
            onClick={() => {
              stop()
              to(i)
              void import('../store').then(s => s.watch.dirty(null))
            }}
          >
            <FramePic d={d} i={i} />
            <span>{i + 1}</span>
            <NumBox
              v={q.delay}
              on={v => up(s => ({ ...s, list: s.list.map((x, k) => (k === i ? { ...x, delay: v } : x)) }))}
              min={20}
              max={60000}
              unit="ms"
              label="Delay"
              w={62}
            />
          </div>
        ))}
      </div>
      <div className="lbar">
        <button
          className="ib"
          title={play ? 'Stop' : 'Play'}
          aria-label={play ? 'Stop' : 'Play'}
          onClick={() => {
            if (play) return stop()
            setPlay(true)
            step(f.cur)
          }}
        >
          {play ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <button
          className="ib"
          title="Duplicate frame"
          aria-label="Duplicate frame"
          onClick={() =>
            up(s => ({
              ...s,
              cur: s.cur + 1,
              list: [...s.list.slice(0, s.cur + 1), { ...s.list[s.cur], id: uid('g') }, ...s.list.slice(s.cur + 1)],
            }))
          }
        >
          <Plus size={16} />
        </button>
        <button
          className="ib"
          title="Tween to the next frame"
          aria-label="Tween"
          disabled={f.list.length < 2}
          onClick={() =>
            up(s => {
              const a = s.list[s.cur],
                b = s.list[(s.cur + 1) % s.list.length],
                n = 5,
                mid = Array.from({ length: n }, (_, k) => {
                  const t = (k + 1) / (n + 1)
                  return {
                    id: uid('g'),
                    delay: a.delay,
                    st: Object.fromEntries(
                      Object.entries(a.st).map(([id, v]) => {
                        const w = b.st[id] ?? v
                        return [
                          id,
                          {
                            vis: v.vis || w.vis,
                            op: Math.round((v.vis ? v.op : 0) + ((w.vis ? w.op : 0) - (v.vis ? v.op : 0)) * t),
                            x: Math.round(v.x + (w.x - v.x) * t),
                            y: Math.round(v.y + (w.y - v.y) * t),
                          },
                        ]
                      }),
                    ),
                  }
                })
              return { ...s, list: [...s.list.slice(0, s.cur + 1), ...mid, ...s.list.slice(s.cur + 1)] }
            }, 'Tween')
          }
        >
          <Waves size={15} />
        </button>
        <button
          className="ib"
          title="Delete frame"
          aria-label="Delete frame"
          disabled={f.list.length < 2}
          onClick={() => up(s => ({ ...s, cur: Math.max(0, s.cur - 1), list: s.list.filter((_, i) => i !== s.cur) }))}
        >
          <Trash2 size={15} />
        </button>
        <span className="sp" />
        <button className="b2" onClick={() => pset({ dlg: { k: 'gif' } })}>
          Save GIF…
        </button>
        <button
          className="b2 lite"
          onClick={() => {
            stop()
            edit('Remove Animation', d => ({ ...d, frames: undefined }))
          }}
        >
          Remove
        </button>
      </div>
    </div>
  )
}
const FramePic = ({ d, i }: { d: Doc; i: number }) => {
  const el = useRef<HTMLCanvasElement>(null),
    f = d.frames!.list[i],
    live = i === d.frames!.cur
  useEffect(() => {
    const c = picture({ ...(live ? d : applyFrame(d, f)), frames: undefined }, 96),
      k = el.current
    if (k) {
      k.width = c.width
      k.height = c.height
      k.getContext('2d')!.drawImage(c, 0, 0)
    }
  }, [f.st, live && d.layers])
  return <canvas ref={el} />
}
// ---- actions ----
function Actions() {
  usePhoto(s => s.tick)
  const [, f] = useState(0),
    all: Action[] = [...mine.actions, ...BUILT]
  return (
    <div className="lays">
      <div className="llist">
        {all.map(a => (
          <div key={a.id} className={cx('lrow', rec.on === a && 'on')}>
            <button
              className="ib"
              title="Play"
              aria-label={'Play ' + a.name}
              disabled={!!rec.on || !open()}
              onClick={() => void runAction(a)}
            >
              <Play size={13} fill="currentColor" />
            </button>
            <span className="nm">{a.name}</span>
            <em>{a.steps.length} steps</em>
            {!BUILT.includes(a) && (
              <button
                className="ib"
                aria-label="Delete action"
                onClick={() => {
                  mine.actions = mine.actions.filter(x => x !== a)
                  void saveOwn()
                  f(n => n + 1)
                }}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="lbar">
        <button
          className={cx('b2', rec.on && 'on')}
          onClick={() => {
            if (rec.on) {
              const a = rec.on
              rec.on = null
              if (a.steps.length) {
                mine.actions.unshift(a)
                void saveOwn()
              }
            } else rec.on = { id: uid('a'), name: `Action ${mine.actions.length + 1}`, steps: [] }
            f(n => n + 1)
          }}
        >
          {rec.on ? (
            <>
              <Square size={12} fill="currentColor" />
              Stop ({rec.on.steps.length})
            </>
          ) : (
            <>
              <Circle size={12} fill="#ff4d4d" stroke="none" />
              Record
            </>
          )}
        </button>
        {rec.on && (
          <input
            className="ptx"
            value={rec.on.name}
            aria-label="Action name"
            onChange={e => {
              rec.on!.name = e.target.value
              f(n => n + 1)
            }}
            onKeyDown={e => e.stopPropagation()}
          />
        )}
      </div>
    </div>
  )
}
export const PANELS: Record<string, () => ReactNode> = {
  color: Color,
  swatches: SwatchPanel,
  gradients: GradPanel,
  patterns: PatternPanel,
  shapes: () => <ShapePanel />,
  navigator: Navigator,
  histogram: Histogram,
  info: Info,
  properties: Properties,
  presets: Presets,
  adjustments: Adjustments,
  styles: StylePanel,
  layers: Layers,
  channels: Channels,
  paths: Paths,
  history: History,
  actions: Actions,
  brushes: () => <Brushes />,
  brushset: BrushSettings,
  char: Character,
  source: Source,
  frames: Frames,
}
