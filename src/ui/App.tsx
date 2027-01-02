import { SOLIDS } from '../core/mesh'
import { addModel, addSolid } from '../space/solid'
import { allThree, flatOnes } from '../space/cam'
import { LookGot } from './LookGot'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Anchor,
  Copy as CopyI,
  Hand,
  Minus,
  MousePointer2,
  PenTool,
  Redo2,
  RotateCw,
  Search,
  Shapes,
  Square,
  SquareDashed,
  Type,
  Undo2,
  Video,
  X,
  SlidersHorizontal,
} from 'lucide-react'
import { SHAPES } from '../engine/raster'
import { Btn, cx, drag, MenuHost, popup, type Item } from './bits'
import { Dialogs, Home, Mark } from './Dialogs'
import { Chooser, Mobile, setMode } from '../mobile/Mobile'
import { AccountBtn, CloudUI, MatesBar, NetBadge, openPanel } from '../cloud/Cloud'
import { openTeam, Team } from '../cloud/Team'
import { useNet } from '../cloud/net'
import { Account, openAccount } from '../account/Account'
import { CallUI } from '../account/CallUI'
import { Challenge, openChallenge } from '../community/Challenge'
import { Inbox } from '../community/Inbox'
import { openVersions, Versions } from './Versions'
import { openRecover, Recover } from './Recover'
import { studioFor } from '../studio/start'
import { arrange, commands, mapped, useCustom, type Command } from '../account/custom'
import { BUTTONS } from '../account/buttons'
import { Customize, openCustomize } from '../account/Customize'
import { Bring, openBring } from '../bring/Import'
import { Look, openLook } from '../ideas/Look'
import { AIClips, openAIClips } from '../ai/AI'
import { openTools, Tools as AITools } from '../ai/Tools'
import { Sounds } from '../sounds/Sounds'
import { openSounds } from '../sounds/open'
import { FillSlots, makeTemplate, openTemplates, Templates } from '../templates/Templates'
import { copyStyle } from '../templates/api'
import { Clips, openClips, openSchedule } from '../ai/ClipsTab'
import { saveOpenEdit } from '../ai/posting'
import { openSupport, Support } from '../account/Support'
import { PlusSheet } from '../plus/PlusSheet'
import { usePlus } from '../account/plus'
import { Library, ProjectPanel } from './Panels'
import { confirmLeave, dirty, openProject, saveProject } from './persist'
import { desktop, getData, isPhone, setData } from './platform'
import { preview } from './playback'
import { EffectControls } from './Props'
import {
  applyPreset,
  addEffect,
  addMarker,
  allProps,
  beatSync,
  closeGaps,
  comp,
  copy,
  copyEffects,
  deleteSel,
  duplicate,
  easeKeys,
  editComp,
  fail,
  findBeats,
  fit,
  freeze,
  get,
  importMedia,
  newLayer,
  nudgeOrder,
  paste,
  placeAssets,
  precompose,
  redo,
  seek,
  selected,
  sequence,
  set,
  slideTo,
  split,
  splitAtBeats,
  step,
  toggle3D,
  toggleRemap,
  trim,
  undo,
  useS,
  type Tool,
} from './store'
import { matteItems, Timeline } from './Timeline'
import { setLayerMenu, Viewer } from './Viewer'
import { editLayers } from './store'
import { addMain, useM } from '../mobile/ops'
import { LABELS } from '../core/factory'
import { animated, sourceTime } from '../core/anim'

const PhotoApp = lazy(() => import('../photo/PhotoApp'))
const StudioApp = lazy(() => import('../studio/StudioApp'))
const TOOLS: [Tool, string, any][] = [
  ['select', 'Select (V)', MousePointer2],
  ['hand', 'Hand (H)', Hand],
  ['zoom', 'Zoom (Z)', Search],
  ['rotate', 'Rotate (W)', RotateCw],
  ['camera', 'Camera (C)', Video],
  ['anchor', 'Move anchor (Y)', Anchor],
  ['shape', 'Shape (Q)', Shapes],
  ['pen', 'Pen (G)', PenTool],
  ['mask', 'Draw a mask on the selected layer', SquareDashed],
  ['text', 'Text (Ctrl+T)', Type],
]
const goHome = async () => {
  if (await confirmLeave()) {
    preview.pause()
    set({ view: 'home' })
  }
}
const has = () => get().sel.length > 0
const twirlTo = (m: string) =>
  set(s => {
    const ids = s.sel.length ? s.sel : comp(s).layers.map(l => l.id),
      same = ids.every(i => (s.twirl[i] as any) === m),
      t: any = { ...s.twirl }
    for (const i of ids) t[i] = same ? '' : m
    return { twirl: t }
  })
function jump(d: number) {
  const c = comp(),
    t = get().time,
    ts: number[] = c.markers.map(m => m.t)
  for (const l of get().sel.length ? selected() : c.layers) {
    ts.push(l.in, l.out - 1 / c.fps)
    for (const [, p] of allProps(l)) for (const k of p.k ?? []) ts.push(k.t + l.start)
  }
  const s = ts.sort((a, b) => a - b),
    n = d > 0 ? s.find(x => x > t + 1e-3) : s.reverse().find(x => x < t - 1e-3)
  if (n !== undefined) seek(n)
}
const layerItems = (on = has()): Item[] => {
  const l = selected()[0]
  return [
    { label: 'Split at playhead', key: 'Ctrl+Shift+D', off: !on, run: () => split() },
    { label: 'Duplicate', key: 'Ctrl+D', off: !on, run: duplicate },
    { label: 'Copy', key: 'Ctrl+C', off: !on, run: copy },
    { label: 'Paste', key: 'Ctrl+V', off: !get().clip, run: paste },
    { label: 'Copy effects', off: !l?.effects.length, run: copyEffects },
    '-',
    { label: 'Precompose', key: 'Ctrl+Shift+C', off: !on, run: precompose },
    { label: '3D layer', check: l?.threeD, off: !on, run: toggle3D },
    {
      label: 'Motion blur',
      check: l?.motionBlur,
      off: !on,
      run: () => {
        const v = !l.motionBlur
        editLayers('Motion blur', get().sel, x => {
          x.motionBlur = v
        })
      },
    },
    l && { label: 'Track matte', sub: matteItems(l) },
    { label: 'Fill the frame', key: 'Ctrl+Alt+F', off: !on, run: () => fit(true) },
    { label: 'Fit in the frame', off: !on, run: () => fit(false) },
    '-',
    { label: 'Time remap', key: 'Ctrl+Alt+T', off: !l?.p.speed, check: l?.remapOn, run: () => toggleRemap(l.id) },
    { label: 'Freeze this frame', off: !l?.p.speed, run: freeze },
    { label: 'Sync speed to beats', off: !l?.p.speed, run: beatSync },
    { label: 'Cut on beats', off: !on, run: splitAtBeats },
    '-',
    { label: 'Line up one after another', off: get().sel.length < 2, run: sequence },
    { label: 'Close gaps', off: get().sel.length < 2, run: closeGaps },
    { label: 'Bring forward', key: 'Ctrl+]', off: !on, run: () => nudgeOrder(-1) },
    { label: 'Send back', key: 'Ctrl+[', off: !on, run: () => nudgeOrder(1) },
    {
      label: 'Label',
      off: !on,
      sub: ['Blue', 'Violet', 'Green', 'Yellow', 'Red', 'Pink', 'Purple', 'Gray', 'Brown', 'Leaf'].map((n, i) => ({
        label: n,
        check: l?.color === i,
        run: () =>
          editLayers('Label', get().sel, x => {
            x.color = i % LABELS.length
          }),
      })),
    },
    '-',
    { label: 'Edit sound in the studio…', off: !(l?.asset && get().project.assets[l.asset]?.hasAudio), run: () => void studioFor(l) },
    {
      label: 'Delete',
      key: 'Del',
      off: !on,
      run: () => {
        set({ keys: [], fx: null, mask: null })
        deleteSel()
      },
    },
  ]
}
setLayerMenu(on => [...layerItems(on), '-', { label: 'New', sub: newItems() }])
const newItems = (): Item[] => [
  {
    label: 'Text',
    key: 'Ctrl+T',
    run: () => {
      newLayer('text')
      setTimeout(() => (document.getElementById('textbox') as HTMLTextAreaElement)?.select(), 60)
    },
  },
  { label: 'Solid', key: 'Ctrl+Y', run: () => newLayer('solid') },
  { label: 'Adjustment layer', key: 'Ctrl+Alt+Y', run: () => newLayer('adjust') },
  { label: 'Null', run: () => newLayer('null') },
  { label: 'Camera', run: () => set({ tool: 'camera' }) },
  { label: '3D shape', sub: SOLIDS.map(s => ({ label: s.name, run: () => addSolid(s.kind) })) },
  {
    label: 'Shape',
    sub: SHAPES.filter(s => s !== 'Path').map(k => ({
      label: k,
      run: () => newLayer('shape', { shape: { kind: k }, name: k }, k === 'Line' ? { strokeW: { v: 10 } } : {}),
    })),
  },
]
const MENUS: [string, () => Item[]][] = [
  [
    'File',
    () => [
      { label: 'Home', run: goHome },
      { label: 'Open project file…', key: 'Ctrl+O', run: () => openProject() },
      { label: 'Import a project…', run: () => openBring() },
      { label: 'Recover projects…', run: openRecover },
      '-',
      { label: 'Save', key: 'Ctrl+S', run: () => saveProject() },
      { label: get().lib ? 'Save a copy as a file…' : 'Save as…', key: 'Ctrl+Shift+S', run: () => saveProject(true) },
      '-',
      { label: 'Import media…', key: 'Ctrl+I', run: () => importMedia() },
      { label: 'Export video…', key: 'Ctrl+M', run: () => set({ dialog: 'export' }) },
      {
        label: 'Save to my clips',
        off: !comp().layers.length,
        run: () => {
          if (saveOpenEdit()) openClips()
        },
      },
      '-',
      { label: 'Templates…', run: () => openTemplates() },
      { label: 'Same style, new clips', off: !comp().layers.length, run: () => void copyStyle(get().project).catch(fail) },
      { label: 'Make a template…', run: makeTemplate },
      { label: 'Challenges…', off: !useNet.getState().on, run: openChallenge },
      '-',
      { label: 'Version history…', run: openVersions },
      { label: 'Settings…', key: 'Ctrl+,', run: () => openAccount('settings') },
      { label: 'Switch to Mobile style', run: () => setMode('mobile') },
      desktop && '-',
      desktop && { label: 'Exit', run: () => desktop!.win('close') },
    ],
  ],
  [
    'Edit',
    () => [
      { label: `Undo ${get().past.at(-1)?.label ?? ''}`, key: 'Ctrl+Z', off: !get().past.length, run: undo },
      { label: `Redo ${get().future[0]?.label ?? ''}`, key: 'Ctrl+Shift+Z', off: !get().future.length, run: redo },
      '-',
      { label: 'Copy', key: 'Ctrl+C', off: !has() && !get().keys.length, run: copy },
      { label: 'Paste', key: 'Ctrl+V', off: !get().clip, run: paste },
      { label: 'Duplicate', key: 'Ctrl+D', off: !has(), run: duplicate },
      { label: 'Delete', key: 'Del', off: !has(), run: deleteSel },
      '-',
      { label: 'Select all layers', key: 'Ctrl+A', run: () => set({ sel: comp().layers.map(l => l.id) }) },
    ],
  ],
  [
    'Comp',
    () => [
      { label: 'New comp…', key: 'Ctrl+N', run: () => set({ dialog: 'newcomp' }) },
      { label: 'Comp settings…', key: 'Ctrl+K', run: () => set({ dialog: 'comp' }) },
      '-',
      {
        label: 'Trim comp to work area',
        run: () =>
          editComp('Trim comp', c => {
            const [a, b] = c.work
            for (const l of c.layers) {
              l.start -= a
              l.in -= a
              l.out -= a
            }
            c.markers = c.markers.map(m => ({ ...m, t: m.t - a })).filter(m => m.t >= 0 && m.t < b - a)
            c.dur = b - a
            c.work = [0, c.dur]
          }),
      },
      {
        label: 'Fit comp to layers',
        off: !comp().layers.length,
        run: () =>
          editComp('Fit comp', c => {
            const v = c.layers.filter(l => l.type !== 'adjust' && l.type !== 'camera'),
              e = Math.max(...(v.length ? v : c.layers).map(l => l.out))
            c.dur = Math.max(0.2, e)
            c.work = [0, c.dur]
          }),
      },
    ],
  ],
  [
    '3D',
    () => [
      { label: 'Shapes…', run: () => openTools('space') },
      { label: 'Scenes…', run: () => openTools('scenes') },
      { label: 'Draw your own…', run: () => openTools('draw') },
      { label: 'Add a 3D model…', run: () => void addModel().catch(fail) },
      '-',
      { label: 'Move the camera', key: 'C', run: () => set({ tool: 'camera' }) },
      { label: 'Make everything 3D', off: !flatOnes(comp()).length, run: allThree },
      { label: '3D photo…', run: () => openTools('photo3d') },
    ],
  ],
  ['Layer', () => [{ label: 'New', sub: newItems() }, '-', ...layerItems()]],
  [
    'Animate',
    () => [
      { label: 'Easy ease', key: 'F9', off: !get().keys.length, run: () => easeKeys([0.33, 0, 0.67, 1]) },
      { label: 'Show animated properties', key: 'U', run: () => twirlTo('anim') },
      { label: 'Graph editor', key: 'Shift+F3', check: get().graph, run: () => set(s => ({ graph: !s.graph })) },
      '-',
      { label: 'Find beats in song', run: () => findBeats('beats') },
      { label: 'Find hits in song', run: () => findBeats('hits') },
      { label: 'Add marker', key: 'M', run: () => addMarker() },
    ],
  ],
  [
    'Sound',
    () => [
      {
        label: 'Edit this layer’s sound…',
        key: 'Ctrl+Shift+A',
        off: !(selected()[0]?.asset && get().project.assets[selected()[0].asset!]?.hasAudio),
        run: () => void studioFor(selected()[0]),
      },
      { label: 'Make music for this project…', run: () => void studioFor() },
      '-',
      { label: 'Find a sound…', run: () => openSounds('project') },
      { label: 'Share a sound…', run: () => openSounds('project', { share: true }) },
    ],
  ],
  [
    'AI',
    () => [
      { label: 'AI tools…', run: () => openTools() },
      { label: 'Edit by typing…', key: 'Ctrl+E', run: () => openTools('type') },
      '-',
      { label: 'Face and object tracking…', run: () => openTools('track') },
      { label: 'Edit by words…', run: () => openTools('words') },
      { label: 'Search your clips…', run: () => openTools('find') },
      { label: 'Beat effects…', run: () => openTools('beatfx') },
      { label: 'Sound effects…', run: () => openTools('sfx') },
      { label: 'Voice effects…', run: () => openTools('voice') },
      '-',
      { label: 'Learn from an edit…', run: openLook },
      '-',
      { label: 'Find clips…', run: openAIClips },
      { label: 'Auto captions…', run: () => openTools('captions') },
      { label: 'Song captions…', run: () => openTools('song') },
      { label: 'Cut to the beat…', run: () => openTools('beat') },
      { label: 'Auto velocity…', run: () => openTools('velocity') },
      { label: 'Remove pauses…', run: () => openTools('silence') },
      { label: 'Remove background…', run: () => openTools('cutout') },
      { label: 'Text behind subject…', run: () => openTools('cutout') },
      '-',
      { label: 'My clips…', run: () => openClips() },
      { label: 'Posting schedule…', run: openSchedule },
    ],
  ],
  [
    'Together',
    () => [
      { label: 'Share this project…', off: !useNet.getState().on, run: () => openPanel('share') },
      { label: 'Join a project…', off: !useNet.getState().on, run: () => openPanel('join') },
      { label: 'My lobbies…', off: !useNet.getState().on, run: () => openPanel('rooms') },
      '-',
      { label: 'Chat', run: () => openTeam('chat') },
      { label: 'Notes on the timeline', key: 'Shift+N', run: () => openTeam('notes') },
      { label: 'Split the edit into parts', run: () => openTeam('parts') },
      '-',
      { label: 'Friends…', run: () => openAccount('friends') },
    ],
  ],
  [
    'Help',
    () => [
      { label: 'Keyboard shortcuts', key: 'F1', run: () => set({ dialog: 'keys' }) },
      { label: 'Make it yours…', run: () => openCustomize() },
      usePlus.getState().tips?.open && { label: 'Support EditApp…', run: openSupport },
      { label: 'About EditApp', run: () => set({ dialog: 'about' }) },
    ],
  ],
]
BUTTONS.tools = () => TOOLS.map(([, n, icon]) => ({ id: n.replace(/ \(.*$/, ''), icon }))
const plain = (l: string) => l.replace(/^(Undo|Redo) .*/, '$1').trim()
const flat = (menu: string, l: Item[]): Command[] =>
  l.flatMap(m =>
    !m || m === '-' ? [] : m.sub ? flat(m.label, m.sub) : m.run ? [{ id: plain(m.label), menu, key: m.key, off: m.off, run: m.run }] : [],
  )
commands.list = () => {
  const l = MENUS.flatMap(([n, f]) => flat(n, f()))
  return l.filter((x, i) => l.findIndex(y => y.id === x.id) === i)
}
function MenuBar() {
  const name = useS(s => s.project.name),
    changed = useS(s => s.project !== s.saved),
    past = useS(s => s.past.length),
    fut = useS(s => s.future.length),
    home = useS(s => s.view === 'home')
  const open = (e: React.MouseEvent, f: () => Item[]) => {
    const b = e.currentTarget.getBoundingClientRect()
    popup(f(), b.left, b.bottom + 2, 220)
  }
  return (
    <header className="top">
      <button className="logo" title="Home" onClick={() => !home && goHome()}>
        <Mark s={18} />
      </button>
      {!home && (
        <nav>
          {MENUS.map(([n, f]) => (
            <button
              key={n}
              onClick={e => open(e, f)}
              onPointerEnter={e => {
                if (document.querySelector('.menu')) open(e as any, f)
              }}
            >
              {n}
            </button>
          ))}
        </nav>
      )}
      <span className="drag">{home ? 'EditApp' : `${name}${changed ? ' (not saved)' : ''}`}</span>
      {home ? <NetBadge /> : <MatesBar />}
      {!home && (
        <>
          <Btn title="Undo (Ctrl+Z)" disabled={!past} onClick={undo}>
            <Undo2 size={15} />
          </Btn>
          <Btn title="Redo (Ctrl+Shift+Z)" disabled={!fut} onClick={redo}>
            <Redo2 size={15} />
          </Btn>
          <button className="b2 pri" onClick={() => set({ dialog: 'export' })}>
            Export
          </button>
        </>
      )}
      <AccountBtn />
      {desktop && (
        <span className="wc">
          <Btn title="Minimize" onClick={() => desktop!.win('min')}>
            <Minus size={14} />
          </Btn>
          <Btn title="Maximize" onClick={() => desktop!.win('max')}>
            <Square size={11} />
          </Btn>
          <Btn className="cls" title="Close" onClick={() => desktop!.win('close')}>
            <X size={15} />
          </Btn>
        </span>
      )}
    </header>
  )
}
function Tools() {
  const tool = useS(s => s.tool),
    kind = useS(s => s.shape),
    own = useCustom()
  return (
    <div className="tools" role="toolbar" aria-label="Tools">
      {arrange('tools', TOOLS, x => x[1].replace(/ \(.*$/, ''), own).map(([t, n, I]) => (
        <Btn
          key={t}
          title={n}
          on={tool === t}
          onClick={e => {
            set({ tool: t })
            if (t === 'shape') {
              const b = e.currentTarget.getBoundingClientRect()
              popup(
                SHAPES.filter(s => s !== 'Path').map(s => ({ label: s, check: s === kind, run: () => set({ shape: s, tool: 'shape' }) })),
                b.right + 6,
                b.top,
              )
            }
          }}
        >
          <I size={16} />
        </Btn>
      ))}
      {own.extra.length > 0 && <hr />}
      {own.extra.map(id => (
        <Btn
          key={id}
          title={id}
          className="xb"
          onClick={() => {
            const c = commands.list().find(x => x.id === id)
            if (c && !c.off) c.run()
          }}
        >
          {id
            .split(/\s+/)
            .filter(w => /^[A-Za-z0-9]/.test(w))
            .slice(0, 2)
            .map(w => w[0].toUpperCase())
            .join('') || '•'}
        </Btn>
      ))}
      <Btn title="Change these buttons" onClick={() => openCustomize()}>
        <SlidersHorizontal size={14} />
      </Btn>
    </div>
  )
}
function keydown(e: KeyboardEvent) {
  const s = get(),
    el = e.target as HTMLElement,
    mob = s.mode === 'mobile'
  if (
    s.view !== 'edit' ||
    s.dialog ||
    document.querySelector('.veil,.c-veil') ||
    (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) &&
      (el as HTMLInputElement).type !== 'range' &&
      (el as HTMLInputElement).type !== 'checkbox')
  )
    return
  if (mob && !/^(Space|KeyZ|KeyS|KeyC|KeyV|KeyD|Delete|Backspace|Home|End|Page.*|Escape|KeyM)$/.test(e.code)) return
  const k = e.key.toLowerCase(),
    c = e.ctrlKey || e.metaKey,
    sh = e.shiftKey,
    a = e.altKey,
    code = e.code
  const run = (f: () => unknown) => {
    e.preventDefault()
    f()
  }
  if (!mob) {
    const m = mapped(e)
    if (m === 'off') return void e.preventDefault()
    if (m)
      return run(() => {
        if (!m.off) m.run()
      })
  }
  if (code === 'Space') {
    e.preventDefault()
    if (!e.repeat) {
      document.body.dataset.space = '1'
      spaceUsed = false
    }
    return
  }
  if (c && k === 'z') return run(sh ? redo : undo)
  if (c && k === 'y' && !a) return run(() => newLayer('solid'))
  if (c && a && k === 'y') return run(() => newLayer('adjust'))
  if (c && k === ',') return run(() => openAccount('settings'))
  if (c && k === 's') return run(() => saveProject(sh))
  if (c && k === 'o') return run(() => openProject())
  if (c && k === 'i') return run(() => importMedia())
  if (c && k === 'e' && useNet.getState().on) return run(() => openTools('type'))
  if (c && k === 'm') return run(() => (mob ? useM.setState({ sheet: { n: 'export' } }) : set({ dialog: 'export' })))
  if (c && k === 'n') return run(() => set({ dialog: 'newcomp' }))
  if (c && k === 'k') return run(() => set({ dialog: 'comp' }))
  if (c && sh && k === 'a')
    return run(() => {
      const l = selected()[0]
      if (l?.asset && s.project.assets[l.asset]?.hasAudio) void studioFor(l)
    })
  if (c && sh && k === 'd') return run(() => split())
  if (c && k === 'd') return run(duplicate)
  if (c && sh && k === 'c') return run(precompose)
  if (c && k === 'c') return run(copy)
  if (c && k === 'x')
    return run(() => {
      copy()
      deleteSel()
    })
  if (c && k === 'v') return run(paste)
  if (c && k === 'a') return run(() => set({ sel: comp().layers.map(l => l.id) }))
  if (c && a && k === 'f') return run(() => fit(true))
  if (c && k === 'f') return run(() => (document.getElementById('fxsearch') as HTMLInputElement)?.focus())
  if (c && a && k === 't')
    return run(() => {
      const l = selected()[0]
      if (l?.p.speed) toggleRemap(l.id)
    })
  if (c && k === 't') return run(() => set({ tool: 'text' }))
  if (c && code === 'BracketRight') return run(() => nudgeOrder(-1))
  if (c && code === 'BracketLeft') return run(() => nudgeOrder(1))
  if (a && code === 'BracketLeft') return run(() => trim('in'))
  if (a && code === 'BracketRight') return run(() => trim('out'))
  if (code === 'BracketLeft') return run(() => slideTo('in'))
  if (code === 'BracketRight') return run(() => slideTo('out'))
  if (k === 'f9') return run(() => easeKeys(sh ? 'in' : c ? 'out' : [0.33, 0, 0.67, 1]))
  if (k === 'f3' && sh) return run(() => set(x => ({ graph: !x.graph })))
  if (k === 'f1') return run(() => set({ dialog: 'keys' }))
  if (k === 'delete' || k === 'backspace') return run(deleteSel)
  if (k === 'pageup') return run(() => step(sh ? -10 : -1))
  if (k === 'pagedown') return run(() => step(sh ? 10 : 1))
  if (k === 'home') return run(() => seek(0))
  if (k === 'end') return run(() => seek(comp().dur))
  if (k === 'escape') return run(() => set({ tool: 'select', keys: [], fx: null, mask: null }))
  if (k.startsWith('arrow')) {
    const d = sh ? 10 : 1,
      x = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0,
      y = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0,
      t = s.time
    return run(() => {
      for (const l of selected())
        if (l.p.pos) {
          const v = l.p.pos,
            now = animated(v) ? null : (v.v as number[])
          if (now)
            editLayers(
              'Nudge',
              [l.id],
              q => {
                q.p.pos = { v: [now[0] + x, now[1] + y, now[2] ?? 0] }
              },
              'nudge' + l.id,
            )
          else void t
        }
    })
  }
  if (c || a || mob) return
  if (sh && k === 'n') return run(() => openTeam('notes'))
  const tool = ({ v: 'select', h: 'hand', z: 'zoom', w: 'rotate', y: 'anchor', q: 'shape', g: 'pen', c: 'camera' } as Record<string, Tool>)[
    k
  ]
  if (tool) return run(() => set({ tool }))
  const pr = ({ p: 'pos', s: 'scale', r: 'rot,rotX,rotY', t: 'opacity', a: 'anchor', l: 'volume' } as Record<string, string>)[k]
  if (pr) return run(() => twirlTo('p:' + pr))
  if (k === 'u') return run(() => twirlTo('anim'))
  if (k === 'j') return run(() => jump(-1))
  if (k === 'k') return run(() => jump(1))
  if (k === 'm') return run(() => addMarker())
  if (k === 'b')
    return run(() =>
      editComp('Work area', q => {
        q.work[0] = Math.min(s.time, q.work[1] - 0.1)
      }),
    )
  if (k === 'n')
    return run(() =>
      editComp('Work area', q => {
        q.work[1] = Math.max(s.time + 1 / q.fps, q.work[0] + 0.1)
      }),
    )
}
let spaceUsed = false
function keyup(e: KeyboardEvent) {
  if (e.code === 'Space' && document.body.dataset.space) {
    delete document.body.dataset.space
    if (!spaceUsed) preview.toggle()
  }
}

/** Everything that floats over the editor, the same in both layouts. */
function Over() {
  const toasts = useS(s => s.toasts)
  return (
    <>
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={cx('toast', t.bad && 'bad')}>
            {t.text}
            {t.act && (
              <button
                onClick={() => {
                  set(s => ({ toasts: s.toasts.filter(x => x.id !== t.id) }))
                  t.act!.run()
                }}
              >
                {t.act.label}
              </button>
            )}
          </div>
        ))}
      </div>
      <Dialogs />
      <MenuHost />
      <Look />
      <Team />
      <AIClips />
      <Clips onFind={openAIClips} />
      <AITools />
      <Challenge />
      <Inbox />
      <Versions />
      <Recover />
      <Bring />
      <Customize />
      <Account />
      <Support />
      <Templates />
      <FillSlots />
      <Sounds />
      <LookGot />
      <PlusSheet />
      <CloudUI />
      <CallUI />
    </>
  )
}

export function App() {
  const mode = useS(s => s.mode),
    ready = useS(s => s.booted),
    view = useS(s => s.view),
    tab = useS(s => s.tab),
    busy = useS(s => s.busy),
    [lay, setLay] = useState({ l: 330, r: 290, b: 330 }),
    first = useRef(true),
    [over, setOver] = useState(false)
  useEffect(() => {
    addEventListener('keydown', keydown)
    addEventListener('keyup', keyup)
    const pd = () => {
      if (document.body.dataset.space) spaceUsed = true
    }
    addEventListener('pointerdown', pd, true)
    return () => {
      removeEventListener('keydown', keydown)
      removeEventListener('keyup', keyup)
      removeEventListener('pointerdown', pd, true)
    }
  }, [])
  useEffect(() => {
    void getData('layout', lay).then(v => setLay({ ...lay, ...v }))
    desktop?.onClose(async () => {
      if (get().view === 'photo') await import('../photo/io/keep').then(k => k.flush()).catch(console.warn)
      if (get().view === 'studio') await import('../studio/keep').then(k => k.flush()).catch(console.warn)
      if (await confirmLeave()) desktop!.reallyClose()
    })
    desktop?.onOpen(p => void openProject(p))
    const bu = (e: BeforeUnloadEvent) => {
      if (!desktop && dirty()) e.preventDefault()
    }
    addEventListener('beforeunload', bu)
    return () => removeEventListener('beforeunload', bu)
  }, [])
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    void setData('layout', lay)
  }, [lay])
  // the pro layout needs room, so phones show it zoomed out like a desktop page
  useEffect(() => {
    const m = document.querySelector('meta[name=viewport]')
    m?.setAttribute(
      'content',
      isPhone && mode === 'pro'
        ? 'width=1180, viewport-fit=cover'
        : 'width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1',
    )
  }, [mode])
  if (!ready) return <div className="app" />
  if (view === 'photo')
    return (
      <div className={cx('app', mode !== 'pro' && 'mob')}>
        <Suspense
          fallback={
            <div className="busy" role="status">
              <i />
              Opening
            </div>
          }
        >
          <PhotoApp />
        </Suspense>
        {busy && (
          <div className="busy" role="status">
            <i />
            {busy}
          </div>
        )}
        <Over />
      </div>
    )
  if (view === 'studio')
    return (
      <div className={cx('app', mode !== 'pro' && 'mob')}>
        <Suspense
          fallback={
            <div className="busy" role="status">
              <i />
              Opening
            </div>
          }
        >
          <StudioApp />
        </Suspense>
        {busy && (
          <div className="busy" role="status">
            <i />
            {busy}
          </div>
        )}
        <Over />
      </div>
    )
  if (mode !== 'pro')
    return (
      <div
        className="app mob"
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault()
          if (view === 'edit' && e.dataTransfer.files.length)
            void importMedia([...e.dataTransfer.files]).then(ids => ids?.length && addMain(ids))
        }}
      >
        {desktop && (
          <header className="top">
            <Mark s={18} />
            <span className="drag">EditApp</span>
            <span className="wc">
              <Btn title="Minimize" onClick={() => desktop!.win('min')}>
                <Minus size={14} />
              </Btn>
              <Btn title="Maximize" onClick={() => desktop!.win('max')}>
                <Square size={11} />
              </Btn>
              <Btn className="cls" title="Close" onClick={() => desktop!.win('close')}>
                <X size={15} />
              </Btn>
            </span>
          </header>
        )}
        {mode ? <Mobile /> : <Chooser />}
        {busy && (
          <div className="busy" role="status">
            <i />
            {busy}
          </div>
        )}
        <Over />
      </div>
    )
  const size = (k: 'l' | 'r' | 'b', sg: number) => (e: React.PointerEvent) => {
    const s = lay[k]
    drag(
      e,
      (dx, dy) => {
        const lim = k === 'b' ? innerHeight - 330 : innerWidth / 2.6
        setLay(v => ({ ...v, [k]: Math.max(k === 'b' ? 160 : 230, Math.min(lim, s + sg * (k === 'b' ? dy : dx))) }))
      },
      undefined,
      k === 'b' ? 'ns-resize' : 'ew-resize',
    )
  }
  return (
    <div
      className="app"
      onDragOver={e => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files') && view === 'edit') setOver(true)
      }}
      onDragLeave={e => {
        if (!e.relatedTarget) setOver(false)
      }}
      onDropCapture={() => setOver(false)}
      onDrop={e => {
        e.preventDefault()
        if (view === 'edit' && e.dataTransfer.files.length) void importMedia([...e.dataTransfer.files])
      }}
    >
      <MenuBar />
      {view === 'home' ? (
        <Home />
      ) : (
        <div className="work-area" style={{ gridTemplateRows: `minmax(170px,1fr) 5px ${lay.b}px` }}>
          <div className="upper" style={{ gridTemplateColumns: `42px ${lay.l}px 5px minmax(260px,1fr) 5px ${lay.r}px` }}>
            <Tools />
            <aside className="panel">
              <div className="tabs" role="tablist">
                <button role="tab" aria-selected={tab === 'project'} onClick={() => set({ tab: 'project' })}>
                  Project
                </button>
                <button role="tab" aria-selected={tab === 'fx'} onClick={() => set({ tab: 'fx' })}>
                  Layer controls
                </button>
              </div>
              <div
                className="pbody"
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  const f = e.dataTransfer.getData('ea/newfx'),
                    p = e.dataTransfer.getData('ea/preset')
                  if (f) addEffect(f)
                  if (p)
                    void import('../core/presets').then(m => {
                      const q = [...m.PRESETS, ...get().userPresets].find(x => x.id === p)
                      if (q) applyPreset(q)
                    })
                }}
              >
                {tab === 'project' ? <ProjectPanel /> : <EffectControls />}
              </div>
            </aside>
            <i className="split" onPointerDown={size('l', 1)} />
            <Viewer />
            <i className="split" onPointerDown={size('r', -1)} />
            <aside className="panel">
              <Library />
            </aside>
          </div>
          <i className="split h" onPointerDown={size('b', -1)} />
          <Timeline />
        </div>
      )}
      {over && <div className="dropveil">Drop to import</div>}
      {busy && (
        <div className="busy" role="status">
          <i />
          {busy}
        </div>
      )}
      <Over />
    </div>
  )
}
void placeAssets
void CopyI
void sourceTime
