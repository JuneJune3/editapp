import { assetsOf } from '../core/mesh'
import { Moving, PlusTag } from '../plus/PlusSheet'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Clapperboard,
  Box,
  FileAudio,
  FileVideo,
  FolderPlus,
  Image as ImageIcon,
  Link,
  Music2,
  Scissors,
  Search,
  Activity,
  Trash2,
  TriangleAlert,
  Upload,
  Zap,
} from 'lucide-react'
import { CATS, EFFECTS } from '../core/effects'
import { PRESETS, TRANSITIONS, VELOCITY, type Preset } from '../core/presets'
import type { Asset } from '../core/types'
import { apply } from '../core/mat'
import { contentBox } from '../engine/raster'
import { layerSize, localMatrix } from '../engine/renderer'
import { available } from '../engine/media'
import { Btn, cx, popup } from './bits'
import { isHint, showIt, useHint } from './hint'
import { exportPreset, importPreset, savePresets } from './persist'
import {
  addEffect,
  applyPreset,
  applyTransition,
  applyVelocity,
  beatSync,
  comp,
  editLayers,
  findBeats,
  get,
  importMedia,
  openComp,
  placeAssets,
  placeComp,
  relink,
  removeAsset,
  removeComp,
  selected,
  set,
  splitAtBeats,
  toast,
  useS,
} from './store'
import { pr } from '../core/factory'

const dur = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const size = (b: number) =>
  b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'
export function ProjectPanel() {
  const p = useS(s => s.project),
    cur = useS(s => s.comp),
    [q, setQ] = useState(''),
    [sel, setSel] = useState('')
  const hit = (n: string) => n.toLowerCase().includes(q.toLowerCase()),
    assets = Object.values(p.assets).filter(a => hit(a.name)),
    a = p.assets[sel],
    uses = useMemo(() => {
      const m = new Map<string, number>()
      for (const c of Object.values(p.comps)) for (const l of c.layers) for (const id of assetsOf(l)) m.set(id, (m.get(id) ?? 0) + 1)
      return m
    }, [p.comps])
  const Icon = ({ a }: { a: Asset }) =>
    a.kind === 'video' ? (
      <FileVideo size={14} />
    ) : a.kind === 'audio' ? (
      <FileAudio size={14} />
    ) : a.kind === 'model' ? (
      <Box size={14} />
    ) : (
      <ImageIcon size={14} />
    )
  return (
    <div className="proj">
      <div className="info">
        {a ? (
          <>
            <b title={a.name}>{a.name}</b>
            <span>
              {a.kind === 'model' ? '3D model' : a.kind !== 'audio' && `${a.w} × ${a.h}`}
              {a.fps ? `, ${a.fps} fps` : ''}
              {a.dur ? `, ${dur(a.dur)}` : ''}
            </span>
            <span>
              {size(a.bytes)}, used {uses.get(a.id) ?? 0} {uses.get(a.id) === 1 ? 'time' : 'times'}
            </span>
          </>
        ) : (
          <>
            <b>{p.name}</b>
            <span>
              {Object.keys(p.assets).length} files, {p.order.length} {p.order.length === 1 ? 'comp' : 'comps'}
            </span>
          </>
        )}
      </div>
      <div className="find">
        <Search size={13} />
        <input value={q} placeholder="Search project" onChange={e => setQ(e.target.value)} onKeyDown={e => e.stopPropagation()} />
      </div>
      <div
        className="list"
        onDoubleClick={e => {
          if (e.target === e.currentTarget) void importMedia()
        }}
      >
        {p.order
          .map(i => p.comps[i])
          .filter(c => hit(c.name))
          .map(c => (
            <button
              key={c.id}
              draggable
              className={cx('it', c.id === sel && 'on', c.id === cur && 'cur')}
              onDragStart={e => e.dataTransfer.setData('ea/comp', c.id)}
              onClick={() => setSel(c.id)}
              onDoubleClick={() => openComp(c.id)}
              onContextMenu={e => {
                e.preventDefault()
                popup(
                  [
                    { label: 'Open', run: () => openComp(c.id) },
                    { label: 'Add to this timeline', run: () => placeComp(c.id) },
                    '-',
                    { label: 'Delete comp', run: () => removeComp(c.id) },
                  ],
                  e.clientX,
                  e.clientY,
                )
              }}
            >
              <Clapperboard size={14} />
              <span>{c.name}</span>
              <i>{dur(c.dur)}</i>
            </button>
          ))}
        {assets.map(a => {
          const ok = available(a)
          return (
            <button
              key={a.id}
              draggable
              className={cx('it', a.id === sel && 'on', !ok && 'lost')}
              onDragStart={e => e.dataTransfer.setData('ea/asset', a.id)}
              onClick={() => setSel(a.id)}
              onDoubleClick={() => (ok ? placeAssets([a.id]) : relink(a.id))}
              onContextMenu={e => {
                e.preventDefault()
                popup(
                  [
                    { label: 'Add to timeline', run: () => placeAssets([a.id]) },
                    { label: 'Relink file…', run: () => relink(a.id) },
                    '-',
                    { label: 'Remove from project', run: () => removeAsset(a.id) },
                  ],
                  e.clientX,
                  e.clientY,
                )
              }}
            >
              {ok ? <Icon a={a} /> : <TriangleAlert size={14} />}
              <span title={ok ? a.name : `${a.name} is missing. Double-click to find it.`}>{a.name}</span>
              <i>{a.dur ? dur(a.dur) : ''}</i>
            </button>
          )
        })}
        {!assets.length && !q && (
          <button className="drop" onClick={() => importMedia()}>
            <FolderPlus size={20} />
            <b>Import media</b>
            <span>Videos, pictures and songs. You can also drop files anywhere.</span>
          </button>
        )}
      </div>
      <div className="bar">
        <Btn title="Import media" onClick={() => importMedia()}>
          <FolderPlus size={14} />
        </Btn>
        <Btn title="New comp" onClick={() => set({ dialog: 'newcomp' })}>
          <Clapperboard size={14} />
        </Btn>
        {a && (
          <>
            <Btn title="Relink file" onClick={() => relink(a.id)}>
              <Link size={14} />
            </Btn>
            <span className="sp" />
            <Btn title="Remove from project" onClick={() => removeAsset(a.id)}>
              <Trash2 size={14} />
            </Btn>
          </>
        )}
      </div>
    </div>
  )
}

function Align() {
  const go = (fx: number | null, fy: number | null) => {
    const c = comp(),
      p = get().project,
      ls = selected().filter(l => l.p.pos && l.type !== 'camera')
    if (!ls.length) return toast('Select a layer first')
    editLayers(
      'Align',
      ls.map(l => l.id),
      l0 => {
        const l = ls.find(x => x.id === l0.id)!,
          t = get().time,
          b = contentBox(l, layerSize(p, c, l), t, c),
          m = localMatrix(l, t),
          pts = [
            [b[0], b[1]],
            [b[2], b[1]],
            [b[2], b[3]],
            [b[0], b[3]],
          ].map(([x, y]) => apply(m, x, y))
        const x0 = Math.min(...pts.map(q => q[0])),
          x1 = Math.max(...pts.map(q => q[0])),
          y0 = Math.min(...pts.map(q => q[1])),
          y1 = Math.max(...pts.map(q => q[1]))
        const dx = fx === null ? 0 : (c.w - (x1 - x0)) * fx - x0,
          dy = fy === null ? 0 : (c.h - (y1 - y0)) * fy - y0,
          P = l0.p.pos,
          mv = (v: any) => [v[0] + dx, v[1] + dy, v[2] ?? 0]
        l0.p.pos = P.k?.length ? { ...P, k: P.k.map(k => ({ ...k, v: mv(k.v) })) } : pr(mv(P.v))
      },
    )
  }
  return (
    <div className="al">
      <span>Align</span>
      <Btn title="Left" onClick={() => go(0, null)}>
        <AlignStartVertical size={14} />
      </Btn>
      <Btn title="Center across" onClick={() => go(0.5, null)}>
        <AlignCenterVertical size={14} />
      </Btn>
      <Btn title="Right" onClick={() => go(1, null)}>
        <AlignEndVertical size={14} />
      </Btn>
      <Btn title="Top" onClick={() => go(null, 0)}>
        <AlignStartHorizontal size={14} />
      </Btn>
      <Btn title="Center down" onClick={() => go(null, 0.5)}>
        <AlignCenterHorizontal size={14} />
      </Btn>
      <Btn title="Bottom" onClick={() => go(null, 1)}>
        <AlignEndHorizontal size={14} />
      </Btn>
    </div>
  )
}
/** Little picture of a speed curve. */
const Curve = ({ pts }: { pts: [number, number][] }) => {
  const P = (
      pts.length
        ? pts
        : [
            [0, 100],
            [1, 100],
          ]
    ) as [number, number][],
    y = (v: number) => 30 - Math.min(27, Math.sqrt(v / 520) * 27)
  let d = `M2 ${y(P[0][1])}`
  for (let i = 1; i < P.length; i++) {
    const a = 2 + P[i - 1][0] * 56,
      b = 2 + P[i][0] * 56,
      m = (a + b) / 2
    d += `C${m} ${y(P[i - 1][1])} ${m} ${y(P[i][1])} ${b} ${y(P[i][1])}`
  }
  return (
    <svg viewBox="0 0 60 32">
      <path d="M2 18H58" className="base" />
      <path d={d} />
    </svg>
  )
}

/** One thing in the library, as a picture. The Plus ones move while you point at them. */
function Pic({
  id,
  name,
  tip,
  plus,
  hint,
  drag,
  use,
  menu,
}: {
  id: string
  name: string
  tip?: string
  plus?: boolean
  hint?: boolean
  drag?: [string, string]
  use: () => void
  menu?: (e: React.MouseEvent) => void
}) {
  const [on, setOn] = useState(false)
  return (
    <button
      className={cx('lt', hint && 'lookhere')}
      title={tip ?? name}
      draggable={!!drag}
      onDragStart={e => drag && e.dataTransfer.setData(...drag)}
      onDoubleClick={use}
      onKeyDown={e => {
        if (e.key === 'Enter') use()
      }}
      onContextMenu={menu}
      onPointerEnter={() => plus && setOn(true)}
      onPointerLeave={() => setOn(false)}
    >
      <img src={`./fx/${id}.jpg`} alt="" loading="lazy" draggable={false} />
      {on && <Moving id={id} />}
      {plus && <PlusTag />}
      <span>{name}</span>
    </button>
  )
}
type LibTab = 'fx' | 'presets' | 'trans' | 'speed'
export function Library() {
  const hint = useHint(),
    box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const h = hint.use
    if (!h) return
    setQ('')
    setTab(({ effect: 'fx', preset: 'presets', transition: 'trans', velocity: 'speed' } as const)[h.group])
    setShut({})
    const t = setTimeout(() => showIt(box.current?.querySelector('.lookhere') ?? null), 60)
    return () => clearTimeout(t)
  }, [hint.at])
  const [tab, setTab] = useState<LibTab>('fx'),
    [q, setQ] = useState(''),
    [shut, setShut] = useState<Record<string, boolean>>({}),
    mine = useS(s => s.userPresets),
    beats = useS(s => s.project.comps[s.comp].markers.length)
  const w = q.trim().toLowerCase(),
    m = (s: string) => w.split(/\s+/).every(x => s.toLowerCase().includes(x))
  const run = (p: Preset) => applyPreset(p)
  const group = (name: string, kids: React.ReactNode[], list = false) =>
    kids.length > 0 && (
      <div key={name} className="grp">
        <button className="gh" aria-expanded={!shut[name]} onClick={() => setShut({ ...shut, [name]: !shut[name] })}>
          {name}
          <i>{kids.length}</i>
        </button>
        {(!shut[name] || w) && (list ? kids : <div className="lgrid">{kids}</div>)}
      </div>
    )
  const fxItem = (e: (typeof EFFECTS)[number]) => (
    <Pic
      key={e.type}
      id={e.type}
      name={e.name}
      tip={e.hint}
      plus={e.cat === 'Plus'}
      hint={isHint(hint.use, 'effect', e.type)}
      drag={['ea/newfx', e.type]}
      use={() => addEffect(e.type)}
    />
  )
  const pItem = (p: Preset) => {
    const menu = (e: React.MouseEvent) => {
      e.preventDefault()
      popup(
        [
          { label: 'Apply', run: () => run(p) },
          { label: 'Save as file to share…', run: () => exportPreset(p) },
          p.user && '-',
          p.user && { label: 'Delete', run: () => savePresets(mine.filter(x => x.id !== p.id)) },
        ],
        e.clientX,
        e.clientY,
      )
    }
    return p.user ? (
      <button
        key={p.id}
        className="li"
        draggable
        onDragStart={x => x.dataTransfer.setData('ea/preset', p.id)}
        onDoubleClick={() => run(p)}
        onKeyDown={x => {
          if (x.key === 'Enter') run(p)
        }}
        onContextMenu={menu}
      >
        <Zap size={12} />
        {p.name}
      </button>
    ) : (
      <Pic
        key={p.id}
        id={'p-' + p.id}
        name={p.name}
        plus={p.cat === 'Plus'}
        hint={isHint(hint.use, 'preset', p.id)}
        drag={['ea/preset', p.id]}
        use={() => run(p)}
        menu={menu}
      />
    )
  }
  const everything = !!w
  return (
    <div className="lib" ref={box}>
      <div className="find">
        <Search size={13} />
        <input
          id="fxsearch"
          value={q}
          placeholder="Search effects and presets"
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            e.stopPropagation()
            if (e.key === 'Escape') {
              setQ('')
              e.currentTarget.blur()
            }
            if (e.key === 'Enter') {
              const f = EFFECTS.find(x => m(x.name)) ?? EFFECTS.find(x => m(`${x.name} ${x.tags ?? ''}`))
              if (f) addEffect(f.type)
            }
          }}
        />
      </div>
      {!everything && (
        <div className="tabs" role="tablist">
          {(
            [
              ['fx', 'Effects'],
              ['presets', 'Presets'],
              ['trans', 'Transitions'],
              ['speed', 'Velocity'],
            ] as [LibTab, string][]
          ).map(([k, n]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              {n}
            </button>
          ))}
        </div>
      )}
      <div className="scroll">
        {(everything || tab === 'fx') &&
          CATS.map(c => group(c, EFFECTS.filter(e => e.cat === c && m(`${e.name} ${e.cat} ${e.tags ?? ''}`)).map(fxItem)))}
        {(everything || tab === 'presets') && (
          <>
            {group('My presets', mine.filter(p => m(p.name)).map(pItem), true)}
            {['Plus', 'Shakes', 'Moves', 'Hits', 'Looks'].map(c =>
              group(c, PRESETS.filter(p => p.cat === c && m(`${p.name} ${c}`)).map(pItem)),
            )}
          </>
        )}
        {(everything || tab === 'trans') &&
          [false, true].map(plus =>
            group(
              plus ? 'Plus transitions' : 'Transitions',
              TRANSITIONS.filter(t => !!t.plus === plus && m(`${t.name} transition${plus ? ' plus' : ''}`)).map(t => (
                <Pic
                  key={t.id}
                  id={t.id}
                  name={t.name}
                  plus={t.plus}
                  hint={isHint(hint.use, 'transition', t.id)}
                  use={() => applyTransition(t)}
                />
              )),
            ),
          )}
        {!everything && tab === 'trans' && <p className="note">Double-click one to put it on the cut nearest the playhead.</p>}
        {!everything && tab === 'speed' && (
          <div className="vel">
            <h4>1. Mark the beats</h4>
            <div className="row">
              <button className="b2" onClick={() => findBeats('beats')}>
                <Music2 size={13} />
                Find beats
              </button>
              <button className="b2" onClick={() => findBeats('hits')}>
                <Activity size={13} />
                Find hits
              </button>
            </div>
            <p className="note">
              {beats
                ? `${beats} markers on this timeline. Press M to add your own.`
                : 'Listens to your song and marks every beat on the timeline.'}
            </p>
            <h4>2. Match your clip to them</h4>
            <div className="row">
              <button className="b2 pri" onClick={beatSync}>
                <Zap size={13} />
                Sync speed to beats
              </button>
              <button className="b2" onClick={splitAtBeats}>
                <Scissors size={13} />
                Cut on beats
              </button>
            </div>
            <h4>Speed curves</h4>
            <div className="vg">
              {VELOCITY.map(v => (
                <button key={v.id} className={cx(isHint(hint.use, 'velocity', v.id) && 'lookhere')} onClick={() => applyVelocity(v.pts)}>
                  <Curve pts={v.pts} />
                  {v.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {!everything && tab === 'presets' && (
          <div className="row pad">
            <button
              className="b2"
              onClick={() => {
                const l = selected()[0]
                if (!l?.effects.length) return toast('Select a layer that has effects first')
                set({ dialog: 'savepreset' })
              }}
            >
              Save as preset
            </button>
            <button className="b2" onClick={importPreset}>
              <Upload size={13} />
              Open preset file
            </button>
          </div>
        )}
        {everything &&
          !EFFECTS.some(e => m(`${e.name} ${e.cat} ${e.tags ?? ''}`)) &&
          !PRESETS.some(p => m(`${p.name} ${p.cat}`)) &&
          !TRANSITIONS.some(t => m(`${t.name} transition`)) && <p className="note">Nothing matches “{q}”.</p>}
      </div>
      <Align />
    </div>
  )
}
