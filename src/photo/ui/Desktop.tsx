import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Clapperboard,
  History as HistoryI,
  Info as InfoI,
  Minus,
  Maximize,
  Brush as BrushIc,
  SlidersHorizontal,
  Type,
  Stamp,
  Square,
  X,
  Plus,
  FolderOpen,
  Compass,
  ChartColumn,
  Play,
  SquareDashedMousePointer,
  Undo2,
  Redo2,
  Search,
  ChevronsRight,
  ChevronsLeft,
} from 'lucide-react'
import { desktop } from '../../ui/platform'
import { Mark } from '../../ui/Dialogs'
import { onProjects } from '../../cloud/sync'
import * as lib from '../../ui/library'
import type { PanelId, ToolId } from '../store'
import { act, open, pset, setOpt, switchTo, undo, redo, usePhoto, setView } from '../store'
import { GROUPS, setTool } from '../tools'
import { cssOf } from '../paint'
import { GUIDES } from './guides'
import { askColor, cx, drag, NumBox, popup, Seg, usePhone } from './kit'
import { TOOLS } from './defs'
import { closeDoc, goHome, menus, isFull, panelNames, togglePanel, DOCK } from './menus'
import { PANELS } from './panels'
import { Dialogs } from './dialogs'
import { GradDialog } from './color'
import { OptBar } from './OptBar'
import { Reshape, Refine } from './Modes'
import { Stage, useKeys } from './Stage'
import { openPick, openSaved } from '../io/files'
import * as O from '../ops'
import { noteMenu } from '../actions'
import type { Item } from '../../ui/bits'
import { zoomAt } from '../engine'

/** The computer layout: menus on top, options under them, tools on the left, panels on the right. */
const wrap = (l: Item[], at: string[]): Item[] =>
  l.map(i =>
    !i || i === '-'
      ? i
      : i.sub
        ? { ...i, sub: wrap(i.sub, [...at, i.label]) }
        : {
            ...i,
            run: () => {
              noteMenu([...at, i.label])
              i.run?.()
            },
          },
  )
function MenuBar() {
  const [cur, setCur] = useState<string | null>(null),
    nav = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!cur) return
    const t = setInterval(() => {
      if (!document.querySelector('.menu')) setCur(null)
    }, 120)
    return () => clearInterval(t)
  }, [cur])
  const show = (n: string) => {
      const b = [...nav.current!.querySelectorAll('button')].find(b => b.textContent === n)!.getBoundingClientRect()
      setCur(n)
      popup(wrap(menus().find(m => m[0] === n)![1](), [n]), b.left, b.bottom + 1, 220)
    },
    full = usePhoto(s => isFull(s)),
    names = full
      ? ['File', 'Edit', 'Image', 'Layer', 'Type', 'Select', 'Filter', 'View', 'Window', 'Help']
      : ['File', 'Edit', 'Image', 'Layer', 'Select', 'Filter', 'View', 'Help'],
    u = usePhoto(s => {
      const o = open(s)
      return o ? (o.at > 0 ? 1 : 0) + (o.at < o.hist.length - 1 ? 2 : 0) : 0
    })
  return (
    <header className="top ph-top">
      <button className="logo" title="Home" aria-label="Home" onClick={() => void goHome()}>
        <Mark s={18} />
      </button>
      <nav ref={nav}>
        {names.map(n => (
          <button
            key={n}
            className={cx(cur === n && 'on')}
            onPointerDown={e => {
              e.stopPropagation()
              if (cur === n) {
                setCur(null)
                popup([], -999, -999)
              } else show(n)
            }}
            onPointerEnter={() => {
              if (cur && cur !== n) show(n)
            }}
          >
            {n}
          </button>
        ))}
      </nav>
      <span className="drag" />
      <div className="ph-full">
        <Seg
          v={full ? 'full' : 'simple'}
          on={v => setOpt('ui', 'full', v === 'full')}
          opts={[
            ['simple', 'Simple'],
            ['full', 'Full'],
          ]}
          title="How much to show"
        />
      </div>
      <button className="ib" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!(u & 1)} onClick={undo}>
        <Undo2 size={15} />
      </button>
      <button className="ib" title="Redo (Shift+Ctrl+Z)" aria-label="Redo" disabled={!(u & 2)} onClick={redo}>
        <Redo2 size={15} />
      </button>
      <button className="ib" title="Search tools and commands (Ctrl+F)" aria-label="Search" onClick={() => pset({ dlg: { k: 'find' } })}>
        <Search size={15} />
      </button>
      <button className="b2 pri" disabled={!open()} onClick={() => pset({ dlg: { k: 'export' } })}>
        Export
      </button>
      {desktop && (
        <span className="wc">
          <button className="ib" aria-label="Minimize" onClick={() => desktop!.win('min')}>
            <Minus size={14} />
          </button>
          <button className="ib" aria-label="Maximize" onClick={() => desktop!.win('max')}>
            <Square size={11} />
          </button>
          <button
            className="ib cls"
            aria-label="Close"
            onClick={() => void import('../io/keep').then(k => k.flush()).then(() => desktop!.win('close'))}
          >
            <X size={15} />
          </button>
        </span>
      )}
    </header>
  )
}
/** The tools for most jobs, big enough to read. */
const EASY: [ToolId, string][] = [
  ['move', 'Move'],
  ['object', 'Select'],
  ['crop', 'Crop'],
  ['brush', 'Brush'],
  ['eraser', 'Eraser'],
  ['spot', 'Remove'],
  ['type', 'Text'],
  ['rect', 'Shape'],
  ['gradient', 'Gradient'],
  ['eyedrop', 'Color'],
  ['hand', 'Hand'],
]
function EasyBar() {
  const tool = usePhoto(s => s.tool)
  return (
    <div className="ph-tools easy" role="toolbar" aria-label="Tools">
      {EASY.map(([t, n]) => {
        const d = TOOLS[t],
          on = tool === t || GROUPS.find(g => g.includes(t))!.includes(tool)
        return (
          <button
            key={t}
            data-tool={t}
            className={cx('pe', on && 'on')}
            title={`${d.name}${d.key ? ` (${d.key})` : ''}${d.tip ? '\n' + d.tip : ''}`}
            aria-label={n}
            aria-pressed={on}
            onClick={() => setTool(t)}
          >
            <d.I size={19} />
            <span>{n}</span>
          </button>
        )
      })}
      <Colors />
    </div>
  )
}
function ToolBar() {
  const tool = usePhoto(s => s.tool),
    face = usePhoto(s => s.face),
    [fly, setFly] = useState<{ g: ToolId[]; y: number; x: number } | null>(null),
    timer = useRef(0),
    two = usePhoto(s => !!s.opt['ui.two'])
  usePhoto(s => s.tick & 0)
  useEffect(() => {
    if (!fly) return
    const f = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.pfly')) setFly(null)
    }
    addEventListener('pointerdown', f, true)
    return () => removeEventListener('pointerdown', f, true)
  }, [fly])
  const openFly = (g: ToolId[], el: Element) => {
    const b = el.getBoundingClientRect()
    setFly({ g, y: Math.min(b.top, innerHeight - g.length * 30 - 20), x: b.right + 2 })
  }
  return (
    <div className={cx('ph-tools', two && 'two')} role="toolbar" aria-label="Tools">
      <button
        className="twist"
        title={two ? 'One column' : 'Two columns'}
        aria-label="One or two columns"
        onClick={() => setOpt('ui', 'two', !two)}
      >
        {two ? <ChevronsLeft size={11} /> : <ChevronsRight size={11} />}
      </button>
      <div className="tl2">
        {GROUPS.map(g => {
          const t = g.includes(tool) ? tool : g.includes(face[g[0]]) ? face[g[0]] : g[0],
            d = TOOLS[t]
          return (
            <button
              key={g[0]}
              data-tool={t}
              className={cx('pt', g.includes(tool) && 'on')}
              title={`${d.name}${d.key ? ` (${d.key})` : ''}${d.tip ? '\n' + d.tip : ''}`}
              aria-label={d.name}
              aria-pressed={tool === t}
              onPointerDown={e => {
                if (e.button) return
                const el = e.currentTarget
                clearTimeout(timer.current)
                if (g.length > 1) timer.current = window.setTimeout(() => openFly(g, el), 320)
              }}
              onPointerUp={() => clearTimeout(timer.current)}
              onClick={() => {
                if (!fly) setTool(t)
              }}
              onContextMenu={e => {
                e.preventDefault()
                openFly(g, e.currentTarget)
              }}
            >
              <d.I size={17} />
              {g.length > 1 && <i />}
            </button>
          )
        })}
      </div>
      <Colors />
      <QuickMask />
      {fly && (
        <div className="pfly" style={{ top: fly.y, left: fly.x }}>
          {fly.g.map(t => {
            const d = TOOLS[t]
            return (
              <button
                key={t}
                className={cx(tool === t && 'on')}
                onClick={() => {
                  setFly(null)
                  setTool(t)
                }}
              >
                <d.I size={16} />
                <span>{d.name}</span>
                <kbd>{d.key}</kbd>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
function Colors() {
  const fg = usePhoto(s => s.fg),
    bg = usePhoto(s => s.bg)
  return (
    <div className="pfb">
      <button className="df" title="Default colors (D)" aria-label="Default colors" onClick={() => pset({ fg: [0, 0, 0], bg: [1, 1, 1] })}>
        <i />
        <i />
      </button>
      <button className="sw" title="Swap colors (X)" aria-label="Swap colors" onClick={() => pset({ fg: bg, bg: fg })}>
        <ArrowLeftRight size={11} />
      </button>
      <button
        className="bgc"
        title="Background color"
        aria-label="Background color"
        style={{ background: cssOf(bg) }}
        onClick={() => askColor(bg, c => pset({ bg: c }), 'Background Color')}
      />
      <button
        className="fgc"
        title="Foreground color"
        aria-label="Foreground color"
        style={{ background: cssOf(fg) }}
        onClick={() => askColor(fg, c => pset({ fg: c }), 'Foreground Color')}
      />
    </div>
  )
}
function QuickMask() {
  const on = usePhoto(s => !!open(s)?.doc.quick),
    scr = usePhoto(s => s.show.screen)
  return (
    <>
      <button
        className={cx('pt', on && 'on')}
        title="Quick Mask Mode (Q)"
        aria-label="Quick Mask Mode"
        aria-pressed={on}
        disabled={!open()}
        onClick={O.quickMask}
      >
        <SquareDashedMousePointer size={16} />
      </button>
      <button
        className="pt"
        title="Screen mode (F)"
        aria-label="Screen mode"
        onClick={() => pset(s => ({ show: { ...s.show, screen: ((scr + 1) % 3) as 0 | 1 | 2 } }))}
      >
        <Maximize size={15} />
      </button>
    </>
  )
}
function Tabs() {
  const docs = usePhoto(s => s.docs),
    cur = usePhoto(s => s.cur)
  return (
    <div className="ph-tabs" role="tablist">
      {docs.map(o => (
        <div
          key={o.id}
          role="tab"
          aria-selected={o.id === cur}
          className={cx(o.id === cur && 'on')}
          onPointerDown={e => {
            if (e.button === 1) {
              e.preventDefault()
              void closeDoc(o.id)
            } else if (o.id !== cur) switchTo(o.id)
          }}
          title={o.of ? 'What’s inside a smart object. Save (Ctrl+S) to update it.' : undefined}
        >
          <span>
            {o.doc.name}
            {o.of ? ' (smart object)' : ''} @ {Math.round((o.view?.z ?? 1) * 1000) / 10}%
            {o.saved !== o.hist[o.at]?.doc && o.hist.length > 1 ? ' *' : ''}
          </span>
          <button
            className="ib"
            aria-label={`Close ${o.doc.name}`}
            onPointerDown={e => e.stopPropagation()}
            onClick={() => void closeDoc(o.id)}
          >
            <X size={12} />
          </button>
        </div>
      ))}
      <button className="ib" title="New document (Ctrl+N)" aria-label="New document" onClick={() => pset({ dlg: { k: 'new' } })}>
        <Plus size={14} />
      </button>
    </div>
  )
}
const NAMES = Object.fromEntries(panelNames.map(p => [p[0], p[1]])) as Record<PanelId, string>
/** One box of tabbed panels in the dock. */
function Box({ g, h }: { g: number; h?: number }) {
  const pick = usePhoto(s => s.opt['ui.dock' + g] as PanelId | undefined),
    shut = usePhoto(s => !!s.opt['ui.shut' + g]),
    full = usePhoto(s => isFull(s)),
    extra = usePhoto(s => s.opt['ui.extra']),
    tabs = full
      ? DOCK[g]
      : g === 1
        ? (['presets', 'properties', 'adjustments', 'styles'] as PanelId[])
        : g === 2
          ? DOCK[2].filter(k => k === 'layers' || k === extra)
          : DOCK[g],
    cur = pick && tabs.includes(pick) ? pick : tabs[0],
    P = PANELS[cur]
  return (
    <section className={cx('ph-box', shut && 'shut', !h && !shut && 'grow')} style={h && !shut ? { height: h } : undefined}>
      <nav role="tablist" onDoubleClick={() => setOpt('ui', 'shut' + g, !shut)}>
        {tabs.map(k => (
          <button
            key={k}
            role="tab"
            aria-selected={k === cur && !shut}
            onClick={() => {
              if (shut) setOpt('ui', 'shut' + g, false)
              setOpt('ui', 'dock' + g, k)
            }}
          >
            {NAMES[k].replace('Character & Paragraph', 'Character')}
          </button>
        ))}
      </nav>
      {!shut && (
        <div className="pbx">
          <P />
        </div>
      )}
    </section>
  )
}
const STRIP: [PanelId, any][] = [
  ['history', HistoryI],
  ['actions', Play],
  ['brushes', BrushIc],
  ['brushset', SlidersHorizontal],
  ['char', Type],
  ['source', Stamp],
  ['navigator', Compass],
  ['histogram', ChartColumn],
  ['info', InfoI],
  ['frames', Clapperboard],
]
function Strip({ easy }: { easy?: boolean }) {
  const p = usePhoto(s => s.panels),
    on = STRIP.filter(([k]) => p[k] && k !== 'frames')
  return (
    <>
      {!easy && (
        <div className="ph-strip">
          {STRIP.map(([k, I]) => (
            <button
              key={k}
              className={cx('pt', p[k] && 'on')}
              title={NAMES[k]}
              aria-label={NAMES[k]}
              aria-pressed={p[k]}
              onClick={() => togglePanel(k)}
            >
              <I size={16} />
            </button>
          ))}
        </div>
      )}
      {on.length > 0 && (
        <div className="ph-pops ph-ui">
          {on.map(([k]) => {
            const P = PANELS[k]
            return (
              <section key={k} className={cx('ph-pop', 'k-' + k)}>
                <header>
                  <b>{NAMES[k]}</b>
                  <button className="ib" aria-label={`Close ${NAMES[k]}`} onClick={() => togglePanel(k, false)}>
                    <X size={13} />
                  </button>
                </header>
                <div className="pbx">
                  <P />
                </div>
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}
function Status() {
  const o = usePhoto(s => open(s))
  if (!o?.view) return null
  const d = o.hist[o.at]?.doc ?? o.doc
  return (
    <footer className="ph-status">
      <NumBox v={Math.round(o.view.z * 1000) / 10} on={z => zoomAt(z / 100)} min={1} max={6400} step={0.1} unit="%" label="Zoom" w={62} />
      <span>
        {d.w} × {d.h} px{d.dpi !== 72 ? ` (${d.dpi} ppi)` : ''}
      </span>
      {o.view.r !== 0 && (
        <button className="b2 lite" onClick={() => setView({ r: 0 })}>
          Turned {Math.round((o.view.r * 180) / Math.PI)}°
        </button>
      )}
      <span className="sp" />
      <span>{o.saved === d ? 'Saved on this device' : ''}</span>
    </footer>
  )
}
/** Nothing open: start something. */
export function Welcome() {
  const phone = usePhone(),
    [l, setL] = useState<lib.Item[]>([])
  useEffect(() => {
    const f = () => void lib.list().then(x => setL(x.filter(i => i.photo).slice(0, 12)))
    f()
    return onProjects(f)
  }, [])
  return (
    <div className="ph-hi ph-ui">
      <h1>Photo editor</h1>
      <p>Layers, masks, brushes, styles and filters. Everything stays on your device.</p>
      <div className="row">
        <button className="b2 pri" onClick={() => void openPick()}>
          <FolderOpen size={16} />
          Open a picture
        </button>
        <button className="b2" onClick={() => pset({ dlg: { k: 'new' } })}>
          <Plus size={16} />
          New document
        </button>
      </div>
      {l.length > 0 && (
        <>
          <h2>Recent</h2>
          <div className="ph-rec">
            {l.map(i => (
              <button key={i.id} onClick={() => void openSaved(i.id)}>
                <i style={i.thumb ? { backgroundImage: `url(${i.thumb})` } : undefined} />
                <b>{i.name}</b>
                <span>
                  {i.w} × {i.h}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <h2>Learn an effect</h2>
      <div className="ph-gd">
        {GUIDES.map((g, i) => (
          <button key={g.name} onClick={() => pset({ dlg: { k: 'guidesteps', i } })}>
            <b>{g.name}</b>
            <span>{g.steps.length} steps</span>
          </button>
        ))}
      </div>
      {!phone && <p className="note">You can also drop pictures here or paste one with Ctrl+V.</p>}
    </div>
  )
}
export function Desktop() {
  useKeys()
  const eBig = usePhoto(s => isFull(s)),
    box0 = usePhoto(s => isFull(s) || DOCK[0].includes(s.opt['ui.extra'] as PanelId)),
    scr = usePhoto(s => s.show.screen),
    bars = usePhoto(s => s.show.bars),
    has = usePhoto(s => !!s.cur),
    mode = usePhoto(s => s.mode),
    busy = usePhoto(s => s.busy),
    pg = usePhoto(s => (s as any).pickg),
    fr = usePhoto(s => s.panels.frames),
    w = usePhoto(s => (s.opt['ui.w'] as number) ?? 292),
    h0 = usePhoto(s => (s.opt['ui.h0'] as number) ?? 206),
    h1 = usePhoto(s => (s.opt['ui.h1'] as number) ?? 232),
    full = scr === 2,
    F = PANELS.frames,
    [, f] = useState(0)
  useEffect(() => {
    const r = () => f(n => n + 1)
    addEventListener('resize', r)
    return () => removeEventListener('resize', r)
  }, [])
  const room = innerHeight - 200,
    a0 = Math.min(h0, room * 0.38),
    tall = usePhoto(s => {
      const k = open(s) && act(s)?.kind
      return k === 'adjust'
    }),
    a1 = tall ? Math.max(Math.min(h1, room * 0.4), Math.min(376, room * 0.54)) : Math.min(h1, room * 0.4)
  return (
    <div className={cx('pho', full && 'full')}>
      {!full && <MenuBar />}
      {!full && bars && <div className="ph-opts ph-ui">{has && <OptBar />}</div>}
      <div className="ph-main">
        {bars && !full && (eBig ? <ToolBar /> : <EasyBar />)}
        <div className="ph-mid">
          {!full && scr === 0 && has && <Tabs />}
          <Stage />
          {!has && <Welcome />}
          {fr && has && bars && (
            <section className="ph-frames">
              <header>
                <b>Frames</b>
                <button className="ib" aria-label="Close Frames" onClick={() => togglePanel('frames', false)}>
                  <X size={13} />
                </button>
              </header>
              <F />
            </section>
          )}
          {!full && scr === 0 && has && <Status />}
        </div>
        {bars && !full && <Strip easy={!eBig} />}
        {bars && !full && (
          <aside className="ph-dock" style={{ width: w }}>
            <i
              className="split v"
              onPointerDown={e => {
                const s = w
                drag(e, dx => setOpt('ui', 'w', Math.max(230, Math.min(520, s - dx))), undefined, 'ew-resize')
              }}
            />
            {box0 && (
              <>
                <Box g={0} h={a0} />
                <i
                  className="split h"
                  onPointerDown={e => {
                    const s = a0
                    drag(e, (_x, dy) => setOpt('ui', 'h0', Math.max(120, s + dy)), undefined, 'ns-resize')
                  }}
                />
              </>
            )}
            <Box g={1} h={eBig ? a1 : Math.max(a1, room * 0.56)} />
            <i
              className="split h"
              onPointerDown={e => {
                const s = a1
                drag(e, (_x, dy) => setOpt('ui', 'h1', Math.max(120, s + dy)), undefined, 'ns-resize')
              }}
            />
            <Box g={2} />
          </aside>
        )}
      </div>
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
