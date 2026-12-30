import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import {
  Aperture,
  BoxSelect,
  Check as CheckI,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crop,
  Ellipsis,
  FlipHorizontal2,
  FlipVertical2,
  Focus,
  Frame,
  Layers as LayersI,
  Move,
  Paintbrush,
  PanelsTopLeft,
  Redo2,
  RotateCcw,
  RotateCw,
  Scaling,
  Search,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  SquareDashed,
  Star,
  SunMedium,
  Type,
  Undo2,
  Wand2,
  X,
  Bandage,
  Contrast,
  Feather,
  ImagePlus,
  Maximize,
  Palette,
  Replace,
  Smile,
  Waves,
} from 'lucide-react'
import type { PanelId, ToolId } from '../store'
import { act, open, opt, ps, pset, redo, setBrush, setOpt, undo, usePhoto } from '../store'
import { setTool, selectSubject, cropEnd } from '../tools'
import { cssOf } from '../paint'
import { askColor, cx, drag, popup, Row, Sel, useSteady } from '../ui/kit'
import { TOOLS, fields, type Field } from '../ui/defs'
import { menus, openAdjust, openFilter, panelNames, phoneUi, styleDlg, GROUPS as FG, GALLERY } from '../ui/menus'
import { AICON, LayerPic, PANELS } from '../ui/panels'
import { Dialogs } from '../ui/dialogs'
import { GradDialog } from '../ui/color'
import { OneField } from '../ui/OptBar'
import { Reshape, Refine } from '../ui/Modes'
import { FilterGrid } from '../ui/pics'
import { Stage, useKeys } from '../ui/Stage'
import { Welcome } from '../ui/Desktop'
import { FILTERS } from '../filters'
import { ADJUST } from '../adjust'
import * as O from '../ops'
import * as B from '../bend'
import * as L from '../liquify'
import * as R from '../refine'
import { typing } from '../typing'
import { WARPS, WARP_NAMES } from '../transform'
import { fit } from '../engine'
import { active } from '../doc'
import type { Item } from '../../ui/bits'
import { goHome } from '../ui/menus'
import { noteMenu } from '../actions'
import { placePick, exportAs, toVideo, saveFile } from '../io/files'
import { PAINTERS } from '../paintops'

/** The phone layout: the same editor with everything in reach of a thumb. Groups along the bottom, their tools above, settings above those, and sheets that push the picture up instead of covering it. */
type SheetK = PanelId | 'menu' | 'filters' | 'adjust' | 'export'
const usePh = create<{ cat: string; sheet: SheetK | null; tall: boolean; num: string }>(() => ({
  cat: 'Paint',
  sheet: null,
  tall: false,
  num: '',
}))
const sheet = (k: SheetK | null) => usePh.setState(s => ({ sheet: s.sheet === k ? null : k, tall: false }))
type Act = { n: string; I: any; t?: ToolId; run?: () => void; off?: () => boolean; on?: () => boolean }
const T = (t: ToolId, n: string): Act => ({ t, n, I: TOOLS[t].I, run: () => setTool(t) }),
  dlg = (k: string) => () => pset({ dlg: { k } }),
  sel = () => !open()?.doc.sel,
  none = () => !act()
const CATS: { n: string; I: any; a: Act[]; first?: ToolId; sheet?: SheetK }[] = [
  {
    n: 'Move',
    I: Move,
    first: 'move',
    a: [
      T('move', 'Move'),
      { n: 'Transform', I: Scaling, run: () => B.begin(), off: none },
      { n: 'Warp', I: Waves, run: () => B.begin('warp'), off: none },
      { n: 'Distort', I: Replace, run: () => B.begin('distort'), off: none },
      { n: 'Turn', I: RotateCw, run: () => O.turnLayer('cw'), off: none },
      { n: 'Mirror', I: FlipVertical2, run: () => O.turnLayer('h'), off: none },
      { n: 'Flip', I: FlipHorizontal2, run: () => O.turnLayer('v'), off: none },
      { n: 'Add photo', I: ImagePlus, run: () => void placePick(true) },
      T('hand', 'Hand'),
      T('ruler', 'Ruler'),
    ],
  },
  {
    n: 'Select',
    I: SquareDashed,
    first: 'quick',
    a: [
      T('quick', 'Quick'),
      T('object', 'Object'),
      { n: 'Subject', I: Focus, run: selectSubject },
      T('marquee', 'Box'),
      T('ellipse', 'Oval'),
      T('lasso', 'Lasso'),
      T('polylasso', 'Corners'),
      T('maglasso', 'Magnetic'),
      T('wand', 'Wand'),
      { n: 'Edge', I: Feather, run: R.start, off: sel },
      { n: 'Colors', I: Palette, run: dlg('range') },
      { n: 'Inverse', I: Contrast, run: O.inverse },
      { n: 'All', I: Maximize, run: O.selectAll },
      { n: 'Feather', I: Waves, run: () => pset({ dlg: { k: 'modsel', m: 'feather', name: 'Feather', v: 10 } }), off: sel },
      { n: 'Mask', I: BoxSelect, run: O.quickMask },
      { n: 'None', I: X, run: O.deselect, off: sel },
    ],
  },
  {
    n: 'Crop',
    I: Crop,
    first: 'crop',
    a: [
      T('crop', 'Crop'),
      T('pcrop', 'Perspective'),
      { n: 'Turn', I: RotateCw, run: () => O.turnImage('cw') },
      { n: 'Turn back', I: RotateCcw, run: () => O.turnImage('ccw') },
      { n: 'Mirror', I: FlipVertical2, run: () => O.turnImage('h') },
      { n: 'Image size', I: Scaling, run: dlg('imgsize') },
      { n: 'Canvas', I: Frame, run: dlg('canvas') },
    ],
  },
  { n: 'Presets', I: Star, sheet: 'presets', a: [] },
  { n: 'Adjust', I: SunMedium, sheet: 'adjust', a: [] },
  { n: 'Filters', I: Sparkles, sheet: 'filters', a: [] },
  {
    n: 'Retouch',
    I: Bandage,
    first: 'spot',
    a: [
      T('spot', 'Spot heal'),
      T('heal', 'Heal'),
      T('clone', 'Clone'),
      T('patch', 'Patch'),
      { n: 'Skin', I: Smile, run: () => openFilter('skin') },
      { n: 'Reshape', I: Waves, run: L.start },
      { n: 'Remove', I: Wand2, run: dlg('aware'), off: sel },
      T('camove', 'Move it'),
      T('dodge', 'Dodge'),
      T('burn', 'Burn'),
      T('sponge', 'Sponge'),
      T('blur', 'Blur'),
      T('sharpen', 'Sharpen'),
      T('smudge', 'Smudge'),
      T('redeye', 'Red eye'),
    ],
  },
  {
    n: 'Paint',
    I: Paintbrush,
    first: 'brush',
    a: [
      T('brush', 'Brush'),
      T('eraser', 'Eraser'),
      T('pencil', 'Pencil'),
      T('mixer', 'Mixer'),
      T('gradient', 'Gradient'),
      T('bucket', 'Fill'),
      T('eyedrop', 'Pick color'),
      T('recolor', 'Recolor'),
      T('patstamp', 'Pattern'),
      T('histbrush', 'History'),
      T('bgeraser', 'Erase bg'),
      T('mageraser', 'Magic erase'),
    ],
  },
  {
    n: 'Text',
    I: Type,
    first: 'type',
    a: [
      T('type', 'Text'),
      { n: 'Style', I: SlidersHorizontal, run: () => sheet('char') },
      { n: 'Warp', I: Waves, run: dlg('textwarp'), off: () => act()?.kind !== 'text' },
      { n: 'Effects', I: Star, run: () => styleDlg('presets'), off: none },
    ],
  },
  {
    n: 'Shapes',
    I: Shapes,
    first: 'rect',
    a: [
      T('rect', 'Rectangle'),
      T('oval', 'Ellipse'),
      T('polygon', 'Polygon'),
      T('star', 'Star'),
      T('line', 'Line'),
      T('custom', 'Shapes'),
      T('pen', 'Pen'),
      T('freepen', 'Freehand'),
      T('direct', 'Points'),
      T('pathsel', 'Path'),
      T('convert', 'Convert'),
    ],
  },
  {
    n: 'Style',
    I: Star,
    a: [
      { n: 'Styles', I: Star, run: () => styleDlg('presets'), off: none },
      ...(
        [
          ['shadow', 'Shadow'],
          ['stroke', 'Outline'],
          ['outerGlow', 'Glow'],
          ['bevel', 'Bevel'],
          ['innerShadow', 'Inner shadow'],
          ['innerGlow', 'Inner glow'],
          ['color', 'Color'],
          ['gradient', 'Gradient'],
          ['pattern', 'Pattern'],
          ['satin', 'Satin'],
        ] as const
      ).map(([k, n]) => ({
        n,
        I: ({ shadow: PanelsTopLeft, stroke: BoxSelect, outerGlow: Aperture, bevel: LayersI } as any)[k] ?? Palette,
        run: () => styleDlg(k),
        off: none,
      })),
      { n: 'Blending', I: SlidersHorizontal, run: () => styleDlg('blend'), off: none },
    ],
  },
  { n: 'More', I: Ellipsis, sheet: 'menu', a: [] },
]
/** The settings of the current tool as pills. A number opens its slider. */
function Opts() {
  const t = usePhoto(s => s.tool),
    num = usePh(s => s.num)
  usePhoto(s => s.opt)
  usePhoto(s => s.brush)
  usePhoto(s => s.tick & (s.mode === 'crop' ? -1 : 0))
  useSteady()
  const fs = fields(t).filter(f => f.t !== 'sep'),
    nums = fs.filter(f => f.t === 'num') as Extract<Field, { t: 'num' }>[],
    cur = nums.find(f => f.name === num) ?? nums.find(f => f.main) ?? null,
    side = PAINTERS.includes(t)
  const pill = (f: Field, i: number): ReactNode =>
    f.t === 'num' ? (
      <button key={i} className={cx('ppill', cur?.name === f.name && 'on')} onClick={() => usePh.setState({ num: f.name })}>
        <span>{f.name}</span>
        <b>
          {Math.abs(f.v) >= 10 ? Math.round(f.v) : Math.round(f.v * 10) / 10}
          {f.unit === '°' || f.unit === '%' ? f.unit : ''}
        </b>
      </button>
    ) : f.t === 'bool' ? (
      <button key={i} className={cx('ppill', f.v && 'on')} aria-pressed={f.v} onClick={() => f.set(!f.v)}>
        {f.name}
      </button>
    ) : f.t === 'pick' && f.opts !== ('blend' as any) ? (
      <button
        key={i}
        className="ppill"
        onClick={e => {
          const r = e.currentTarget.getBoundingClientRect()
          popup(
            f.opts.map(([v, n]) => ({ label: n, check: v === f.v, run: () => f.set(v) })),
            r.left,
            r.top - Math.min(420, f.opts.length * 40 + 12),
            180,
          )
        }}
      >
        {!f.opts.find(o => o[0] === f.v)?.[1].startsWith(f.name) && <span>{f.name}</span>}
        <b>{f.opts.find(o => o[0] === f.v)?.[1]}</b>
        <ChevronDown size={13} />
      </button>
    ) : (
      <span key={i} className="ppf">
        <OneField f={f} />
      </span>
    )
  return (
    <div className="ph-popt">
      {cur && (!side || num) && (
        <Row name={cur.name} v={cur.v} on={cur.set} min={cur.min} max={cur.max} step={cur.step} unit={cur.unit} curve={cur.curve} />
      )}
      <div className="hsc">{fs.map(pill)}</div>
    </div>
  )
}
/** Size and opacity up the side of the picture, for painting without looking away. Drag anywhere on one: it moves from where it is. */
function VBar({ v, max, curve, n, u, on }: { v: number; max: number; curve?: boolean; n: string; u: string; on: (v: number) => void }) {
  const [hint, setHint] = useState(false),
    q = (v - 1) / (max - 1),
    p = curve ? Math.pow(q, 1 / 2.6) : q
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation()
    e.preventDefault()
    const h = e.currentTarget.getBoundingClientRect().height
    setHint(true)
    drag(
      e,
      (_x, dy) => {
        const k = Math.max(0, Math.min(1, p - dy / h))
        on(Math.max(1, Math.round(1 + (max - 1) * (curve ? Math.pow(k, 2.6) : k))))
      },
      () => setHint(false),
    )
  }
  return (
    <>
      <div className="vb" role="slider" aria-label={n} aria-valuenow={v} aria-valuemin={1} aria-valuemax={max} onPointerDown={down}>
        <i style={{ height: p * 100 + '%' }} />
        <b style={{ bottom: `calc(${p * 100}% - 9px)` }} />
      </div>
      {hint && (
        <div className="ph-hint">
          {n} {v}
          {u}
        </div>
      )}
    </>
  )
}
function SideBars() {
  const t = usePhoto(s => s.tool),
    b = usePhoto(s => s.brush[s.tool]),
    hide = usePhoto(s => !!s.mode || !!s.dlg || !!(s as any).pickc),
    sh = usePh(s => s.sheet)
  if (!b || hide || sh || !PAINTERS.includes(t)) return null
  return (
    <div className="ph-side ph-ui">
      <VBar v={b.size} max={800} curve n="Size" u=" px" on={size => setBrush({ size })} />
      <VBar v={b.op} max={100} n={t === 'dodge' || t === 'burn' ? 'Exposure' : 'Opacity'} u="%" on={op => setBrush({ op })} />
    </div>
  )
}
function Chips() {
  const fg = usePhoto(s => s.fg),
    bg = usePhoto(s => s.bg),
    d = useSteady(),
    l = d && active(d),
    sh = usePh(s => s.sheet),
    dl = usePhoto(s => !!s.dlg || !!(s as any).pickc)
  if (sh || dl) return null
  return (
    <div className="ph-fab ph-ui">
      <button
        className="cl"
        aria-label="Color"
        style={{ background: cssOf(fg) }}
        onClick={() =>
          askColor(
            fg,
            c => {
              pset({ fg: c })
              if (act()?.kind === 'text' && ps().tool === 'type') typing.style(s => ({ ...s, c }), 'Set Text Color', 'fab')
            },
            'Color',
          )
        }
      >
        <i
          style={{ background: cssOf(bg) }}
          onClick={e => {
            e.stopPropagation()
            pset({ fg: bg, bg: fg })
          }}
        />
      </button>
      <button className="ly" aria-label="Layers" onClick={() => sheet('layers')}>
        {l && d ? <LayerPic l={l} d={d} n={30} /> : <LayersI size={18} />}
        <em>{d?.layers.length ?? 0}</em>
      </button>
    </div>
  )
}
/** The menus, one level at a time. */
function MenuSheet() {
  const [path, setPath] = useState<string[]>([]),
    all: Item[] = menus()
      .filter(([n]) => n !== 'Window')
      .map(([n, f]) => ({ label: n, sub: f() }))
      .concat([{ label: 'Panels', sub: panelNames.map(([k, n]) => ({ label: n, run: () => usePh.setState({ sheet: k }) })) } as any])
  let items = all
  for (const p of path) items = ((items.find((i: any) => i && i.label === p) as any)?.sub ?? []) as Item[]
  return (
    <div className="ph-menu">
      {path.length > 0 && (
        <button className="bk" onClick={() => setPath(path.slice(0, -1))}>
          <ChevronLeft size={18} />
          {path[path.length - 1]}
        </button>
      )}
      {items.map((i, k) =>
        !i ? null : i === '-' ? (
          <hr key={k} />
        ) : (
          <button
            key={k}
            disabled={i.off}
            onClick={() => {
              if (i.sub) return setPath([...path, i.label])
              noteMenu([...path, i.label])
              sheet(null)
              i.run?.()
            }}
          >
            <span>{i.label}</span>
            {i.check && <CheckI size={16} />}
            {i.sub && <ChevronRight size={16} />}
          </button>
        ),
      )}
    </div>
  )
}
function FilterSheet() {
  const [g, setG] = useState<string>('Light'),
    [q, setQ] = useState(''),
    gs = [...new Set(['Light', ...FG, ...GALLERY])].filter(x => FILTERS.some(f => f.group === x)),
    l = FILTERS.filter(f => (q ? (f.name + ' ' + f.group + ' ' + (f.also ?? '')).toLowerCase().includes(q.toLowerCase()) : f.group === g))
  return (
    <>
      <div className="hsc tabs">
        {gs.map(x => (
          <button
            key={x}
            aria-pressed={!q && g === x}
            onClick={() => {
              setQ('')
              setG(x)
            }}
          >
            {x}
          </button>
        ))}
      </div>
      <label className="phsr">
        <Search size={16} />
        <input placeholder="Search filters" aria-label="Search filters" value={q} onChange={e => setQ(e.target.value)} />
      </label>
      {!q && g === 'Distort' && (
        <div className="ph-autos">
          <button
            onClick={() => {
              sheet(null)
              L.start()
            }}
          >
            <Waves size={18} />
            Push & Reshape
          </button>
        </div>
      )}
      <FilterGrid
        list={l}
        on={f => {
          sheet(null)
          openFilter(f.id)
        }}
      />
    </>
  )
}
function AdjustSheet() {
  const d = useSteady(),
    l = d && active(d),
    [direct, setDirect] = useState(false),
    run = (k: any) => {
      sheet(null)
      if (direct) openAdjust(k)
      else {
        O.newAdjust(k)
      }
    }
  return (
    <>
      <div className="ph-autos">
        <button
          onClick={() => {
            sheet(null)
            openFilter('light')
          }}
        >
          <SunMedium size={18} />
          Light & Color
        </button>
        <button onClick={() => void O.auto('tone')}>
          <Wand2 size={18} />
          Auto tone
        </button>
        <button onClick={() => void O.auto('contrast')}>Auto contrast</button>
        <button onClick={() => void O.auto('color')}>Auto color</button>
      </div>
      <div className="ph-agrid">
        {ADJUST.map(a => {
          const I = AICON[a.k]
          return (
            <button key={a.k} onClick={() => run(a.k)}>
              <I size={20} />
              <span>{a.name.replace('Brightness/Contrast', 'Brightness')}</span>
            </button>
          )
        })}
      </div>
      <label className="pck pad2">
        <input type="checkbox" checked={direct} onChange={e => setDirect(e.target.checked)} />
        <span>Change the layer itself instead of adding an adjustment layer</span>
      </label>
      {l?.kind === 'adjust' && (
        <button className="b2" onClick={() => sheet('properties')}>
          Settings of {l.name}
        </button>
      )}
    </>
  )
}
function Sheet() {
  const k = usePh(s => s.sheet),
    tall = usePh(s => s.tall)
  if (!k) return null
  const P = k === 'menu' ? MenuSheet : k === 'filters' ? FilterSheet : k === 'adjust' ? AdjustSheet : (PANELS[k] ?? MenuSheet),
    name = k === 'menu' ? 'Menu' : k === 'filters' ? 'Filters' : k === 'adjust' ? 'Adjust' : (panelNames.find(p => p[0] === k)?.[1] ?? '')
  return (
    <section className={cx('ph-sheet', tall && 'tall', 'k-' + k)} aria-label={name}>
      <header
        onPointerDown={e => {
          if ((e.target as Element).closest('button')) return
          drag(e, (_x, dy) => {
            if (dy < -30) usePh.setState({ tall: true })
            if (dy > 40) usePh.getState().tall ? usePh.setState({ tall: false }) : sheet(null)
          })
        }}
      >
        <i />
        <b>{name}</b>
        {k === 'layers' && (
          <button
            className="ib"
            aria-label="Layer menu"
            onClick={e => {
              const r = e.currentTarget.getBoundingClientRect()
              void import('../ui/menus').then(m => popup(m.layerMenu(), Math.max(8, r.right - 250), 60, 240))
            }}
          >
            <Ellipsis size={20} />
          </button>
        )}
        <button className="ib" aria-label="Close" onClick={() => sheet(null)}>
          <ChevronDown size={21} />
        </button>
      </header>
      <div className="pbx">
        <P />
      </div>
    </section>
  )
}
/** While transforming: what the handles do, and done or cancel. */
function XfTools() {
  usePhoto(s => s.tick)
  const v = B.xf.v
  if (!v) return null
  const n = B.numbers(v),
    K = [
      ['free', 'Free'],
      ['distort', 'Distort'],
      ['perspective', 'Perspective'],
      ['skew', 'Skew'],
      ['warp', 'Warp'],
    ] as const
  return (
    <div className="ph-mode">
      {v.net ? (
        <>
          <Row
            name="Bend"
            v={v.bend}
            on={x => v.style !== 'custom' && B.warpStyle(v.style, x, v.hd, v.vd)}
            min={-100}
            max={100}
            unit="%"
            dim={v.style === 'custom'}
          />
          <Sel
            name="Shape"
            v={v.style}
            on={s => (s === 'custom' ? B.change({ style: s }) : B.warpStyle(s, v.bend || 50, 0, 0))}
            opts={[
              ['custom', 'Custom: drag the points'],
              ...WARPS.filter(w => w !== 'none').map(w => [w, WARP_NAMES[w]] as [string, string]),
            ]}
          />
        </>
      ) : (
        <Row name="Angle" v={Math.round(n.a * 10) / 10} on={a => B.setNumbers({ a })} min={-180} max={180} step={0.1} unit="°" />
      )}
      <div className="hsc">
        {K.map(([k, t]) => (
          <button
            key={k}
            className={cx('ppill', (v.net ? 'warp' : v.kind) === k && 'on')}
            onClick={() => {
              if (k === 'warp') B.toWarp(true)
              else {
                if (v.net) B.toWarp(false)
                B.change({ kind: k })
              }
            }}
          >
            {t}
          </button>
        ))}
        <button className={cx('ppill', v.aspect && 'on')} onClick={() => B.change({ aspect: !v.aspect })}>
          Keep shape
        </button>
        <button className="ppill" onClick={() => B.quick('cw')}>
          Turn 90°
        </button>
        <button className="ppill" onClick={() => B.quick('h')}>
          Mirror
        </button>
        <button className="ppill" onClick={() => B.quick('v')}>
          Flip
        </button>
      </div>
      <Done title="Transform" no={B.cancel} ok={B.commit} />
    </div>
  )
}
const Done = ({ title, no, ok }: { title: string; no: () => void; ok: () => void }) => (
  <div className="ph-done">
    <button className="ib" aria-label="Cancel" onClick={no}>
      <X size={24} />
    </button>
    <b>{title}</b>
    <button className="ib ok" aria-label="Done" onClick={ok}>
      <CheckI size={25} />
    </button>
  </div>
)
function Bottom() {
  const cat = usePh(s => s.cat),
    tool = usePhoto(s => s.tool),
    mode = usePhoto(s => s.mode),
    sh = usePh(s => s.sheet),
    dl = usePhoto(s => !!s.dlg || !!(s as any).pickc || !!(s as any).pickg)
  useSteady()
  usePhoto(s => s.tick & 0)
  const c = CATS.find(c => c.n === cat)!,
    bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    bar.current?.querySelector('.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [cat])
  if (mode === 'transform') return <XfTools />
  if (mode === 'liquify' || mode === 'refine' || dl) return null
  if (sh) return <Sheet />
  const pickCat = (n: string) => {
    const q = CATS.find(c => c.n === n)!
    usePh.setState({ cat: n, num: '' })
    if (q.sheet) return sheet(q.sheet)
    if (q.first && !q.a.some(a => a.t === ps().tool)) setTool(q.first)
  }
  return (
    <div className="ph-bot">
      {!c.sheet && (
        <>
          <Opts />
          <div className="hsc tools2">
            {c.a.map(a => (
              <button
                key={a.n}
                data-tool={a.t}
                className={cx('ptl', a.t && tool === a.t && 'on')}
                disabled={a.off?.()}
                onClick={() => {
                  usePh.setState({ num: '' })
                  a.run!()
                }}
              >
                <a.I size={20} />
                <span>{a.n}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {mode === 'crop' ? (
        <Done
          title="Crop"
          no={() => {
            cropEnd(false)
            setTool('move')
            usePh.setState({ cat: 'Move' })
          }}
          ok={() => {
            cropEnd(true)
            setTool('move')
            usePh.setState({ cat: 'Move' })
          }}
        />
      ) : mode === 'type' ? (
        <Done title="Text" no={() => typing.done()} ok={() => typing.done()} />
      ) : (
        <nav className="hsc cats" ref={bar} aria-label="Tool groups">
          {CATS.map(k => (
            <button key={k.n} className={cx(cat === k.n && 'on')} aria-pressed={cat === k.n} onClick={() => pickCat(k.n)}>
              <k.I size={21} />
              <span>{k.n}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}
/** Shortcuts for a selection, right above the tools. */
function SelBar() {
  const s = usePhoto(s => !!open(s)?.doc.sel),
    m = usePhoto(s => s.mode),
    q = usePhoto(s => !!open(s)?.doc.quick),
    dl = usePhoto(s => !!s.dlg),
    sh = usePh(s => s.sheet)
  if (m || dl || sh) return null
  if (q)
    return (
      <div className="ph-selb ph-ui">
        <span>Paint to select, erase to take away</span>
        <button onClick={O.quickMask}>
          <b>Done</b>
        </button>
      </div>
    )
  if (!s) return null
  return (
    <div className="ph-selb ph-ui">
      <button onClick={() => O.dup('copy')}>Copy out</button>
      <button onClick={() => O.dup('cut')}>Cut out</button>
      <button onClick={() => O.maskOp('add')}>Mask</button>
      <button onClick={() => O.clear()}>Delete</button>
      <button onClick={() => pset({ dlg: { k: 'fill' } })}>Fill</button>
      <button onClick={() => void O.contentAware()}>Remove</button>
      <button aria-label="Deselect" onClick={O.deselect}>
        <X size={16} />
      </button>
    </div>
  )
}
export function PhotoPhone() {
  useKeys()
  const has = usePhoto(s => !!s.cur),
    busy = usePhoto(s => s.busy),
    mode = usePhoto(s => s.mode),
    pg = usePhoto(s => (s as any).pickg),
    name = usePhoto(s => open(s)?.doc.name ?? 'Photo'),
    inner = usePhoto(s => !!open(s)?.of),
    u = usePhoto(s => {
      const o = open(s)
      return o ? (o.at > 0 ? 1 : 0) + (o.at < o.hist.length - 1 ? 2 : 0) : 0
    }),
    tool = usePhoto(s => s.tool)
  useEffect(() => {
    phoneUi.panel = k => usePh.setState({ sheet: k, tall: false })
    O.adjustAdded.f = () => usePh.setState({ sheet: 'properties', tall: false })
    if (ps().tool === 'move') {
      const c = usePh.getState().cat
      if (c === 'Paint') usePh.setState({ cat: 'Move' })
    }
    return () => {
      phoneUi.panel = null
    }
  }, [])
  useEffect(() => {
    const c = CATS.find(c => c.a.some(a => a.t === tool))
    if (c && !CATS.find(c => c.n === usePh.getState().cat)?.a.some(a => a.t === tool)) usePh.setState({ cat: c.n })
  }, [tool])
  const back = async () => {
    const s = ps()
    if ((s as any).pickc || (s as any).pickg) return pset({ pickc: null, pickg: null } as any)
    if (s.dlg) return pset({ dlg: null })
    if (s.mode === 'transform') return B.cancel()
    if (s.mode === 'liquify') return L.cancel()
    if (s.mode === 'refine') return R.cancel()
    if (s.mode === 'type') return typing.done()
    if (usePh.getState().sheet) return sheet(null)
    if (open()?.of) {
      const { closeDoc } = await import('../ui/menus')
      return closeDoc()
    }
    void goHome()
  }
  useEffect(() => {
    backTo.f = () => void back()
    return () => {
      backTo.f = null
    }
  }, [])
  const more = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    popup(
      [
        { label: 'Rename…', run: () => pset({ dlg: { k: 'renamedoc' } }) },
        { label: 'History', run: () => sheet('history') },
        { label: 'Fit on screen', run: () => fit() },
        '-',
        { label: 'Save as PNG', run: () => void exportAs('png') },
        { label: 'Save as JPG', run: () => void exportAs('jpeg') },
        { label: 'Save with layers…', run: () => void saveFile() },
        { label: 'Use in a video', run: () => void toVideo() },
        '-',
        {
          label: 'Turn the view with two fingers',
          check: opt('view', 'turn', false),
          run: () => setOpt('view', 'turn', !opt('view', 'turn', false)),
        },
        { label: 'Step-by-step guides…', run: () => pset({ dlg: { k: 'guidesteps' } }) },
      ],
      r.right - 230,
      r.bottom + 4,
      230,
    )
  }
  return (
    <div className="pho phone">
      <header className="ph-ptop">
        <button className="ib" aria-label="Back" onClick={() => void back()}>
          <ChevronLeft size={24} />
        </button>
        <button className="nm" onClick={more} disabled={!has}>
          {inner ? 'Inside: ' : ''}
          {name}
          <ChevronDown size={14} />
        </button>
        <span className="sp" />
        <button className="ib" aria-label="Undo" disabled={!(u & 1) || !!mode} onClick={undo}>
          <Undo2 size={21} />
        </button>
        <button className="ib" aria-label="Redo" disabled={!(u & 2) || !!mode} onClick={redo}>
          <Redo2 size={21} />
        </button>
        <button className="exp" disabled={!has} onClick={() => (inner ? O.saveSmart() : pset({ dlg: { k: 'export' } }))}>
          {inner ? 'Update' : 'Export'}
        </button>
      </header>
      <div className="ph-mid">
        <Stage />
        {!has && <Welcome />}
        {has && !mode && (
          <>
            <SideBars />
            <Chips />
          </>
        )}
        {has && <SelBar />}
      </div>
      {has && <Bottom />}
      {mode === 'liquify' && <Reshape />}
      {mode === 'refine' && <Refine />}
      <Dialogs />
      {pg && <GradDialog {...pg} />}
      {busy && (
        <div className="busy" role="status">
          <i />
          {busy}
        </div>
      )}
    </div>
  )
}
/** The phone's own back button does what the arrow does. */
export const backTo: { f: (() => void) | null } = { f: null }
