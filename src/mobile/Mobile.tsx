import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  AudioLines,
  Blend,
  Box,
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronsLeft,
  Columns2,
  Contrast,
  Copy,
  Diamond,
  Ellipsis,
  Expand,
  Film,
  Frame,
  GraduationCap,
  Heading,
  Image as ImageIcon,
  Images,
  Layers,
  Layers2,
  MessageCircle,
  MicVocal,
  Move,
  Music2,
  Palette,
  Pause,
  Pencil,
  Play,
  Redo2,
  Replace,
  Rewind,
  ScanFace,
  Scissors,
  Shapes,
  Shrink,
  SlidersHorizontal,
  SlidersVertical,
  Smile,
  Snowflake,
  Sparkles,
  SquareDashed,
  Trash2,
  Type,
  Undo2,
  Video,
  Volume2,
  WandSparkles,
  X,
  Gauge,
  Zap,
  Search,
  Clapperboard,
  FileBox,
  Move3d,
} from 'lucide-react'
import { openSounds } from '../sounds/open'
import type { Layer } from '../core/types'
import { cx, popup } from '../ui/bits'
import { Mark } from '../ui/Dialogs'
import { flush } from '../ui/library'
import { openVersions } from '../ui/Versions'
import { saveProject } from '../ui/persist'
import { isNative, setData } from '../ui/platform'
import { preview, useTime } from '../ui/playback'
import { change, setting } from '../account/settings'
import { comp, deleteSel, editLayers, edit, findBeats, get, redo, set, split, toast, undo, useS } from '../ui/store'
import {
  close,
  detach,
  dup,
  freezeHere,
  keyHere,
  mains,
  open,
  pick,
  replaceClip,
  reverse,
  toggleKey,
  toTrack,
  useM,
  type Menu,
} from './ops'
import { Ask, useAsk } from './ask'
import { studioFor } from '../studio/start'
import { arrange, useCustom } from '../account/custom'
import { BUTTONS } from '../account/buttons'
import { openCustomize } from '../account/Customize'
import { Home } from './Home'
import { HEIGHTS, QUALITY, RATES, useOut } from './out'
import { Sheets, Steps } from './Sheets'
import { Stage } from './Stage'
import { Track } from './Track'
import './mobile.css'
import { MatesBar, openPanel } from '../cloud/Cloud'
import { useNet } from '../cloud/net'
import { openTeam, useTeam } from '../cloud/Team'
import { openTalk, usePals } from '../cloud/friends'
import { closeAccount, openAccount, useAccount } from '../account/Account'
import { openAIClips } from '../ai/AI'
import { openClips, openSchedule } from '../ai/ClipsTab'
import { saveOpenEdit } from '../ai/posting'
import { openTools } from '../ai/Tools'
import { openLook, useLook } from '../ideas/Look'
import { makeTemplate, openTemplates } from '../templates/Templates'
import { addModel, makeSolid } from '../space/solid'
import { allThree, flatOnes } from '../space/cam'

export const setMode = async (mode: 'mobile' | 'pro') => {
  preview.pause()
  await flush()
  useM.setState({ sheet: null, menu: '' })
  set({ mode, sel: get().sel.slice(0, 1), keys: [], fx: null, mask: null, tool: 'select', scroll: 0 })
  await setData('mode', mode)
}

/** First run: which editor do you want? */
export function Chooser() {
  return (
    <main className="m-choose">
      <Mark s={48} />
      <h1>How do you want to edit?</h1>
      <div className="opts">
        <button onClick={() => setMode('mobile')}>
          <svg viewBox="0 0 120 150" aria-hidden="true">
            <rect x="28" y="4" width="64" height="142" rx="11" />
            <rect className="f" x="36" y="16" width="48" height="58" rx="4" />
            <path d="M36 88H64M68 88H84" className="a" />
            <path d="M36 99H58" className="b" />
            <path d="M50 109H80" className="c" />
            <path d="M60 80V116" className="p" />
            <path d="M39 131H45M52 131H58M65 131H71M78 131H84" />
          </svg>
          <b>Mobile style</b>
          <span>Big buttons and simple panels. Good for phones and quick edits.</span>
        </button>
        <button onClick={() => setMode('pro')}>
          <svg viewBox="0 0 190 150" aria-hidden="true">
            <rect x="6" y="18" width="178" height="116" rx="7" />
            <path d="M54 18V82M140 18V82M6 82H184" />
            <rect className="f" x="72" y="30" width="50" height="40" rx="3" />
            <path d="M66 95H120M100 95H100" className="a" />
            <path d="M84 107H160" className="b" />
            <path d="M66 119H110" className="c" />
            <path d="M96 86V130" className="p" />
            <path d="M14 95H44M14 107H40M14 119H46M14 32H40M14 44H46M148 32H176M148 44H170" />
          </svg>
          <b>Pro style</b>
          <span>Layers, panels, a graph editor and keyboard shortcuts. Best on a computer or tablet.</span>
        </button>
      </div>
      <p>Both open the same projects, and you can switch any time from the menu.</p>
    </main>
  )
}

/** 5.8 s is 00:05.8, with the tenths smaller. */
const Clock = ({ t }: { t: number }) => {
  const n = Math.floor(t * 10 + 1e-6) / 10
  return (
    <>
      {String(Math.floor(n / 60)).padStart(2, '0')}:{String(Math.floor(n % 60)).padStart(2, '0')}
      <small>.{Math.round(n * 10) % 10}</small>
    </>
  )
}

interface Tool {
  n: string
  I: any
  run: () => void
  on?: boolean
  del?: boolean
}
const tool = (n: string, I: any, run: () => void, o: Partial<Tool> = {}): Tool => ({ n, I, run, ...o }),
  sheet = (n: string, o?: { a?: string }) => () => open(n, o),
  into = (menu: Menu) => () => useM.setState({ menu })
/** What's behind the big four. Each has its own row of tools, with a way back. */
const MENUS: Record<Exclude<Menu, ''>, () => Tool[]> = {
  audio: () => [
    tool('Studio', SlidersVertical, () => void studioFor()),
    tool('Songs', Music2, sheet('sound')),
    tool('Find sounds', Search, () => openSounds('project')),
    tool('From a video', Film, () => void pick('sound', 'video/*')),
    tool('Sound effects', Volume2, () => openTools('sfx')),
    tool('Voices', MicVocal, () => openTools('voice')),
    tool('Find beats', AudioLines, () => void findBeats('beats')),
    tool('Lyric video', Type, () => openTools('lyrics')),
  ],
  text: () => [
    tool('Add text', Type, sheet('newtext')),
    tool('Text looks', Sparkles, sheet('newtext', { a: 'looks' })),
    tool('Captions', Captions, () => openTools('captions')),
    tool('Song captions', MicVocal, () => openTools('song')),
    tool('Opening line', Heading, () => openTools('hook')),
    tool('Emojis', Smile, () => openTools('moments')),
  ],
  effects: () => [
    tool('Video effects', Sparkles, sheet('effects')),
    tool('On the beat', Zap, () => openTools('beatfx')),
    tool('Follow a face', ScanFace, () => openTools('track')),
    tool('3D photo', Box, () => openTools('photo3d')),
  ],
  '3d': () => [
    tool('Shapes', Box, () => openTools('space')),
    tool('Scenes', Clapperboard, () => openTools('scenes')),
    tool('Camera', Video, sheet('cam')),
    tool('Draw your own', Pencil, () => openTools('draw')),
    tool('Add model', FileBox, () => void addModel().then(l => l && open('solid'))),
    tool('Clips to 3D', Move3d, () => (flatOnes(comp()).length ? allThree() : toast('Everything is 3D already'))),
    tool('3D photo', ImageIcon, () => openTools('photo3d')),
  ],
  overlay: () => [
    tool('Add overlay', Images, () => void pick('overlay')),
    tool('Shapes', Shapes, sheet('shapes')),
    tool('Split screen', Columns2, () => openTools('duet')),
    tool('Comment card', MessageCircle, () => openTools('comment')),
    tool('Follow a face', ScanFace, () => openTools('track')),
  ],
}
const ROOT = (): Tool[] => [
  tool('Edit', Scissors, () => {
    const c = comp(),
      t = get().time,
      m = mains(c).find(x => t >= x.in && t < x.out) ?? c.layers.find(x => x.type !== 'camera' && t >= x.in && t < x.out)
    m ? set({ sel: [m.id] }) : toast('Add a clip first')
  }),
  tool('Audio', Music2, into('audio')),
  tool('Text', Type, into('text')),
  tool('Effects', Sparkles, into('effects')),
  tool('Overlay', Layers2, into('overlay')),
  tool('3D', Box, into('3d')),
  tool('Captions', Captions, () => openTools('captions')),
  tool('AI tools', WandSparkles, () => openTools()),
  tool('Filters', Palette, sheet('filters')),
  tool('Adjust', SlidersHorizontal, sheet('adjust')),
  tool('Format', Frame, sheet('format')),
  tool('Camera', Video, sheet('cam')),
  tool('Learn', GraduationCap, openLook),
]
/** What can be done to the selected clip, the everyday ones first. */
function forClip(l: Layer): Tool[] {
  const clip = l.type === 'video' || l.type === 'comp',
    pic = clip || l.type === 'image'
  const del = tool(
      'Delete',
      Trash2,
      () => {
        set({ keys: [], fx: null, mask: null })
        deleteSel()
      },
      { del: true },
    ),
    cut = tool('Split', Scissors, () => {
      if (!split()) toast('Move the playhead inside the clip')
    }),
    cp = tool('Copy', Copy, dup),
    speed = tool('Speed', Gauge, sheet('speed')),
    vol = tool('Volume', Volume2, sheet('volume'))
  const studio = tool('Edit sound', SlidersVertical, () => void studioFor(l))
  if (l.type === 'audio') return [cut, studio, vol, speed, tool('Beats', Activity, sheet('speed', { a: 'beat' })), del, cp]
  if (l.type === 'camera')
    return [
      tool('Move', Video, sheet('cam')),
      tool('Numbers', SlidersHorizontal, sheet('transform')),
      tool('Curve', Activity, sheet('curve')),
      del,
    ]
  if (l.type === 'adjust')
    return [
      tool('Edit effect', SlidersHorizontal, sheet('fxlist')),
      tool('Add effect', Sparkles, sheet('effects')),
      cut,
      tool('Strength', Blend, sheet('blend')),
      del,
      cp,
    ]
  return [
    cut,
    ...(l.type === 'text'
      ? [
          tool('Edit text', Pencil, sheet('text')),
          tool('Looks', Sparkles, sheet('text', { a: 'looks' })),
          tool('Animation', Play, sheet('anim')),
        ]
      : l.type === 'shape'
        ? [
            tool('Edit shape', Pencil, sheet('shape')),
            tool('Make solid', Box, () => makeSolid(l) && open('solid')),
            tool('Animation', Play, sheet('anim')),
          ]
        : l.type === 'mesh'
          ? [tool('Edit 3D', Box, sheet('solid')), tool('Camera', Video, sheet('cam'))]
          : []),
    ...(clip ? [speed, vol] : []),
    ...(pic ? [tool('Animation', Play, sheet('anim'))] : []),
    tool('Effects', WandSparkles, sheet('effects')),
    tool('Filters', Palette, sheet('filters')),
    tool('Adjust', SlidersHorizontal, sheet('adjust')),
    del,
    tool('Move', Move, sheet('transform')),
    ...(pic ? [tool('Cut out', WandSparkles, () => openTools('cutout')), tool('Replace', Replace, () => void replaceClip())] : []),
    ...(l.type === 'mesh' ? [] : [tool('Mask', SquareDashed, sheet('mask'))]),
    tool('Blend', Blend, sheet('blend')),
    ...(pic ? [tool('Green screen', Contrast, sheet('chroma'))] : []),
    ...(l.type === 'video' ? [studio] : []),
    ...(clip ? [tool('Reverse', Rewind, reverse), tool('Freeze', Snowflake, () => freezeHere()), tool('Get sound', Music2, detach)] : []),
    tool('Curve', Activity, sheet('curve')),
    ...(l.type === 'mesh'
      ? []
      : [
          tool(
            '3D',
            Box,
            () => {
              editLayers('3D', [l.id], x => {
                x.threeD = !x.threeD
              })
              toast(l.threeD ? '3D off' : '3D on. Use Move to tilt it.')
            },
            { on: l.threeD },
          ),
        ]),
    ...(l.main
      ? [tool('To overlay', Layers2, () => toTrack(false))]
      : [tool('Order', Layers, sheet('order')), ...(pic ? [tool('To main', ImageIcon, () => toTrack(true))] : [])]),
    cp,
  ]
}
BUTTONS.phone = () => ROOT().map(t => ({ id: t.n, icon: t.I }))
BUTTONS.clip = () =>
  forClip({ type: 'video' } as Layer)
    .filter(t => !t.del)
    .map(t => ({ id: t.n, icon: t.I }))
function Toolbar() {
  const l = useS(s => s.project.comps[s.comp].layers.find(l => l.id === s.sel[0])),
    menu = useM(m => m.menu),
    ref = useRef<HTMLDivElement>(null),
    cz = useCustom(),
    list = l
      ? arrange('clip', forClip(l), t => t.n, cz)
      : menu
        ? MENUS[menu]()
        : [...arrange('phone', ROOT(), t => t.n, cz), tool('Customize', SlidersHorizontal, () => openCustomize())],
    at = l ? l.id : menu
  useEffect(() => {
    ref.current?.scrollTo({ left: 0 })
  }, [at, l?.type])
  const back = () => (l ? set({ sel: [], keys: [] }) : useM.setState({ menu: '' }))
  return (
    <nav className={cx('m-tools', at && 'in')} aria-label="Tools" key={l ? 'clip' : menu}>
      {at && (
        <button className="bk" aria-label="Back" onClick={back}>
          {l ? <ChevronsLeft size={20} /> : <ChevronLeft size={20} />}
        </button>
      )}
      <div ref={ref}>
        {list.map(({ n, I, run, on, del }) => (
          <button key={n} className={cx(on && 'on', del && 'del')} onClick={run}>
            <I size={21} strokeWidth={1.8} />
            <span>{n}</span>
          </button>
        ))}
      </div>
    </nav>
  )
}
function Transport() {
  const t = useTime(),
    c = useS(s => s.project.comps[s.comp]),
    playing = useS(s => s.playing),
    past = useS(s => s.past.length),
    fut = useS(s => s.future.length),
    l = useS(s => s.project.comps[s.comp].layers.find(l => l.id === s.sel[0])),
    full = useM(m => m.full),
    on = !!l && keyHere(l, t)
  return (
    <div className="m-tr">
      <span className="tm">
        <Clock t={t} />
        <i>
          / <Clock t={c.dur} />
        </i>
      </span>
      <button
        className="play"
        aria-label={playing ? 'Pause' : 'Play'}
        onClick={() => {
          if (!playing && t >= c.dur - 1.6 / c.fps) set({ time: 0 })
          preview.toggle()
        }}
      >
        {playing ? <Pause size={25} fill="currentColor" strokeWidth={1.5} /> : <Play size={25} fill="currentColor" strokeWidth={1.5} />}
      </button>
      <span className="rt">
        {l && (
          <button className={cx(on && 'on')} aria-label={on ? 'Remove keyframe' : 'Add keyframe'} onClick={toggleKey}>
            <Diamond size={18} fill={on ? 'currentColor' : 'none'} />
          </button>
        )}
        <button aria-label="Undo" disabled={!past} onClick={undo}>
          <Undo2 size={19} />
        </button>
        <button aria-label="Redo" disabled={!fut} onClick={redo}>
          <Redo2 size={19} />
        </button>
        <button aria-label={full ? 'Leave full screen' : 'Full screen'} onClick={() => useM.setState({ full: !full })}>
          {full ? <Shrink size={18} /> : <Expand size={18} />}
        </button>
      </span>
    </div>
  )
}
/** Resolution, frame rate and quality, dropped down from the pill at the top. */
function OutMenu({ shut }: { shut: () => void }) {
  const o = useOut()
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        shut()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [])
  return (
    <div
      className="m-outv"
      onClick={e => {
        if (e.target === e.currentTarget) shut()
      }}
    >
      <section className="m-out" role="dialog" aria-label="How your video comes out">
        <h3>
          Resolution
          <small>
            {o.W} × {o.H}
          </small>
        </h3>
        <Steps label="Resolution" v={o.h} items={HEIGHTS.map(h => [h, `${h}p`])} on={h => o.put({ h })} />
        <h3>
          Frame rate<small>{o.fps < 30 ? 'Like a film' : o.fps > 30 ? 'The smoothest' : 'Right for most videos'}</small>
        </h3>
        <Steps label="Frame rate" v={o.fps} items={RATES.map(f => [f, String(f)])} on={fps => o.put({ fps })} />
        <h3>Quality</h3>
        <Steps label="Quality" v={o.q} items={QUALITY.map((n, i) => [i, n])} on={q => o.put({ q })} />
        <p>About {o.mb} MB</p>
      </section>
    </div>
  )
}
function Editor() {
  const [out, setOut] = useState(false),
    o = useOut(),
    photo = !!o.c.photo,
    sheet = useM(m => m.sheet),
    full = useM(m => m.full),
    name = useS(s => s.project.name),
    snap = useS(s => s.snap),
    quality = useS(s => s.quality),
    blur = useS(s => s.blur),
    on = useNet(s => s.on),
    solo =
      !!sheet &&
      ['transform', 'curve', 'fx', 'volume', 'mask', 'blend', 'speed', 'shape', 'chroma', 'anim', 'cam', 'solid'].includes(sheet.n)
  const rename = () =>
    useAsk.setState({
      q: {
        title: 'Rename project',
        value: name,
        ok: 'Rename',
        run: n =>
          edit('Rename', p => {
            p.name = n
          }),
      },
    })
  const more = (e: React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect()
    popup(
      [
        { label: 'Rename', run: rename },
        { label: 'Format', run: () => open('format') },
        '-',
        { label: 'AI tools…', run: () => openTools() },
        { label: 'Learn from an edit…', run: openLook },
        { label: 'Templates…', run: () => openTemplates() },
        { label: 'Make a template…', run: makeTemplate },
        { label: 'Find clips with AI…', run: openAIClips },
        {
          label: 'Save to my clips',
          off: !comp().layers.length,
          run: () => {
            if (saveOpenEdit()) openClips()
          },
        },
        { label: 'My clips…', run: () => openClips() },
        { label: 'Posting schedule…', run: openSchedule },
        '-',
        { label: 'Share this project…', off: !on, run: () => openPanel('share') },
        { label: 'Join a project…', off: !on, run: () => openPanel('join') },
        { label: 'Notes and parts…', run: () => openTeam('notes') },
        { label: 'Version history…', run: openVersions },
        '-',
        { label: 'Snap to beats and edges', check: snap, run: () => set({ snap: !snap }) },
        { label: 'Motion blur in preview', check: blur, run: () => set({ blur: !blur }) },
        {
          label: 'Preview quality',
          sub: (
            [
              [0, 'Auto'],
              [0.5, 'High'],
              [0.33, 'Medium'],
              [0.25, 'Fast'],
            ] as [number, string][]
          ).map(([q, n]) => ({
            label: n,
            check: q ? !setting('ease') && quality === q : setting('ease'),
            run: () => {
              change({ ease: !q })
              preview.fresh()
              set({ quality: q || 0.33 })
            },
          })),
        },
        '-',
        !isNative && { label: 'Save project file…', run: () => saveProject(true) },
        { label: 'Settings…', run: () => openAccount('settings') },
        { label: 'Switch to Pro style', run: () => setMode('pro') },
      ],
      b.right - 220,
      b.bottom + 2,
      220,
    )
  }
  const home = async () => {
    preview.pause()
    close()
    await flush()
    set({ view: 'home', sel: [] })
    useM.setState({ full: false, menu: '' })
  }
  return (
    <div className={cx('m-ed', full && 'full', !!sheet && 'has', solo && 'one')}>
      <header className="m-top">
        <button aria-label="Close project" onClick={home}>
          <X size={22} />
        </button>
        <button className="nm" onClick={rename} aria-label={`${name}, rename`}>
          {name}
        </button>
        <MatesBar small />
        <button aria-label="More" onClick={more}>
          <Ellipsis size={20} />
        </button>
        {!photo && (
          <button className="res" aria-expanded={out} aria-label={`Comes out in ${o.h}p`} onClick={() => setOut(!out)}>
            {o.h}p<ChevronDown size={14} />
          </button>
        )}
        <button
          className="ex"
          onClick={() => {
            preview.pause()
            setOut(false)
            open('export')
          }}
        >
          Export
        </button>
      </header>
      {out && <OutMenu shut={() => setOut(false)} />}
      <Stage />
      {sheet?.n !== 'export' && <Transport />}
      {!full && (
        <div className="m-low">
          {sheet?.n !== 'export' && (!sheet || solo || sheet.n === 'transition' || sheet.n === 'cover') && <Track solo={solo} />}
          {sheet ? <Sheets /> : <Toolbar />}
        </div>
      )}
    </div>
  )
}
export function Mobile() {
  const view = useS(s => s.view)
  useEffect(() => {
    // the phone's back button steps out one level at a time
    let off: (() => void) | undefined
    if (isNative)
      void import('@capacitor/app')
        .then(({ App }) =>
          App.addListener('backButton', () => {
            if (useAsk.getState().q) return useAsk.setState({ q: null })
            if (document.querySelector('.menu'))
              return void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
            if (useAccount.getState().open) {
              if (usePals.getState().open && useAccount.getState().tab === 'friends') return void openTalk(null)
              return closeAccount()
            }
            if (document.querySelector('.c-veil,.veil,.tg,.tv'))
              return void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
            if (useLook.getState().open && !useLook.getState().mini)
              return useLook.setState(useLook.getState().s ? { mini: true } : { open: false })
            if (useTeam.getState().tab) return useTeam.setState({ tab: null, pick: null })
            if (useM.getState().full) return useM.setState({ full: false })
            if (useM.getState().sheet) return close()
            if (get().view === 'edit') {
              if (get().sel.length) return set({ sel: [] })
              if (useM.getState().menu) return useM.setState({ menu: '' })
              return (document.querySelector('.m-top button') as HTMLElement)?.click()
            }
            void App.exitApp()
          }),
        )
        .then(h => {
          off = () => void h.remove()
        })
    return () => off?.()
  }, [])
  return (
    <>
      {view === 'home' ? <Home /> : <Editor />}
      <Ask />
    </>
  )
}
