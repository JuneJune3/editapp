import { useEffect, useRef, useState } from 'react'
import {
  AudioWaveform,
  ChevronLeft,
  CornerUpLeft,
  Disc3,
  Drum,
  Keyboard,
  ListMusic,
  Minus,
  Pause,
  Piano,
  Play,
  Redo2,
  Rewind,
  SlidersVertical,
  Square,
  Undo2,
  X,
} from 'lucide-react'
import { Btn, cx, drag, Num, popup } from '../ui/bits'
import { Mark } from '../ui/Dialogs'
import { desktop, isPhone } from '../ui/platform'
import { fail, get, set as appSet, toast, useS } from '../ui/store'
import { Ask, useAsk } from '../mobile/ask'
import { uid } from '../core/anim'
import { deck } from './deck'
import { takeSound } from './extract'
import { autosave, flush } from './keep'
import { loadFull, loadOwn, setFull, useFull } from './presets'
import { leaveStudio, toProject } from './start'
import { barsAt, secs, songLen, type Note } from './song'
import {
  addFiles,
  copyClips,
  dropClips,
  edit,
  editNotes,
  keepSound,
  pasteClips,
  placeSounds,
  play,
  put,
  quantize,
  redo,
  seek,
  setMode,
  split,
  ss,
  stop,
  toggle,
  twinClips,
  undo,
  useStudio,
  type Pane,
} from './store'
import { BeatPane } from './ui/BeatPane'
import { ExportSong } from './ui/ExportSong'
import { KeysPane } from './ui/KeysPane'
import { MixPane } from './ui/MixPane'
import { ask, Meter, now, Seg, useFrame } from './ui/parts'
import { RemixPane, SoundBar } from './ui/RemixPane'
import { SongPane } from './ui/SongPane'
import { Start } from './ui/Start'
import './studio.css'
import { getData, setData } from '../ui/platform'
import { useClickOn, setClick } from './click'

const PANES: [Pane, string, typeof Drum][] = [
  ['song', 'Song', ListMusic],
  ['beat', 'Beat', Drum],
  ['keys', 'Keys', Piano],
  ['mix', 'Mixer', SlidersVertical],
  ['remix', 'Remix', AudioWaveform],
]
/** Letters as piano keys: the middle row is white, the row above it black. */
const TYPED: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
}
let typing = false,
  octave = 60
const held = new Map<string, { k: number; note?: string; t: number }>()
const recNote = (code: string, k: number) => {
  const s = ss(),
    p = s.song!.pats.find(p => p.id === s.pat)
  if (s.rec !== 'keys' || !s.playing || s.mode !== 'pat' || !p) {
    held.set(code, { k, t: 0 })
    return
  }
  const t = (Math.round(deck.time() * 4 * 2) / 2) % p.len,
    n: Note = { id: uid('n'), t, d: 1, k, v: 0.85 }
  editNotes('Record note', l => {
    l.push(n)
  })
  held.set(code, { k, note: n.id, t: deck.time() * 4 })
}
const endNote = (code: string) => {
  const h = held.get(code)
  if (!h) return
  held.delete(code)
  deck.release(h.k)
  if (h.note) {
    const d = Math.max(0.5, Math.round((deck.time() * 4 - h.t) * 2) / 2)
    editNotes('Record note', l => {
      const n = l.find(n => n.id === h.note)
      if (n) n.d = d
    })
  }
}
function keydown(e: KeyboardEvent) {
  const el = e.target as HTMLElement,
    s = ss()
  if (
    !s.song ||
    s.out ||
    useAsk.getState().q ||
    document.querySelector('.veil,.c-veil,.menu') ||
    (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && (el as HTMLInputElement).type !== 'range')
  )
    return
  const k = e.key.toLowerCase(),
    c = e.ctrlKey || e.metaKey,
    run = (f: () => unknown) => {
      e.preventDefault()
      f()
    }
  if (typing && !c && !e.altKey) {
    if (e.code in TYPED) {
      e.preventDefault()
      if (!e.repeat && !held.has(e.code)) {
        const n = octave + TYPED[e.code]
        deck.press(s.chan, n)
        recNote(e.code, n)
      }
      return
    }
    if (k === 'z')
      return run(() => {
        octave = Math.max(24, octave - 12)
      })
    if (k === 'x')
      return run(() => {
        octave = Math.min(96, octave + 12)
      })
  }
  if (e.code === 'Space')
    return run(() => {
      if (!e.repeat) toggle()
    })
  if (c && k === 'z') return run(e.shiftKey ? redo : undo)
  if (c && k === 'y') return run(redo)
  if (c && k === 's') return run(() => void flush().then(() => toast('Saved')))
  if (c && k === 'm') return run(() => put({ out: true }))
  const notes = s.pane === 'keys' && s.notes.length > 0
  if (k === 'delete' || k === 'backspace')
    return run(() => {
      if (notes) {
        editNotes('Delete notes', l => l.filter(n => !s.notes.includes(n.id)))
        put({ notes: [] })
      } else dropClips()
    })
  if (c && k === 'a')
    return run(() =>
      s.pane === 'keys'
        ? put({ notes: (s.song!.pats.find(p => p.id === s.pat)?.notes[s.chan] ?? []).map(n => n.id) })
        : put({ clips: s.song!.clips.map(x => x.id) }),
    )
  if (c && k === 'c')
    return run(() =>
      notes
        ? put({
            clip: {
              clips: s.clip?.clips ?? [],
              notes: structuredClone((s.song!.pats.find(p => p.id === s.pat)?.notes[s.chan] ?? []).filter(n => s.notes.includes(n.id))),
            },
          })
        : copyClips(),
    )
  if (c && k === 'v')
    return run(() => {
      const l = s.clip?.notes
      if (s.pane === 'keys' && l?.length) {
        const add = l.map(n => ({ ...n, id: uid('n') }))
        editNotes('Paste notes', q => {
          q.push(...add)
        })
        put({ notes: add.map(n => n.id) })
      } else pasteClips()
    })
  if (c && k === 'd')
    return run(() => {
      if (notes) {
        const l = (s.song!.pats.find(p => p.id === s.pat)?.notes[s.chan] ?? []).filter(n => s.notes.includes(n.id)),
          a = Math.min(...l.map(n => n.t)),
          w = Math.ceil((Math.max(...l.map(n => n.t + n.d)) - a) / 4) * 4,
          add = l.map(n => ({ ...n, id: uid('n'), t: n.t + w }))
        editNotes('Duplicate notes', q => {
          q.push(...add)
        })
        put({ notes: add.map(n => n.id) })
      } else twinClips()
    })
  if (notes && k.startsWith('arrow'))
    return run(() => {
      const u = k === 'arrowup' ? 1 : k === 'arrowdown' ? -1 : 0,
        x = k === 'arrowright' ? 1 : k === 'arrowleft' ? -1 : 0
      editNotes(
        'Nudge notes',
        l => {
          for (const n of l)
            if (s.notes.includes(n.id)) {
              n.k = Math.max(21, Math.min(108, n.k + u * (e.shiftKey ? 12 : 1)))
              n.t = Math.max(0, n.t + x)
            }
        },
        'nudge',
      )
    })
  if (c || e.altKey) return
  if (k === 'home') return run(() => seek(0))
  if (k === 's') return run(() => split())
  if (k === 'v') return run(() => put({ tool: 'move' }))
  if (k === 'p') return run(() => put({ tool: 'draw' }))
  if (k === 'c') return run(() => put({ tool: 'cut' }))
  if (k === 'q' && s.pane === 'keys') return run(() => quantize(1))
  if (k === 'l') return run(() => setMode(s.mode === 'pat' ? 'song' : 'pat'))
  if (k === 'escape') return run(() => put({ clips: [], notes: [] }))
  const n = PANES.findIndex((_, i) => k === String(i + 1))
  if (n >= 0) return run(() => put({ pane: PANES[n][0] }))
}
const keyup = (e: KeyboardEvent) => endNote(e.code)

// ---- recording from the microphone ----
let mic: { r: MediaRecorder; at: number; late: number } | null = null
async function record() {
  if (mic) {
    mic.r.stop()
    return
  }
  try {
    const st = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      }),
      r = new MediaRecorder(st),
      parts: Blob[] = [],
      s = ss(),
      song = s.mode === 'song',
      at = song ? s.at : 0
    r.ondataavailable = e => parts.push(e.data)
    r.onstop = () => {
      st.getTracks().forEach(t => t.stop())
      const m = mic!
      mic = null
      put({ rec: 'off' })
      stop()
      void (async () => {
        try {
          appSet({ busy: 'Adding your recording' })
          const t = await takeSound(new Blob(parts, { type: r.mimeType }), 'Recording'),
            x = keepSound({ ...t, name: 'Recording' })
          placeSounds([x], m.at)
          const id = ss().clips[0],
            cut = Math.min(x.dur - 0.1, m.late)
          if (cut > 0)
            edit(
              'Add sound',
              q => {
                const c = q.clips.find(c => c.id === id)
                if (c) {
                  c.in = cut
                  c.len = ((x.dur - cut) * q.bpm) / 60
                }
              },
              'x',
            )
        } catch (e) {
          fail(e)
        } finally {
          appSet({ busy: null })
        }
      })()
    }
    const t0 = performance.now()
    r.start()
    if (s.song!.clips.length && song) await play(at)
    mic = { r, at, late: s.song!.clips.length && song ? (performance.now() - t0) / 1000 + (deck.ctx?.outputLatency ?? 0.02) + 0.06 : 0 }
    put({ rec: 'mic' })
  } catch (e) {
    toast(
      (e as Error).name === 'NotAllowedError'
        ? 'EditApp isn’t allowed to use the microphone. Turn it on in your settings, then try again.'
        : 'No microphone was found.',
      true,
    )
  }
}

function Clock() {
  const a = useRef<HTMLElement>(null),
    b = useRef<HTMLElement>(null)
  useFrame(() => {
    const s = ss(),
      p = s.song?.pats.find(p => p.id === s.pat),
      t = s.mode === 'pat' && p ? (s.playing ? deck.time() % (p.len / 4) : 0) : now()
    if (a.current) a.current.textContent = barsAt(t)
    if (b.current && s.song) {
      const x = secs(s.song, t)
      b.current.textContent = `${Math.floor(x / 60)}:${(x % 60).toFixed(1).padStart(4, '0')}`
    }
  })
  return (
    <div className="au-clock">
      <b ref={a}>1.1.1</b>
      <span ref={b}>0:00.0</span>
    </div>
  )
}
let taps: number[] = []
const tapTempo = () => {
  const t = performance.now()
  taps = [...taps.filter(x => t - x < 3000), t].slice(-8)
  if (taps.length > 2) {
    const bpm = Math.round(60000 / ((taps.at(-1)! - taps[0]) / (taps.length - 1)))
    if (bpm >= 40 && bpm <= 240)
      edit(
        'Tempo',
        s => {
          s.bpm = bpm
        },
        'tap',
      )
  }
}
function Transport({ touch }: { touch?: boolean }) {
  const s = useStudio(q => q.song)!,
    on = useStudio(q => q.playing),
    mode = useStudio(q => q.mode),
    rec = useStudio(q => q.rec),
    full = useFull(f => f.on),
    [typ, setTyp] = useState(typing),
    click = useClickOn()
  return (
    <div className="au-transport">
      <Btn
        title="Back to the start (Home)"
        onClick={() => {
          if (on) stop(true)
          seek(0)
        }}
      >
        <Rewind size={17} />
      </Btn>
      <button
        className={cx('au-play', on && 'on')}
        aria-label={on ? 'Stop' : 'Play'}
        title={on ? 'Stop (Space)' : 'Play (Space)'}
        onClick={toggle}
      >
        {on ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
      </button>
      <Btn
        title={rec === 'mic' ? 'Stop recording' : 'Record: your voice, or notes from the keyboard'}
        className={cx('au-rec', rec !== 'off' && 'live')}
        onClick={e => {
          if (rec === 'mic') return void record()
          if (rec === 'keys') return put({ rec: 'off' })
          const b = e.currentTarget.getBoundingClientRect()
          popup(
            [
              { label: 'Record the microphone', run: () => void record() },
              {
                label: 'Record notes you play',
                run: () => {
                  setMode('pat')
                  put({ rec: 'keys', pane: 'keys' })
                  typing = true
                  setTyp(true)
                  void play()
                },
              },
            ],
            b.left,
            touch ? b.top - 74 : b.bottom + 4,
            210,
          )
        }}
      >
        <Disc3 size={17} />
      </Btn>
      <Seg
        label="Play"
        v={mode}
        on={setMode}
        opts={[
          ['pat', touch ? 'Pat' : 'Pattern'],
          ['song', 'Song'],
        ]}
      />
      <Clock />
      {!touch && (
        <>
          <div className="au-bpm" title="Speed of the song. Drag, click to type, or tap along">
            <Num
              v={s.bpm}
              min={40}
              max={240}
              label="Tempo"
              on={v =>
                edit(
                  'Tempo',
                  q => {
                    q.bpm = v
                  },
                  'bpm',
                )
              }
            />
            <button onClick={tapTempo}>BPM</button>
          </div>
          {full && (
            <div className="au-bpm" title="How late every second step lands">
              <Num
                v={Math.round(s.swing * 100)}
                min={0}
                max={100}
                unit="%"
                label="Swing"
                on={v =>
                  edit(
                    'Swing',
                    q => {
                      q.swing = v / 100
                    },
                    'swing',
                  )
                }
              />
              <span>Swing</span>
            </div>
          )}
          {full && (
            <Btn title="Click along" on={click} onClick={() => setClick(!click)}>
              <Drum size={16} />
            </Btn>
          )}
          <Btn
            title="Play notes with the letter keys. Z and X change octave"
            on={typ}
            onClick={() => {
              typing = !typing
              setTyp(typing)
            }}
          >
            <Keyboard size={16} />
          </Btn>
          <Meter id="master" />
        </>
      )}
    </div>
  )
}
/** Simple keeps the controls people use all the time. Everything else is one tap away. */
function FullSwitch({ touch }: { touch?: boolean }) {
  const on = useFull(f => f.on)
  return (
    <div className={cx('au-full', touch && 'touch')}>
      <Seg
        label="How much to show"
        v={on ? 1 : 0}
        on={v => setFull(!!v)}
        opts={[
          [0, 'Simple'],
          [1, touch ? 'Every control' : 'Full'],
        ]}
      />
    </div>
  )
}
export default function StudioApp() {
  const s = useStudio(q => q.song),
    pane = useStudio(q => q.pane),
    out = useStudio(q => q.out),
    past = useStudio(q => q.past.length),
    fut = useStudio(q => q.future.length),
    touch = useS(q => q.mode) !== 'pro' && (isPhone || innerWidth < 900),
    [lay, setLay] = useState(350),
    project = useS(q => q.project),
    inside = !!s?.from && s.from.project === project.id,
    first = useRef(true)
  useEffect(() => {
    void loadOwn()
    void loadFull()
    void getData('studio-lay', 350).then(setLay)
    addEventListener('keydown', keydown)
    addEventListener('keyup', keyup)
    const blur = () => {
      for (const k of [...held.keys()]) endNote(k)
    }
    addEventListener('blur', blur)
    const off = autosave()
    return () => {
      removeEventListener('keydown', keydown)
      removeEventListener('keyup', keyup)
      removeEventListener('blur', blur)
      off()
      if (mic) mic.r.stop()
      deck.stop()
      put({ playing: false })
    }
  }, [])
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    void setData('studio-lay', lay)
  }, [lay])
  const wc = desktop && (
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
  )
  if (!s)
    return (
      <div className={cx('studio', touch && 'touch')}>
        {desktop && (
          <header className="top">
            <Mark s={18} />
            <span className="drag">Audio studio</span>
            {wc}
          </header>
        )}
        <Start />
        <Ask />
      </div>
    )
  const rename = () =>
      ask('Name this song', s.name, n =>
        edit('Rename song', q => {
          q.name = n.slice(0, 60)
        }),
      ),
    leave = () => void leaveStudio(),
    Body = { song: SongPane, beat: BeatPane, keys: KeysPane, mix: MixPane, remix: RemixPane }[pane]
  const done = inside ? (
    <button
      className="b2 pri"
      disabled={!songLen(s)}
      title={songLen(s) ? '' : 'Put a sound or a pattern in the song first'}
      onClick={() => void toProject()}
    >
      <CornerUpLeft size={14} />
      {touch ? 'Use' : 'Put in the project'}
    </button>
  ) : null
  const undoB = (
    <>
      <Btn title="Undo (Ctrl+Z)" disabled={!past} onClick={undo}>
        <Undo2 size={touch ? 19 : 15} />
      </Btn>
      <Btn title="Redo (Ctrl+Shift+Z)" disabled={!fut} onClick={redo}>
        <Redo2 size={touch ? 19 : 15} />
      </Btn>
    </>
  )
  if (touch)
    return (
      <div className="studio touch">
        <header className="au-top">
          <Btn title={inside ? 'Back to the project' : 'Home'} onClick={leave}>
            <ChevronLeft size={22} />
          </Btn>
          <button className="nm" onClick={rename}>
            {s.name}
          </button>
          {undoB}
          <button
            className="au-tempo"
            onClick={() =>
              ask('Beats per minute', String(s.bpm), v => {
                const n = Math.round(+v)
                if (n >= 40 && n <= 240)
                  edit('Tempo', q => {
                    q.bpm = n
                  })
              })
            }
          >
            <b>{s.bpm}</b>BPM
          </button>
          {done ?? (
            <button className="b2 pri" onClick={() => put({ out: true })}>
              Export
            </button>
          )}
        </header>
        <div className="au-main">
          <Body key={pane} touch />
        </div>
        {pane === 'mix' && <FullSwitch touch />}
        <Transport touch />
        <nav className="au-tabs">
          {PANES.map(([k, n, I]) => (
            <button key={k} aria-current={pane === k ? 'page' : undefined} onClick={() => put({ pane: k })}>
              <I size={20} />
              <span>{n}</span>
            </button>
          ))}
        </nav>
        {out && <ExportSong />}
        <Ask />
      </div>
    )
  const Dock = pane === 'song' ? BeatPane : Body,
    shown = pane === 'song' ? 'beat' : pane
  return (
    <div
      className="studio"
      onDragOver={e => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={e => {
        const f = [...e.dataTransfer.files]
        if (f.length) {
          e.preventDefault()
          void addFiles(f)
        }
      }}
    >
      <header className="top">
        <button className="logo" title={inside ? 'Back to the project' : 'Home'} onClick={leave}>
          {inside ? <ChevronLeft size={18} /> : <Mark s={18} />}
        </button>
        <button className="nm" title="Rename" onClick={rename}>
          {s.name}
        </button>
        {inside && <span className="au-in">for {get().project.name}</span>}
        <Transport />
        <span className="drag" />
        <FullSwitch />
        {undoB}
        <button className={cx('b2', !inside && 'pri')} onClick={() => put({ out: true })}>
          Export
        </button>
        {done}
        {wc}
      </header>
      <div className="au-main" style={{ gridTemplateRows: `minmax(120px,1fr) auto 34px ${lay}px` }}>
        <SongPane />
        <div className="au-barw">
          <SoundBar />
        </div>
        <div
          className="au-dockt"
          onPointerDown={e => {
            if ((e.target as HTMLElement).closest('button')) return
            const h = lay
            drag(e, (_x, dy) => setLay(Math.max(170, Math.min(innerHeight - 260, h - dy))), undefined, 'ns-resize')
          }}
        >
          {PANES.slice(1).map(([k, n, I]) => (
            <button key={k} role="tab" aria-selected={shown === k} onClick={() => put({ pane: k })}>
              <I size={14} />
              {n}
            </button>
          ))}
          <i className="grip" />
        </div>
        <div className="au-dock">
          <Dock key={shown} />
        </div>
      </div>
      {out && <ExportSong />}
      <Ask />
    </div>
  )
}
