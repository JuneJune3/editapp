import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check as CheckI, Eye, EyeOff, Lock, LockOpen, Plus, Trash2, X } from 'lucide-react'
import type { Blend, Doc, FilterUse, RGB, SubPath } from '../types'
import { act, brushOf, doc, edit, fail, open, ps, pset, say, setOpt, usePhoto, type Dlg } from '../store'
import { adjDef, mkAdjust } from '../adjust'
import { filter, FILTERS } from '../filters'
import { defaults } from '../filters/kit'
import { adjustJob, chain, clearPreview, filterJob, preview, run } from '../proc'
import * as O from '../ops'
import { cmd } from '../actions'
import { find, mkLayer, nextName, patch, put, walk } from '../doc'
import { exportAs, newDoc, render, roomFor, type Kind } from '../io/files'
import { saveOwn } from '../io/keep'
import { AdjustPanel } from './adjusts'
import { StyleDialog } from './styles'
import { LightPanel } from './light'
import { ColorDialog } from './color'
import { BlendSel, Check, cx, drag, NumBox, Params, Row, Seg, Sel, Sw, usePhone } from './kit'
import { GALLERY, menus, togglePanel } from './menus'
import { TOOLS } from './defs'
import { setTool } from '../tools'
import { gpu, seen, flat } from '../engine'
import { mkSel, combine } from '../select'
import { run as algo } from '../algo/client'
import { WARPS, WARP_NAMES } from '../transform'
import { ownTips, strokePath } from '../paintops'
import { flat as flatPath } from '../path'
import { mkBrush } from '../presets/brushes'
import { uid } from '../../core/anim'
import { Surface } from '../surface'
import type { Item } from '../../ui/bits'
import { shapeFor, placeShape } from '../tools'
import { mixChannels } from '../calc'
import { GUIDES } from './guides'
import { FilterGrid } from './pics'

const shut = () => pset({ dlg: null })
/** A window that can be dragged around so the picture stays in view. On phones it's a sheet at the bottom. */
export function Win({
  title,
  children,
  close = shut,
  ok,
  okText = 'OK',
  foot,
  w = 340,
  low,
}: {
  title: string
  children: ReactNode
  close?: () => void
  ok?: () => void
  okText?: string
  foot?: ReactNode
  w?: number
  low?: boolean
}) {
  const phone = usePhone(),
    [p, setP] = useState<[number, number] | null>(null),
    el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('.pick,textarea')) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      } else if (e.key === 'Enter' && ok && !(e.target as Element).closest?.('.phn,footer button,header button')) {
        e.stopPropagation()
        e.preventDefault()
        ok()
      } else if (
        !(e.target as Element).matches?.('input,textarea') &&
        !((e.ctrlKey || e.metaKey) && /^[-=+01]$/.test(e.key)) &&
        e.key !== ' ' &&
        e.key !== 'Tab'
      )
        e.stopPropagation()
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  })
  useEffect(() => {
    const a = document.activeElement
    if (a instanceof HTMLElement && a !== document.body && !el.current?.contains(a)) a.blur()
  }, [])
  return (
    <div
      ref={el}
      className={cx('pd', phone && 'sheet', low && 'low')}
      role="dialog"
      aria-label={title}
      style={phone ? undefined : { width: w, ...(p ? { left: p[0], top: p[1], right: 'auto' } : {}) }}
    >
      <header
        onPointerDown={e => {
          if (phone || (e.target as Element).closest('button')) return
          const b = el.current!.getBoundingClientRect()
          drag(e, (dx, dy) =>
            setP([Math.max(0, Math.min(innerWidth - 80, b.left + dx)), Math.max(0, Math.min(innerHeight - 40, b.top + dy))]),
          )
        }}
      >
        {phone && (
          <button className="ib" aria-label="Cancel" onClick={close}>
            <X size={20} />
          </button>
        )}
        <b>{title}</b>
        {phone ? (
          ok ? (
            <button className="ib ok" aria-label={okText} onClick={ok}>
              <CheckI size={21} />
            </button>
          ) : (
            <span className="ib" />
          )
        ) : (
          <button className="ib" aria-label="Close" onClick={close}>
            <X size={15} />
          </button>
        )}
      </header>
      <div className="pdb">{children}</div>
      {!phone && (ok || foot) && (
        <footer>
          {foot}
          <span className="sp" />
          {ok && (
            <>
              <button className="b2" onClick={close}>
                Cancel
              </button>
              <button className="b2 pri" onClick={ok}>
                {okText}
              </button>
            </>
          )}
        </footer>
      )}
      {phone && foot && <footer>{foot}</footer>}
    </div>
  )
}
/** Try something on the layer while its settings change. */
function useTry(make: () => ReturnType<typeof run> | null, deps: unknown[], on = true) {
  const t = useRef(0)
  useEffect(() => {
    cancelAnimationFrame(t.current)
    t.current = requestAnimationFrame(() => {
      const l = act()
      if (!l) return
      if (!on) return clearPreview()
      try {
        const o = make()
        if (o) preview(doc(), l, o)
        else clearPreview()
      } catch (e) {
        fail(e)
      }
    })
  }, [...deps, on])
  useEffect(
    () => () => {
      cancelAnimationFrame(t.current)
      clearPreview()
    },
    [],
  )
}
const Foot = ({ on, set, reset }: { on: boolean; set: (v: boolean) => void; reset?: () => void }) => (
  <>
    <Check name="Preview" v={on} on={set} />
    {reset && (
      <button className="b2 lite" onClick={reset}>
        Reset
      </button>
    )}
  </>
)
const where = () => (doc().on === 'mask' && act()?.mask ? ('mask' as const) : ('pix' as const))
/** Smart objects are tried on what they show now, before other filters on top. */
function FilterDlg({ d }: { d: Dlg }) {
  const f = filter(d.id)!,
    start = useMemo(() => ({ ...defaults(f.params), ...(d.p ?? ps().opt['last.' + f.id]) }), [f.id]),
    [v, setV] = useState<Record<string, any>>(start),
    [on, setOn] = useState(true),
    edits = d.use as string | undefined
  useTry(
    () => {
      const l = act()!
      if (edits) return null
      if (f.id === 'displace' && v.map) gpu().surf(v.map, find(doc().layers, v.map)?.pix ?? new Surface(4), [0, 0, doc().w, doc().h])
      return run(doc(), l, filterJob(f, v), where())
    },
    [v],
    on,
  )
  // editing a smart filter shows the real thing
  useEffect(() => {
    if (edits) {
      const l = act()!
      O.setSmart(l.id, s => ({ ...s, filters: s.filters.map(u => (u.id === edits ? { ...u, p: v } : u)) }), 'Edit ' + f.name, 'sf' + edits)
    }
  }, [v])
  const ok = () => {
      pset({ dlg: null })
      setOpt('last', f.id, v)
      if (!edits) cmd('filter', f.id, v)
    },
    set = (k: string, x: any) => setV(o => ({ ...o, [k]: x }))
  const maps =
    f.id === 'displace'
      ? [...walk(doc().layers)].filter(w => w.l.pix && w.l.id !== act()?.id).map(w => [w.l.id, w.l.name] as [string, string])
      : null
  return (
    <Win title={f.name} ok={ok} w={f.id === 'light' ? 330 : 340} foot={<Foot on={on} set={setOn} reset={() => setV(defaults(f.params))} />}>
      {maps && <Sel name="Map from" v={v.map ?? ''} on={x => set('map', x)} opts={[['', 'This layer’s own light and dark'], ...maps]} />}
      {f.id === 'light' ? <LightPanel v={v} on={set} many={x => setV(o => ({ ...o, ...x }))} /> : <Params ps={f.params} v={v} on={set} />}
    </Win>
  )
}
function AdjustDlg({ d }: { d: Dlg }) {
  const def = adjDef(d.a),
    [v, setV] = useState<Record<string, any>>(() => def.d()),
    [on, setOn] = useState(true)
  useTry(() => run(doc(), act()!, adjustJob(mkAdjust(d.a, v)), where()), [v], on)
  return (
    <Win
      title={def.name}
      ok={() => {
        pset({ dlg: null })
        cmd('adjust', d.a, v)
      }}
      foot={<Foot on={on} set={setOn} reset={() => setV(def.d())} />}
    >
      <AdjustPanel k={d.a} v={v} on={x => setV(o => ({ ...o, ...x }))} />
    </Win>
  )
}
/** Several effects stacked and tried together. */
function Gallery() {
  const [ls, setLs] = useState<FilterUse[]>(() => [
      { id: uid('u'), f: 'posteredges', p: defaults(filter('posteredges')!.params), on: true, op: 100, blend: 'normal' },
    ]),
    [cur, setCur] = useState(0),
    [on, setOn] = useState(true),
    u = ls[cur],
    f = filter(u.f)!,
    all = FILTERS.filter(f => f.gallery),
    put_ = (v: Partial<FilterUse>) => setLs(l => l.map((x, i) => (i === cur ? { ...x, ...v } : x)))
  useTry(
    () =>
      run(
        doc(),
        act()!,
        {
          grow: 0,
          run: (c, s) => {
            const n = chain(c, s, [...ls].reverse())
            return n
          },
        },
        where(),
      ),
    [ls],
    on,
  )
  const phone = usePhone()
  return (
    <Win
      title="Filter Gallery"
      w={phone ? 380 : 640}
      foot={<Foot on={on} set={setOn} />}
      ok={() => {
        pset({ dlg: null })
        const l = act()!
        if (l.kind === 'smart')
          return O.setSmart(l.id, s => ({ ...s, fon: true, filters: [...s.filters, ...[...ls].reverse()] }), 'Filter Gallery')
        const r = run(doc(), l, { run: (c, s) => chain(c, s, [...ls].reverse()) }, where())
        if (r) edit('Filter Gallery', d => patch(d, l.id, l => keepL(l, r)))
      }}
    >
      <div className="pgal">
        <div className="pgls">
          {GALLERY.map(g => (
            <details key={g} open={f.group === g}>
              <summary>{g}</summary>
              <FilterGrid list={all.filter(x => x.group === g)} cur={u.f} on={x => put_({ f: x.id, p: defaults(x.params) })} />
            </details>
          ))}
        </div>
        <div className="pgst">
          <h4 className="ph4">{f.name}</h4>
          <Params ps={f.params} v={u.p} on={(k, x) => put_({ p: { ...u.p, [k]: x } })} />
          <h4 className="ph4">
            Effect layers
            <button
              className="ib"
              aria-label="Add an effect layer"
              onClick={() => {
                setLs(l => [{ ...u, id: uid('u'), p: { ...u.p } }, ...l])
                setCur(0)
              }}
            >
              <Plus size={14} />
            </button>
          </h4>
          <div className="plist">
            {ls.map((x, i) => (
              <div key={x.id} className={cx('pli', i === cur && 'on')} onClick={() => setCur(i)}>
                <button
                  className="ib"
                  aria-label="Show or hide"
                  onClick={e => {
                    e.stopPropagation()
                    setLs(l => l.map((q, k) => (k === i ? { ...q, on: !q.on } : q)))
                  }}
                >
                  {x.on ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
                <span>{filter(x.f)!.name}</span>
                <button
                  className="ib"
                  aria-label="Remove"
                  disabled={ls.length < 2}
                  onClick={e => {
                    e.stopPropagation()
                    setLs(l => l.filter((_, k) => k !== i))
                    setCur(0)
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Win>
  )
}
import { keep as keepL } from '../proc'
const PRESETS: [string, [string, number, number, number?][]][] = [
  [
    'Photo',
    [
      ['Landscape 6 × 4 in', 1800, 1200, 300],
      ['Portrait 4 × 6 in', 1200, 1800, 300],
      ['Square', 2048, 2048, 300],
      ['Large 12 MP', 4000, 3000, 300],
    ],
  ],
  [
    'Print',
    [
      ['Letter', 2550, 3300, 300],
      ['A4', 2480, 3508, 300],
      ['A3', 3508, 4961, 300],
      ['Poster 18 × 24 in', 3600, 4800, 200],
      ['Business card', 1050, 600, 300],
    ],
  ],
  [
    'Social',
    [
      ['Square post', 1080, 1080],
      ['Portrait post', 1080, 1350],
      ['Story or short video', 1080, 1920],
      ['Video thumbnail', 1280, 720],
      ['Channel banner', 2560, 1440],
      ['Profile picture', 800, 800],
    ],
  ],
  [
    'Screen',
    [
      ['Full HD', 1920, 1080],
      ['4K', 3840, 2160],
      ['Phone wallpaper', 1290, 2796],
      ['Tablet', 2048, 2732],
      ['Icon', 512, 512],
    ],
  ],
]
function NewDlg() {
  const [tab, setTab] = useState('Social'),
    [n, setN] = useState('Untitled'),
    [w, setW] = useState(1080),
    [h, setH] = useState(1080),
    [dpi, setDpi] = useState(72),
    [bg, setBg] = useState('white'),
    k = roomFor(w, h)
  return (
    <Win
      title="New Document"
      w={460}
      okText="Create"
      ok={() => {
        pset({ dlg: null })
        newDoc(n || 'Untitled', w, h, bg === 'clear' ? null : bg === 'black' ? [0, 0, 0] : bg === 'bg' ? ps().bg : [1, 1, 1], dpi)
      }}
      close={() => {
        shut()
        if (!open()) void import('./menus').then(m => m.goHome())
      }}
    >
      <Seg v={tab} on={setTab} opts={PRESETS.map(p => [p[0], p[0]])} title="Sizes" />
      <div className="pnew">
        {PRESETS.find(p => p[0] === tab)![1].map(([t, a, b, r]) => (
          <button
            key={t}
            aria-pressed={w === a && h === b}
            onClick={() => {
              setW(a)
              setH(b)
              setDpi(r ?? 72)
            }}
          >
            <i style={{ aspectRatio: `${a}/${b}`, [a > b ? 'width' : 'height']: 34 }} />
            <b>{t}</b>
            <span>
              {a} × {b}
            </span>
          </button>
        ))}
      </div>
      <label className="prow">
        <span className="plb">Name</span>
        <input className="ptx" value={n} onChange={e => setN(e.target.value)} onFocus={e => e.target.select()} />
      </label>
      <div className="prow two">
        <span>Width</span>
        <NumBox v={w} on={setW} min={1} max={30000} unit="px" label="Width" />
        <span>Height</span>
        <NumBox v={h} on={setH} min={1} max={30000} unit="px" label="Height" />
      </div>
      <div className="prow two">
        <span>Resolution</span>
        <NumBox v={dpi} on={setDpi} min={1} max={2400} unit="ppi" label="Resolution" />
        <button
          className="b2"
          onClick={() => {
            setW(h)
            setH(w)
          }}
        >
          Swap sides
        </button>
      </div>
      <Sel
        name="Background"
        v={bg}
        on={setBg}
        opts={[
          ['white', 'White'],
          ['black', 'Black'],
          ['bg', 'Background color'],
          ['clear', 'Transparent'],
        ]}
      />
      {k < 1 && (
        <p className="note">
          That’s bigger than this device can edit smoothly. It will be {Math.round(w * k)} × {Math.round(h * k)}.
        </p>
      )}
    </Win>
  )
}
const size = (b: number) => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB')
function ExportDlg() {
  const d = doc(),
    [k, setK] = useState<Kind>('png'),
    [q, setQ] = useState(90),
    [s, setS] = useState(100),
    [pic, setPic] = useState<{ u: string; n: number } | null>(null)
  useEffect(() => {
    let live = true
    const t = setTimeout(
      () =>
        void render(k, { q: q / 100, scale: s / 100 })
          .then(b => {
            if (live)
              setPic(p => {
                if (p) URL.revokeObjectURL(p.u)
                return { u: URL.createObjectURL(b), n: b.size }
              })
          })
          .catch(fail),
      250,
    )
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [k, q, s])
  return (
    <Win
      title="Export As"
      w={420}
      okText="Export"
      ok={() => {
        pset({ dlg: null })
        void exportAs(k, { q: q / 100, scale: s / 100 })
      }}
    >
      <div className="pprev">{pic && <img src={pic.u} alt="Preview" />}</div>
      <Seg
        v={k}
        on={setK}
        opts={[
          ['png', 'PNG'],
          ['jpeg', 'JPG'],
          ['webp', 'WebP'],
        ]}
        title="Format"
      />
      {k !== 'png' && <Row name="Quality" v={q} on={setQ} min={1} max={100} unit="%" />}
      <Row name="Scale" v={s} on={setS} min={5} max={200} unit="%" />
      <p className="note">
        {Math.round((d.w * s) / 100)} × {Math.round((d.h * s) / 100)} px{pic ? ` · ${size(pic.n)}` : ''}
        {k === 'png'
          ? '. Keeps see-through areas.'
          : k === 'jpeg'
            ? '. Smallest for photos; see-through areas turn white.'
            : '. Small, and keeps see-through areas.'}
      </p>
    </Win>
  )
}
const Linked = ({
  w,
  h,
  setW,
  setH,
  ar,
  min = 1,
}: {
  w: number
  h: number
  setW: (v: number) => void
  setH: (v: number) => void
  ar: number
  min?: number
}) => {
  const [link, setL] = useState(true)
  return (
    <div className="plink">
      <div>
        <div className="prow">
          <span className="plb">Width</span>
          <NumBox
            v={w}
            on={v => {
              setW(v)
              if (link) setH(Math.max(min, Math.round(v / ar)))
            }}
            min={min}
            max={30000}
            unit="px"
            label="Width"
          />
        </div>
        <div className="prow">
          <span className="plb">Height</span>
          <NumBox
            v={h}
            on={v => {
              setH(v)
              if (link) setW(Math.max(min, Math.round(v * ar)))
            }}
            min={min}
            max={30000}
            unit="px"
            label="Height"
          />
        </div>
      </div>
      <button
        className={cx('ib', link && 'on')}
        title="Keep the shape"
        aria-label="Keep the shape"
        aria-pressed={link}
        onClick={() => setL(!link)}
      >
        {link ? <Lock size={15} /> : <LockOpen size={15} />}
      </button>
    </div>
  )
}
function ImgSize() {
  const d = doc(),
    [w, setW] = useState(d.w),
    [h, setH] = useState(d.h),
    [dpi, setDpi] = useState(d.dpi),
    [how, setHow] = useState<'bicubic' | 'bilinear' | 'nearest'>('bicubic'),
    [st, setSt] = useState(true)
  return (
    <Win
      title="Image Size"
      ok={() => {
        pset({ dlg: null })
        const k = roomFor(w, h)
        cmd('imageSize', Math.round(w * Math.min(1, k)), Math.round(h * Math.min(1, k)), how, st)
        if (dpi !== d.dpi) edit('Resolution', e => ({ ...e, dpi }))
      }}
    >
      <p className="note">
        Now {d.w} × {d.h} px
      </p>
      <Linked w={w} h={h} setW={setW} setH={setH} ar={d.w / d.h} />
      <div className="prow">
        <span className="plb">Resolution</span>
        <NumBox v={dpi} on={setDpi} min={1} max={2400} unit="ppi" label="Resolution" />
      </div>
      <Sel
        name="Resample"
        v={how}
        on={setHow}
        opts={[
          ['bicubic', 'Smooth (best for photos)'],
          ['bilinear', 'Simple'],
          ['nearest', 'Hard edges (pixel art)'],
        ]}
      />
      <Check name="Scale layer styles" v={st} on={setSt} />
      <div className="pchips">
        {[25, 50, 200].map(p => (
          <button
            key={p}
            onClick={() => {
              setW(Math.round((d.w * p) / 100))
              setH(Math.round((d.h * p) / 100))
            }}
          >
            {p}%
          </button>
        ))}
      </div>
    </Win>
  )
}
function CanvasDlg() {
  const d = doc(),
    [w, setW] = useState(d.w),
    [h, setH] = useState(d.h),
    [a, setA] = useState<[number, number]>([0.5, 0.5]),
    [rel, setRel] = useState(false),
    [c, setC] = useState('white')
  return (
    <Win
      title="Canvas Size"
      ok={() => {
        pset({ dlg: null })
        cmd(
          'canvas',
          Math.max(1, rel ? d.w + w : w),
          Math.max(1, rel ? d.h + h : h),
          a[0],
          a[1],
          c === 'clear' ? null : c === 'white' ? [1, 1, 1] : c === 'black' ? [0, 0, 0] : c === 'bg' ? ps().bg : ps().fg,
        )
      }}
    >
      <p className="note">
        Now {d.w} × {d.h} px
      </p>
      <div className="prow two">
        <span>Width</span>
        <NumBox v={w} on={setW} min={rel ? -30000 : 1} unit="px" label="Width" />
        <span>Height</span>
        <NumBox v={h} on={setH} min={rel ? -30000 : 1} unit="px" label="Height" />
      </div>
      <Check
        name="Relative"
        v={rel}
        on={v => {
          setRel(v)
          setW(v ? 0 : d.w)
          setH(v ? 0 : d.h)
        }}
      />
      <div className="prow top">
        <span className="plb">Anchor</span>
        <div className="panch">
          {[0, 0.5, 1].flatMap(y =>
            [0, 0.5, 1].map(x => (
              <button
                key={x + ',' + y}
                aria-label={`Anchor ${x} ${y}`}
                aria-pressed={a[0] === x && a[1] === y}
                onClick={() => setA([x, y])}
              />
            )),
          )}
        </div>
      </div>
      <Sel
        name="Extension color"
        v={c}
        on={setC}
        opts={[
          ['white', 'White'],
          ['black', 'Black'],
          ['bg', 'Background'],
          ['fg', 'Foreground'],
          ['clear', 'Transparent'],
        ]}
      />
    </Win>
  )
}
function FillDlg() {
  const [w, setW] = useState('fg'),
    [op, setOp] = useState(100),
    [b, setB] = useState<Blend>('normal'),
    [keep, setK] = useState(false),
    [c, setC] = useState<RGB>([1, 0.42, 0.27]),
    s = ps()
  const go = () => {
    pset({ dlg: null })
    if (w === 'aware') return cmd('aware')
    const col: Record<string, RGB> = { fg: s.fg, bg: s.bg, black: [0, 0, 0], white: [1, 1, 1], gray: [0.5, 0.5, 0.5], color: c }
    cmd('fill', w === 'pattern' ? { k: 'pattern', pat: { id: s.pattern || 'dots', scale: 100 } } : { k: 'color', c: col[w] }, 'Fill', {
      op,
      blend: b,
      keepAlpha: keep,
    })
  }
  return (
    <Win title="Fill" ok={go}>
      <Sel
        name="Contents"
        v={w}
        on={setW}
        opts={[
          ['fg', 'Foreground Color'],
          ['bg', 'Background Color'],
          ['color', 'Color…'],
          ['aware', 'Content-Aware'],
          ['pattern', 'Pattern'],
          ['black', 'Black'],
          ['gray', '50% Gray'],
          ['white', 'White'],
        ]}
      />
      {w === 'color' && (
        <div className="prow">
          <span className="plb">Color</span>
          <Sw c={c} on={setC} />
        </div>
      )}
      {w === 'pattern' && (
        <button className="b2" onClick={() => togglePanel('patterns', true)}>
          Pick a pattern in the Patterns panel
        </button>
      )}
      {w !== 'aware' && (
        <>
          <BlendSel name="Mode" v={b} on={setB} />
          <Row name="Opacity" v={op} on={setOp} min={1} max={100} unit="%" />
          <Check name="Preserve transparency" v={keep} on={setK} />
        </>
      )}
    </Win>
  )
}
function StrokeDlg() {
  const [n, setN] = useState(5),
    [pos, setPos] = useState<'inside' | 'center' | 'outside'>('outside'),
    [c, setC] = useState(ps().fg),
    [op, setOp] = useState(100),
    [b, setB] = useState<Blend>('normal')
  return (
    <Win
      title="Stroke"
      ok={() => {
        pset({ dlg: null })
        cmd('stroke', n, pos, c, op, b)
      }}
    >
      <Row name="Width" v={n} on={setN} min={1} max={250} unit="px" curve />
      <div className="prow">
        <span className="plb">Color</span>
        <Sw c={c} on={setC} />
      </div>
      <Seg
        v={pos}
        on={setPos}
        opts={[
          ['inside', 'Inside'],
          ['center', 'Center'],
          ['outside', 'Outside'],
        ]}
      />
      <BlendSel name="Mode" v={b} on={setB} />
      <Row name="Opacity" v={op} on={setOp} min={1} max={100} unit="%" />
    </Win>
  )
}
/** One text box or number, for the small questions. */
function Ask({
  title,
  v0,
  on,
  label = 'Name',
  kids,
  okText,
}: {
  title: string
  v0: string
  on: (v: string) => void
  label?: string
  kids?: ReactNode
  okText?: string
}) {
  const [v, setV] = useState(v0)
  return (
    <Win
      title={title}
      ok={() => {
        pset({ dlg: null })
        on(v)
      }}
      okText={okText}
    >
      <label className="prow">
        <span className="plb">{label}</span>
        <input
          className="ptx"
          autoFocus
          value={v}
          onChange={e => setV(e.target.value)}
          onFocus={e => e.target.select()}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.stopPropagation()
              pset({ dlg: null })
              on(v)
            }
          }}
        />
      </label>
      {kids}
    </Win>
  )
}
function AskN({
  title,
  v0,
  min,
  max,
  on,
  unit = 'px',
  name,
  note,
  step,
}: {
  title: string
  v0: number
  min: number
  max: number
  on: (v: number) => void
  unit?: string
  name: string
  note?: string
  step?: number
}) {
  const [v, setV] = useState(v0)
  return (
    <Win
      title={title}
      ok={() => {
        pset({ dlg: null })
        on(v)
      }}
    >
      <Row name={name} v={v} on={setV} min={min} max={max} unit={unit} curve={max > 200 && min >= 0} step={step} />
      {note && <p className="note">{note}</p>}
    </Win>
  )
}
function NewLayer() {
  const d = doc(),
    [n, setN] = useState(nextName(d, 'Layer')),
    [b, setB] = useState<Blend>('normal'),
    [op, setOp] = useState(100),
    [cl, setCl] = useState(false),
    [gray, setG] = useState(false),
    can = ['overlay', 'softlight', 'hardlight', 'vividlight', 'linearlight', 'pinlight'].includes(b)
  return (
    <Win
      title="New Layer"
      ok={() => {
        pset({ dlg: null })
        edit('New Layer', d =>
          put(d, [
            mkLayer({
              name: n,
              blend: b,
              op,
              clip: cl || undefined,
              pix:
                gray && can
                  ? Surface.from(
                      new Uint8Array(d.w * d.h * 4).fill(128).map((v, i) => (i % 4 === 3 ? 255 : v)),
                      d.w,
                      d.h,
                    )
                  : undefined,
            }),
          ]),
        )
      }}
    >
      <label className="prow">
        <span className="plb">Name</span>
        <input className="ptx" value={n} onChange={e => setN(e.target.value)} onFocus={e => e.target.select()} />
      </label>
      <Check name="Use previous layer to create clipping mask" v={cl} on={setCl} />
      <BlendSel name="Mode" v={b} on={setB} />
      <Row name="Opacity" v={op} on={setOp} min={0} max={100} unit="%" />
      <Check name={`Fill with ${can ? 'neutral' : 'Overlay-neutral'} color (50% gray)`} v={gray && can} dim={!can} on={setG} />
    </Win>
  )
}
function Range() {
  const d = doc(),
    [cs, setCs] = useState<number[][]>(() => [ps().fg.map(v => Math.round(v * 255))]),
    [no, setNo] = useState<number[][]>([]),
    [fz, setFz] = useState(40),
    [pre, setPre] = useState(''),
    [inv, setInv] = useState(false),
    [how, setHow] = useState<'new' | 'add' | 'sub'>('new'),
    out = useRef<Uint8Array | null>(null),
    cv = useRef<HTMLCanvasElement>(null),
    src = useRef<Uint8ClampedArray | null>(null)
  useEffect(() => {
    let live = true
    src.current ??= seen()
    void algo<Uint8Array>('colorRange', src.current, d.w, d.h, {
      colors: cs,
      minus: no,
      fuzziness: fz,
      preset: pre || undefined,
      invert: inv,
    })
      .then(a => {
        if (!live) return
        if (d.sel) a = a.map((v, i) => Math.min(v, d.sel!.a[i]))
        out.current = a
        const c = cv.current
        if (!c) return
        const k = 260 / Math.max(d.w, d.h),
          w = (c.width = Math.round(d.w * k)),
          h = (c.height = Math.round(d.h * k)),
          x = c.getContext('2d')!,
          im = x.createImageData(w, h)
        for (let y = 0; y < h; y++)
          for (let i = 0; i < w; i++) {
            const v = a[Math.min(d.h - 1, Math.floor(y / k)) * d.w + Math.min(d.w - 1, Math.floor(i / k))],
              o = (y * w + i) * 4
            im.data[o] = im.data[o + 1] = im.data[o + 2] = v
            im.data[o + 3] = 255
          }
        x.putImageData(im, 0, 0)
      })
      .catch(fail)
    return () => {
      live = false
    }
  }, [cs, no, fz, pre, inv])
  const at = useRef<(e: any, mv?: boolean) => void>(() => {})
  at.current = (e, mv) => {
    const x = Math.floor(e.x),
      y = Math.floor(e.y)
    if (x < 0 || y < 0 || x >= d.w || y >= d.h) return
    const i = (y * d.w + x) * 4,
      p = src.current!,
      c = [p[i], p[i + 1], p[i + 2]]
    setPre('')
    const h = e.shift ? 'add' : e.alt ? 'sub' : how
    if (h === 'new') {
      if (mv) setCs([c])
      else {
        setCs([c])
        setNo([])
      }
    } else if (h === 'add') setCs(l => [...l.slice(-60), c])
    else setNo(l => [...l.slice(-60), c])
  }
  useEffect(() => {
    pset(s => ({ dlg: s.dlg && { ...s.dlg, pickAt: (e: any, m?: boolean) => at.current(e, m) } }))
  }, [])
  return (
    <Win
      title="Color Range"
      w={320}
      ok={() => {
        const a = out.current
        pset({ dlg: null })
        if (a) O.setSel('Color Range', mkSel(d.w, d.h, a))
      }}
    >
      <Sel
        name="Select"
        v={pre}
        on={setPre}
        opts={[
          ['', 'Sampled Colors'],
          ['skin', 'Skin Tones'],
          ['reds', 'Reds'],
          ['yellows', 'Yellows'],
          ['greens', 'Greens'],
          ['cyans', 'Cyans'],
          ['blues', 'Blues'],
          ['magentas', 'Magentas'],
          ['highlights', 'Highlights'],
          ['midtones', 'Midtones'],
          ['shadows', 'Shadows'],
        ]}
      />
      {!pre && (
        <>
          <Seg
            v={how}
            on={setHow}
            opts={[
              ['new', 'Pick'],
              ['add', 'Add'],
              ['sub', 'Take away'],
            ]}
          />
          <p className="note">Click the picture to pick a color.</p>
          <Row name="Fuzziness" v={fz} on={setFz} min={0} max={200} />
        </>
      )}
      <div className="pprev dark">
        <canvas ref={cv} />
      </div>
      <Check name="Invert" v={inv} on={setInv} />
    </Win>
  )
}
function TextWarp() {
  const l = act()!,
    w = l.text!.warp ?? { style: 'none', bend: 50, h: 0, v: 0 },
    base = useRef(l.text!.warp),
    set = (v: object) => O.setText(l.id, t => ({ ...t, warp: { ...w, ...v } }), 'Warp Text', 'warp')
  return (
    <Win
      title="Warp Text"
      ok={() => pset({ dlg: null })}
      close={() => {
        pset({ dlg: null })
        O.setText(l.id, t => ({ ...t, warp: base.current }), 'Warp Text', 'warp')
      }}
    >
      <Sel name="Style" v={w.style} on={s => set({ style: s })} opts={WARPS.map(k => [k, WARP_NAMES[k]])} />
      <Row name="Bend" v={w.bend} on={v => set({ bend: v })} min={-100} max={100} unit="%" dim={w.style === 'none'} />
      <Row name="Horizontal Distortion" v={w.h} on={v => set({ h: v })} min={-100} max={100} unit="%" dim={w.style === 'none'} />
      <Row name="Vertical Distortion" v={w.v} on={v => set({ v })} min={-100} max={100} unit="%" dim={w.style === 'none'} />
    </Win>
  )
}
/** Combine channels of two layers into a selection, a channel or a layer. */
function Calc({ apply }: { apply?: boolean }) {
  const d = doc(),
    ls: [string, string][] = [
      ['', 'Merged'],
      ...[...walk(d.layers)].filter(w => w.l.kind !== 'adjust').map(w => [w.l.id, w.l.name] as [string, string]),
    ],
    ch: [string, string][] = [
      ...(apply ? [['rgb', 'RGB'] as [string, string]] : []),
      ['gray', 'Gray'],
      ['r', 'Red'],
      ['g', 'Green'],
      ['b', 'Blue'],
      ['a', 'Transparency'],
    ],
    [a, setA] = useState({ l: '', c: apply ? 'rgb' : 'gray', i: false }),
    [b, setB] = useState({ l: '', c: 'gray', i: false }),
    [m, setM] = useState<Blend>('multiply'),
    [op, setOp] = useState(100),
    [to, setTo] = useState('chan')
  const S = (n: string, v: typeof a, on: (v: typeof a) => void) => (
    <>
      <h4 className="ph4">{n}</h4>
      <Sel name="Layer" v={v.l} on={l => on({ ...v, l })} opts={ls} />
      <Sel name="Channel" v={v.c} on={c => on({ ...v, c })} opts={ch} />
      <Check name="Invert" v={v.i} on={i => on({ ...v, i })} />
    </>
  )
  const go = () => {
    pset({ dlg: null })
    const px = (l: string) =>
        l ? flat({ ...d, layers: [{ ...find(d.layers, l)!, op: 100, vis: true, blend: 'normal', clip: false }] }) : seen(),
      out = mixChannels(px(a.l), a.c, a.i, apply ? null : px(b.l), b.c, b.i, m, op / 100, d.w * d.h)
    if (apply) {
      const l = act()
      if (O.paintable(l))
        edit('Apply Image', d => {
          const t = mkLayer({ name: '', pix: Surface.from(out as Uint8ClampedArray, d.w, d.h), blend: m, op })
          const r = flat({
            ...d,
            layers: [
              { ...t, clip: true },
              { ...l, x: l.x, vis: true, op: 100, fill: 100, blend: 'normal', clip: false, mask: undefined, fx: undefined },
            ],
          })
          return patch(d, l.id, q => ({ ...q, pix: (q.pix ?? new Surface(4)).write(-q.x, -q.y, d.w, d.h, r) }))
        })
      return
    }
    const s = mkSel(d.w, d.h, out as Uint8Array)
    if (!s) return
    if (to === 'sel') O.setSel('Calculations', s)
    else edit('Calculations', d => ({ ...d, chans: [...d.chans, { id: uid('c'), name: `Alpha ${d.chans.length + 1}`, sel: s }] }))
  }
  return (
    <Win title={apply ? 'Apply Image' : 'Calculations'} ok={go}>
      {S(apply ? 'Source' : 'Source 1', a, setA)}
      {!apply && S('Source 2', b, setB)}
      <h4 className="ph4">Blending</h4>
      <BlendSel name="Mode" v={m} on={setM} />
      <Row name="Opacity" v={op} on={setOp} min={0} max={100} unit="%" />
      {!apply && (
        <Sel
          name="Result"
          v={to}
          on={setTo}
          opts={[
            ['chan', 'New Channel'],
            ['sel', 'Selection'],
          ]}
        />
      )}
    </Win>
  )
}
const KEYS: [string, [string, string][]][] = [
  [
    'Working',
    [
      ['Undo / Redo', 'Ctrl+Z / Shift+Ctrl+Z'],
      ['Hand (hold)', 'Space'],
      ['Move (hold)', 'Ctrl'],
      ['Zoom', 'Ctrl++ / Ctrl+-, Alt+scroll'],
      ['Fit / 100%', 'Ctrl+0 / Ctrl+1'],
      ['Hide panels', 'Tab'],
      ['Full screen', 'F'],
    ],
  ],
  [
    'Painting',
    [
      ['Brush size', '[ and ]'],
      ['Hardness', 'Shift+[ and Shift+]'],
      ['Size and hardness', 'Alt+right drag'],
      ['Opacity', '1 to 0'],
      ['Flow', 'Shift+1 to 0'],
      ['Straight line', 'Shift+click'],
      ['Pick a color', 'Alt+click'],
      ['Swap / default colors', 'X / D'],
      ['Set clone source', 'Alt+click'],
    ],
  ],
  [
    'Selections',
    [
      ['All / None', 'Ctrl+A / Ctrl+D'],
      ['Inverse', 'Shift+Ctrl+I'],
      ['Add / Take away', 'Shift / Alt'],
      ['Layer as selection', 'Ctrl+click its picture'],
      ['Quick Mask', 'Q'],
      ['Feather', 'Shift+F6'],
      ['Fill with foreground / background', 'Alt+Del / Ctrl+Del'],
    ],
  ],
  [
    'Layers',
    [
      ['New layer', 'Shift+Ctrl+N'],
      ['Copy to new layer', 'Ctrl+J'],
      ['Group', 'Ctrl+G'],
      ['Clipping mask', 'Alt+Ctrl+G'],
      ['Merge down', 'Ctrl+E'],
      ['Stamp visible', 'Alt+Shift+Ctrl+E'],
      ['Free Transform', 'Ctrl+T'],
      ['Transform again', 'Shift+Ctrl+T'],
      ['Nudge', 'Arrow keys (Shift for 10)'],
    ],
  ],
]
function Keys() {
  return (
    <Win title="Keyboard Shortcuts" w={560}>
      <div className="pkeys">
        {KEYS.map(([g, l]) => (
          <section key={g}>
            <h4>{g}</h4>
            {l.map(([a, b]) => (
              <p key={a}>
                <span>{a}</span>
                <kbd>{b}</kbd>
              </p>
            ))}
          </section>
        ))}
        <section>
          <h4>Tools</h4>
          {Object.values(TOOLS)
            .filter((t, i, a) => t.key && a.findIndex(x => x.key === t.key) === i)
            .map(t => (
              <p key={t.key}>
                <span>{t.name.replace(' Tool', '')}</span>
                <kbd>{t.key}</kbd>
              </p>
            ))}
          <p>
            <span>Next tool in a group</span>
            <kbd>Shift+key</kbd>
          </p>
        </section>
      </div>
    </Win>
  )
}
/** Find any tool or command by typing. */
function Find() {
  const [q, setQ] = useState(''),
    all = useMemo(() => {
      const o: { n: string; at: string; run: () => void; off?: boolean }[] = Object.entries(TOOLS).map(([k, t]) => ({
        n: t.name,
        at: 'Tools',
        run: () => setTool(k as any),
      }))
      const go = (l: Item[], at: string) => {
        for (const i of l)
          if (i && i !== '-') i.sub ? go(i.sub, at + ' › ' + i.label) : i.run && o.push({ n: i.label, at, run: i.run, off: i.off })
      }
      for (const [n, f] of menus()) go(f(), n)
      return o
    }, []),
    s = q.toLowerCase().trim(),
    hits = s
      ? all
          .filter(x => (x.n + ' ' + x.at).toLowerCase().includes(s))
          .sort((a, b) => +b.n.toLowerCase().startsWith(s) - +a.n.toLowerCase().startsWith(s))
          .slice(0, 40)
      : [],
    go = (h?: (typeof hits)[0]) => {
      if (h && !h.off) {
        pset({ dlg: null })
        h.run()
      }
    }
  return (
    <Win title="Search" w={420}>
      <input
        className="ptx lrg"
        autoFocus
        placeholder="Tool or command"
        value={q}
        onChange={e => setQ(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.stopPropagation()
            go(hits.find(h => !h.off))
          }
        }}
      />
      <div className="plist phfind">
        {hits.map((h, i) => (
          <button key={i} disabled={h.off} onClick={() => go(h)}>
            <b>{h.n}</b>
            <span>{h.at}</span>
          </button>
        ))}
        {s && !hits.length && <p className="note">Nothing found for “{q}”.</p>}
      </div>
    </Win>
  )
}
function Steps({ i0 = 0 }: { i0?: number }) {
  const [g, setG] = useState(i0),
    t = GUIDES[g]
  return (
    <Win title="Step-by-step guides" w={440}>
      <div className="pchips">
        {GUIDES.map((x, i) => (
          <button key={x.name} aria-pressed={i === g} onClick={() => setG(i)}>
            {x.name}
          </button>
        ))}
      </div>
      <ol className="psteps">
        {t.steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
    </Win>
  )
}
function FileInfo() {
  const d = doc(),
    n = [...walk(d.layers)].length
  return (
    <Win title="File Info">
      <div className="pinfo">
        <p>
          <span>Name</span>
          <b>{d.name}</b>
        </p>
        <p>
          <span>Size</span>
          <b>
            {d.w} × {d.h} px
          </b>
        </p>
        <p>
          <span>Megapixels</span>
          <b>{((d.w * d.h) / 1e6).toFixed(1)}</b>
        </p>
        <p>
          <span>Resolution</span>
          <b>{d.dpi} ppi</b>
        </p>
        <p>
          <span>Print size</span>
          <b>
            {(d.w / d.dpi).toFixed(1)} × {(d.h / d.dpi).toFixed(1)} in
          </b>
        </p>
        <p>
          <span>Layers</span>
          <b>{n}</b>
        </p>
        <p>
          <span>History steps</span>
          <b>{open()!.hist.length}</b>
        </p>
      </div>
    </Win>
  )
}
const SMALL: Record<string, (d: Dlg) => ReactNode> = {
  renamedoc: () => (
    <Ask title="Rename" v0={doc().name} on={v => v.trim() && edit('Rename', d => ({ ...d, name: v.trim() }), { dirty: [0, 0, 0, 0] })} />
  ),
  rename: () => <Ask title="Rename Layer" v0={act()!.name} on={v => cmd('name', v || 'Layer')} />,
  savesel: () => <Ask title="Save Selection" v0={`Alpha ${doc().chans.length + 1}`} on={v => O.saveSel(v)} />,
  modsel: d => (
    <AskN
      title={d.name + (d.m === 'feather' ? '' : ' Selection')}
      name={d.m === 'feather' ? 'Feather Radius' : d.m === 'smooth' ? 'Sample Radius' : d.m === 'border' ? 'Width' : 'By'}
      v0={d.v}
      min={d.m === 'feather' ? 0.1 : 1}
      step={d.m === 'feather' ? 0.1 : 1}
      max={d.m === 'feather' ? 1000 : 500}
      on={v => cmd('sel', d.m, v)}
    />
  ),
  turn: () => <AskN title="Rotate Canvas" name="Angle" unit="°" v0={0} min={-180} max={180} step={0.1} on={v => v && O.turnImage(v)} />,
  scalefx: () => (
    <AskN
      title="Scale Effects"
      name="Scale"
      unit="%"
      v0={100}
      min={1}
      max={1000}
      on={v => O.setStyles(O.scaleFx(act()!.fx!, v / 100), 'Scale Effects')}
    />
  ),
  fade: () => <Fade />,
  raster: d => (
    <Win
      title="Turn this layer into pixels?"
      okText="Rasterize"
      ok={() => {
        pset({ dlg: null })
        O.rasterize([d.id])
      }}
    >
      <p className="note">
        {({ text: 'Text', shape: 'Shapes', smart: 'Smart objects' } as any)[find(doc().layers, d.id)?.kind ?? 'text']} can’t be painted on
        directly. Rasterizing makes it ordinary pixels: you can paint on it, but not edit it as{' '}
        {({ text: 'text', shape: 'a shape', smart: 'a smart object' } as any)[find(doc().layers, d.id)?.kind ?? 'text']} any more.
      </p>
    </Win>
  ),
  pathsel: () => <PathSel />,
  pathstroke: () => <PathStroke />,
  trim: () => <TrimDlg />,
  aware: () => <Aware />,
  cascale: () => <CaScale />,
  defbrush: () => <Ask title="Brush Name" v0={doc().name} on={defineBrush} okText="Save" />,
  guide: () => <NewGuide />,
  guides: () => <GuideLayout />,
  loadsel: () => <LoadSel />,
  layerfiles: () => <LayerFiles />,
  gif: () => <GifDlg />,
  info: () => <FileInfo />,
  keys: () => <Keys />,
  find: () => <Find />,
  guidesteps: d => <Steps i0={d.i} />,
  newlayer: () => <NewLayer />,
  new: () => <NewDlg />,
  export: () => <ExportDlg />,
  imgsize: () => <ImgSize />,
  canvas: () => <CanvasDlg />,
  fill: () => <FillDlg />,
  stroke: () => <StrokeDlg />,
  range: () => <Range />,
  textwarp: () => <TextWarp />,
  applyimg: () => <Calc apply />,
  calc: () => <Calc />,
  gallery: () => <Gallery />,
  shape: d => <ShapeDlg d={d} />,
}
/** Turn the last step down, or blend it differently. */
function Fade() {
  const o = open()!,
    was = o.hist[o.at - 1]?.doc,
    now = o.doc,
    id = now.act[0],
    a = was && find(was.layers, id),
    b = find(now.layers, id),
    ok = !!a?.pix && !!b?.pix && a.pix !== b.pix && a.x === b.x && a.y === b.y,
    [op, setOp] = useState(100),
    [m, setM] = useState<Blend>('normal')
  const make = (): Doc => {
    const px = flat({
      ...now,
      layers: [
        { ...b!, op, blend: m, fill: 100, clip: false, fx: undefined, mask: undefined, vis: true },
        { ...a!, id: 'fadeb', op: 100, blend: 'normal', fill: 100, clip: false, fx: undefined, mask: undefined, vis: true },
      ],
    })
    return patch(now, id, l => ({ ...l, pix: l.pix!.write(-l.x, -l.y, now.w, now.h, px) }))
  }
  return (
    <Win
      title={'Fade ' + (o.hist[o.at]?.label ?? '')}
      ok={
        ok
          ? () => {
              pset({ dlg: null })
              const d = make()
              edit('Fade', () => d)
            }
          : undefined
      }
    >
      {ok ? (
        <>
          <Row name="Opacity" v={op} on={setOp} min={0} max={100} unit="%" />
          <BlendSel name="Mode" v={m} on={setM} />
        </>
      ) : (
        <p className="note">Fade works right after painting, a fill, an adjustment or a filter on a layer.</p>
      )}
    </Win>
  )
}
function PathSel() {
  const [f, setF] = useState(0),
    [h, setH] = useState<'new' | 'add' | 'sub' | 'int'>('new')
  return (
    <Win
      title="Make Selection"
      ok={() => {
        pset({ dlg: null })
        void O.pathSel(h, f, wp())
      }}
    >
      <Row name="Feather Radius" v={f} on={setF} min={0} max={250} unit="px" curve />
      <Sel
        name="Operation"
        v={h}
        on={setH}
        opts={[
          ['new', 'New Selection'],
          ['add', 'Add to Selection'],
          ['sub', 'Subtract from Selection'],
          ['int', 'Intersect with Selection'],
        ]}
      />
    </Win>
  )
}
import { workPath } from '../tools'
const wp = (): SubPath[] | undefined => workPath()?.subs
function PathStroke() {
  const [t, setT] = useState('brush'),
    [sim, setSim] = useState(true),
    subs = wp()
  return (
    <Win
      title="Stroke Path"
      ok={() => {
        pset({ dlg: null })
        if (subs)
          strokePath(
            subs.map(s => flatPath(s, 40)),
            t as any,
            sim,
          )
      }}
    >
      <Sel
        name="Tool"
        v={t}
        on={setT}
        opts={(['brush', 'pencil', 'eraser', 'smudge', 'dodge', 'burn', 'blur', 'sharpen', 'mixer', 'clone'] as const).map(k => [
          k,
          TOOLS[k].name.replace(' Tool', ''),
        ])}
      />
      <Check name="Simulate Pressure (thin at the ends)" v={sim} on={setSim} />
      <p className="note">
        Uses the {TOOLS[t as 'brush'].name.replace(' Tool', '')}’s size and settings: {Math.round(brushOf(t)?.size ?? 0)} px now.
      </p>
    </Win>
  )
}
function TrimDlg() {
  const [b, setB] = useState<'clear' | 'tl' | 'br'>('clear')
  return (
    <Win
      title="Trim"
      ok={() => {
        pset({ dlg: null })
        O.trim(b)
      }}
    >
      <Sel
        name="Based on"
        v={b}
        on={setB}
        opts={[
          ['clear', 'Transparent Pixels'],
          ['tl', 'Top Left Pixel Color'],
          ['br', 'Bottom Right Pixel Color'],
        ]}
      />
    </Win>
  )
}
function Aware() {
  const [n, setN] = useState(false),
    [s, setS] = useState(1)
  return (
    <Win
      title="Content-Aware Fill"
      okText="Fill"
      ok={() => {
        pset({ dlg: null })
        void O.contentAware({ newLayer: n, seed: s })
      }}
    >
      <Check name="Put the result on a new layer" v={n} on={setN} />
      <Row name="Variation" v={s} on={setS} min={1} max={10} />
      <p className="note">The selected area is rebuilt from what’s around it. If something odd shows up, try another variation.</p>
    </Win>
  )
}
function CaScale() {
  const l = act()!,
    b = l.pix?.box ?? [0, 0, 1, 1],
    W = b[2] - b[0],
    H = b[3] - b[1],
    [w, setW] = useState(100),
    [h, setH] = useState(100),
    [p, setP] = useState('')
  return (
    <Win
      title="Content-Aware Scale"
      ok={() => {
        pset({ dlg: null })
        void O.contentScale(Math.max(8, Math.round((W * w) / 100)), Math.max(8, Math.round((H * h) / 100)), p || undefined)
      }}
    >
      <Row name="Width" v={w} on={setW} min={30} max={200} unit="%" />
      <Row name="Height" v={h} on={setH} min={30} max={200} unit="%" />
      <Sel name="Protect" v={p} on={setP} opts={[['', 'Nothing'], ...doc().chans.map(c => [c.id, c.name] as [string, string])]} />
      <p className="note">Empty areas stretch or shrink first, so people and things keep their shape. Save a selection to protect it.</p>
    </Win>
  )
}
function NewGuide() {
  const [k, setK] = useState<'v' | 'h'>('v'),
    [v, setV] = useState(0)
  return (
    <Win
      title="New Guide"
      ok={() => {
        pset({ dlg: null })
        edit('New Guide', d => ({ ...d, guides: { ...d.guides, [k]: [...d.guides[k], v] } }), { dirty: [0, 0, 0, 0] })
      }}
    >
      <Seg
        v={k}
        on={setK}
        opts={[
          ['v', 'Vertical'],
          ['h', 'Horizontal'],
        ]}
      />
      <div className="prow">
        <span className="plb">Position</span>
        <NumBox v={v} on={setV} unit="px" label="Position" />
      </div>
    </Win>
  )
}
function GuideLayout() {
  const [c, setC] = useState(3),
    [r, setR] = useState(3),
    [m, setM] = useState(0)
  return (
    <Win
      title="New Guide Layout"
      ok={() => {
        pset({ dlg: null })
        edit(
          'New Guide Layout',
          d => {
            const v: number[] = [],
              h: number[] = []
            for (let i = m ? 0 : 1; i <= (m ? c : c - 1); i++) v.push(Math.round(m + ((d.w - 2 * m) * i) / c))
            for (let i = m ? 0 : 1; i <= (m ? r : r - 1); i++) h.push(Math.round(m + ((d.h - 2 * m) * i) / r))
            return { ...d, guides: { v, h } }
          },
          { dirty: [0, 0, 0, 0] },
        )
      }}
    >
      <Row name="Columns" v={c} on={setC} min={1} max={24} />
      <Row name="Rows" v={r} on={setR} min={1} max={24} />
      <Row name="Margin" v={m} on={setM} min={0} max={500} unit="px" />
    </Win>
  )
}
function LoadSel() {
  const d = doc(),
    l = act(),
    os: [string, string][] = [
      ...(l && l.kind !== 'adjust' ? [['t', `${l.name} transparency`]] : []),
      ...(l?.mask ? [['m', `${l.name} mask`]] : []),
      ...d.chans.map(c => [c.id, c.name]),
    ] as any,
    [w, setW] = useState(os[0]?.[0] ?? ''),
    [h, setH] = useState<'new' | 'add' | 'sub' | 'int'>('new'),
    [inv, setInv] = useState(false)
  return (
    <Win
      title="Load Selection"
      ok={() => {
        pset({ dlg: null })
        const c = d.chans.find(c => c.id === w)
        let a = c ? c.sel.a : w === 'm' ? O.maskSel(l!, d)?.a : l ? O.layerSel(l, d) : undefined
        if (!a) return
        if (inv) a = a.map(v => 255 - v)
        O.setSel('Load Selection', combine(d.sel, a, d.w, d.h, h))
      }}
    >
      <Sel name="Channel" v={w} on={setW} opts={os} />
      <Check name="Invert" v={inv} on={setInv} />
      <Sel
        name="Operation"
        v={h}
        on={setH}
        opts={[
          ['new', 'New Selection'],
          ['add', 'Add to Selection'],
          ['sub', 'Subtract from Selection'],
          ['int', 'Intersect with Selection'],
        ]}
      />
    </Win>
  )
}
function LayerFiles() {
  const d = doc(),
    [k, setK] = useState<Kind>('png'),
    [tr, setTr] = useState(true),
    n = d.layers.filter(l => l.vis && l.kind !== 'adjust').length
  return (
    <Win
      title="Layers to Files"
      okText="Export"
      ok={async () => {
        pset({ dlg: null, busy: 'Saving' })
        try {
          const { saveImage } = await import('../../ui/photo')
          for (const l of d.layers)
            if (l.vis && l.kind !== 'adjust') {
              let e: Doc = { ...d, layers: [{ ...l, clip: false }] }
              const b = tr ? O.layerBox(l) : null
              if (b) {
                const pad = l.fx?.on ? 40 : 0
                e = O.reframe(e, Math.max(1, b[2] - b[0] + pad * 2), Math.max(1, b[3] - b[1] + pad * 2), -b[0] + pad, -b[1] + pad)
              }
              await saveImage(await render(k, { d: e }), l.name, k)
            }
          say('Saved ' + n + (n === 1 ? ' file.' : ' files.'))
        } catch (e) {
          fail(e)
        } finally {
          pset({ busy: null })
        }
      }}
    >
      <Seg
        v={k}
        on={setK}
        opts={[
          ['png', 'PNG'],
          ['jpeg', 'JPG'],
          ['webp', 'WebP'],
        ]}
      />
      <Check name="Trim to what’s on each layer" v={tr} on={setTr} />
      <p className="note">
        {n} visible {n === 1 ? 'layer' : 'layers'}, one file each.
      </p>
    </Win>
  )
}
function GifDlg() {
  const d = doc(),
    [w, setW] = useState(Math.min(640, d.w)),
    [c, setC] = useState(256),
    [dt, setDt] = useState(true),
    [lp, setLp] = useState(true)
  return (
    <Win
      title="Animated GIF"
      okText="Export"
      ok={async () => {
        pset({ dlg: null, busy: 'Making the GIF' })
        try {
          const { makeGif } = await import('../io/gif'),
            { saveImage } = await import('../../ui/photo'),
            b = await makeGif(d, w, c, dt, lp)
          if (await saveImage(b, d.name, 'gif')) say(`Saved (${size(b.size)}).`)
        } catch (e) {
          fail(e)
        } finally {
          pset({ busy: null })
        }
      }}
    >
      <Row name="Width" v={w} on={setW} min={32} max={Math.min(1600, d.w)} unit="px" />
      <Row name="Colors" v={c} on={setC} min={2} max={256} />
      <Check name="Dither" v={dt} on={setDt} />
      <Check name="Loop forever" v={lp} on={setLp} />
      <p className="note">
        {d.frames?.list.length ?? 0} frames, {Math.round((d.h * w) / d.w)} px high.
      </p>
    </Win>
  )
}
function ShapeDlg({ d }: { d: Dlg }) {
  const [w, setW] = useState(Math.round(doc().w / 4)),
    [h, setH] = useState(Math.round(doc().w / 4)),
    [m, setM] = useState(false)
  return (
    <Win
      title={'Create ' + TOOLS[d.t as 'rect'].name.replace(' Tool', '')}
      ok={() => {
        pset({ dlg: null })
        const x = m ? d.x - w / 2 : d.x,
          y = m ? d.y - h / 2 : d.y
        placeShape(shapeFor(d.t, [x, y, x + w, y + h], { x, y } as any, { x: x + w, y } as any))
      }}
    >
      <Linked w={w} h={h} setW={setW} setH={setH} ar={w / h} />
      <Check name="From center" v={m} on={setM} />
    </Win>
  )
}
/** Dark parts of the picture (or the selection) become a brush tip. */
function defineBrush(name: string) {
  const d = doc(),
    r = d.sel?.box ?? ([0, 0, d.w, d.h] as [number, number, number, number]),
    px = seen(r),
    w0 = r[2] - r[0],
    h0 = r[3] - r[1],
    k = Math.min(1, 1000 / Math.max(w0, h0)),
    w = Math.max(1, Math.round(w0 * k)),
    h = Math.max(1, Math.round(h0 * k)),
    a = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const X = Math.min(w0 - 1, Math.floor(x / k)),
        Y = Math.min(h0 - 1, Math.floor(y / k)),
        i = (Y * w0 + X) * 4,
        s = d.sel ? d.sel.a[(Y + r[1]) * d.w + X + r[0]] / 255 : 1
      a[y * w + x] = (((255 - (0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2])) * px[i + 3]) / 255) * s
    }
  if (!a.some(v => v > 8)) return say('That area is white or empty, so the brush would be too. Dark areas paint, white ones don’t.', true)
  const id = uid('t')
  ownTips.set(id, { id, name, w, h, a })
  const b = mkBrush({ name, group: 'My brushes', tip: id, size: Math.max(w0, h0), space: 25, id: uid('b') } as any)
  pset(s => ({ ownBrushes: [b, ...s.ownBrushes], brush: { ...s.brush, brush: { ...b } } }))
  setTool('brush')
  void saveOwn()
  say('Brush saved. It’s first in your brushes.')
}
export function Dialogs() {
  const d = usePhoto(s => s.dlg),
    pc = usePhoto(s => (s as any).pickc),
    has = usePhoto(s => !!s.cur)
  let body: ReactNode = null
  if (d && (has || d.k === 'new' || d.k === 'keys' || d.k === 'find' || d.k === 'guidesteps'))
    body =
      d.k === 'filter' ? (
        <FilterDlg key={d.id + (d.use ?? '')} d={d} />
      ) : d.k === 'adjust' ? (
        <AdjustDlg key={d.a} d={d} />
      ) : d.k === 'style' ? (
        <StyleDialog d={d} />
      ) : (
        SMALL[d.k]?.(d)
      )
  return (
    <>
      {body}
      {pc && <ColorDialog key={pc.title} {...pc} />}
    </>
  )
}
