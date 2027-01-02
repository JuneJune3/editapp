import { needsPlus, usePlus } from '../account/plus'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import {
  ArrowLeftRight,
  AudioLines,
  BadgeCheck,
  Box,
  Calendar,
  ChevronLeft,
  Clapperboard,
  CloudOff,
  Columns2,
  Film,
  Gauge,
  GraduationCap,
  Heading,
  Images,
  Link2,
  MessageCircle,
  MessageSquareText,
  Mic,
  MicOff,
  MicVocal,
  Music2,
  Palette,
  PartyPopper,
  ScanFace,
  Scissors,
  Search,
  Shapes,
  Smile,
  Sparkles,
  TextSelect,
  Type,
  UserRoundX,
  Volume2,
  X,
  Zap,
} from 'lucide-react'
import { cx } from '../ui/bits'
import {
  cloneLayer,
  comp,
  edit,
  editComp,
  fail,
  findBeats,
  get,
  importMedia,
  openComp,
  placeAssets,
  set,
  toast,
  useS,
  velocityOnBeats,
} from '../ui/store'
import { useNet } from '../cloud/net'
import { openLook } from '../ideas/Look'
import { RATE } from '../engine/media'
import { cutPauses, pauses, steady } from './silence'
import { uid } from '../core/anim'
import { mkLayer, pr } from '../core/factory'
import { season } from '../core/season'
import { stylize, TEXT_PRESETS } from '../core/textPresets'
import type { Asset, Layer } from '../core/types'
import { detectBeats, monoOf } from '../engine/audio'
import { openAIClips } from './AI'
import { CreditsLine } from './ready'
import { openClips, openSchedule } from './ClipsTab'
import { useSpeech } from './local/speech'
import { buildBeatEdit } from './beatcut'
import { attachMask, makeMask, subjectInFront } from './cutout'
import { linkSupported } from './link'
import { loadFont, usedFonts } from '../ui/persist'
import './ai.css'

export type ToolPanel =
  | 'home'
  | 'captions'
  | 'beat'
  | 'cutout'
  | 'velocity'
  | 'silence'
  | 'track'
  | 'words'
  | 'find'
  | 'beatfx'
  | 'sfx'
  | 'voice'
  | 'type'
  | 'hook'
  | 'moments'
  | 'lyrics'
  | 'song'
  | 'match'
  | 'photo3d'
  | 'duet'
  | 'before'
  | 'comment'
  | 'rough'
  | 'sizes'
  | 'brand'
  | 'countdown'
  | 'space'
  | 'scenes'
  | 'draw'
const ui = create<{ open: boolean; panel: ToolPanel }>(() => ({ open: false, panel: 'home' }))
export const openTools = (panel: ToolPanel = 'home') => ui.setState({ open: true, panel })
export const shut = () => ui.setState({ open: false })
export const go = (panel: ToolPanel) => ui.setState({ panel })

export function Sheet({
  title,
  children,
  foot,
  back,
  wide,
}: {
  title: string
  children: React.ReactNode
  foot?: React.ReactNode
  back?: boolean
  wide?: boolean
}) {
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
      className="c-veil"
      onPointerDown={e => {
        if (e.target === e.currentTarget) shut()
      }}
    >
      <div
        className={cx('c-sheet ai-tools', wide && 'ai-wide')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={e => e.stopPropagation()}
      >
        <header>
          {back && (
            <button className="x" aria-label="Back" onClick={() => go('home')}>
              <ChevronLeft size={18} />
            </button>
          )}
          <h2>{title}</h2>
          <button className="x" aria-label="Close" onClick={shut}>
            <X size={18} />
          </button>
        </header>
        <div className="c-body">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  )
}

function Home() {
  const net = useNet(s => s.on),
    have = useSpeech(s => s.state === 'have'),
    on = net || have,
    sale = usePlus(s => !!s.offer?.sale),
    AI = sale ? 'Plus' : 'Uses AI',
    card = (I: any, name: string, what: string, run: () => void, tag?: string, off?: boolean) => (
      <button className="ai-card" disabled={off} onClick={run}>
        <I size={20} />
        <span>
          <b>{name}</b>
          {tag && <em className="tag">{tag}</em>}
          <small>{what}</small>
        </span>
      </button>
    )
  return (
    <Sheet title="AI tools" wide>
      {on ? (
        <CreditsLine />
      ) : (
        <p className="c-off">
          <CloudOff size={15} />
          You're offline. The ones without “{AI}” still work. Get the offline AI in Settings next time, and most of the others will too.
        </p>
      )}
      <button className="ai-ask" onClick={() => go('type')}>
        <MessageSquareText size={19} />
        <span>Edit by typing</span>
        <em>“Shake it when the beat drops”</em>
      </button>
      <h3 className="ai-h">Clips</h3>
      <div className="ai-cards two">
        {card(
          Scissors,
          'Find clips',
          'Pick the best short moments from a long video',
          () => {
            shut()
            openAIClips()
          },
          AI,
          !on,
        )}
        {linkSupported() &&
          card(
            Link2,
            'Clips from a link',
            'Paste a YouTube or Twitch link',
            () => {
              shut()
              openAIClips()
            },
            AI,
            !net,
          )}
        {card(Film, 'My clips', 'Every clip you’ve saved, ready to post', () => {
          shut()
          openClips()
        })}
        {card(Clapperboard, 'Rough cut', 'The best bits of your clips, in a row', () => go('rough'))}
        {card(Images, 'Every size', 'One edit for TikTok, YouTube and more', () => go('sizes'))}
        {card(Calendar, 'Posting schedule', 'When they post, or how far apart', () => {
          shut()
          openSchedule()
        })}
      </div>
      <h3 className="ai-h">Words</h3>
      <div className="ai-cards two">
        {card(
          AudioLines,
          'Auto captions',
          'From what’s said, or from a script you write. One word at a time, karaoke, teleprompter and more',
          () => go('captions'),
          AI,
          !on,
        )}
        {card(
          MicVocal,
          'Song captions',
          'Say which song it is and its words appear in time, in your own design',
          () => go('song'),
          AI,
          !on,
        )}
        {card(TextSelect, 'Edit by words', 'Strike words out and the video closes up', () => go('words'), AI)}
        {card(Heading, 'Opening line', 'A first line that makes people stay', () => go('hook'), AI)}
        {card(Smile, 'Emojis and zooms', 'On the moments that deserve it', () => go('moments'), AI, !on)}
        {card(Search, 'Search your clips', 'Jump to where someone says it', () => go('find'), AI)}
        {card(MicVocal, 'Lyric video', 'A song’s words, in time', () => go('lyrics'), AI, !on)}
        {card(MicOff, 'Remove pauses', 'Cuts out the silent bits', () => go('silence'))}
      </div>
      <h3 className="ai-h">Beat and sound</h3>
      <div className="ai-cards two">
        {card(Music2, 'Cut to the beat', 'Your clips, cut on the beats of a song', () => go('beat'))}
        {card(Zap, 'Beat effects', 'Zooms, shakes and light on every beat', () => go('beatfx'))}
        {card(Gauge, 'Auto velocity', 'Fast on the beat, slow in between', () => go('velocity'))}
        {card(Volume2, 'Sound effects', 'Whooshes and hits on your cuts', () => go('sfx'))}
        {card(Mic, 'Voice effects', 'Deep, robot, radio, or cleaned up', () => go('voice'))}
      </div>
      <h3 className="ai-h">Look and layout</h3>
      <div className="ai-cards two">
        {card(Palette, 'Match colors', 'Give one clip the colors of another', () => go('match'))}
        {card(Shapes, '3D shapes and scenes', 'Cubes, balls, models and rooms, with your pictures on them', () => go('space'))}
        {card(Box, '3D photo', 'A still photo that moves like film', () => go('photo3d'), sale ? 'Plus' : undefined)}
        {card(Columns2, 'Split screen', 'Duets, reactions and side by side', () => go('duet'))}
        {card(ArrowLeftRight, 'Before and after', 'Your raw clips next to the edit', () => go('before'))}
        {card(PartyPopper, 'Countdown', season() === 'newyear' ? '3, 2, 1, Happy New Year' : '3, 2, 1, and a big finish', () =>
          go('countdown'),
        )}
        {card(BadgeCheck, 'Your brand', 'Your colors, captions and logo, on every clip', () => go('brand'))}
        {card(MessageCircle, 'Comment card', 'Answer a comment in your video', () => go('comment'))}
      </div>
      <h3 className="ai-h">People and things</h3>
      <div className="ai-cards two">
        {card(ScanFace, 'Face and object tracking', 'Stick things to it, hide it, or follow it', () => go('track'))}
        {card(UserRoundX, 'Remove background', 'Cut out the person or subject', () => go('cutout'), sale ? 'Plus' : undefined)}
        {card(Type, 'Text behind subject', 'Words that sit behind the person', () => go('cutout'), sale ? 'Plus' : undefined)}
        {card(GraduationCap, 'Learn from an edit', 'See how an edit you like was made', () => {
          shut()
          openLook()
        })}
      </div>
      <p className="c-note">Everything without “{AI}” runs on your device, for free.</p>
    </Sheet>
  )
}

export const HUES = [
  [1, 0.85, 0.15],
  [0.45, 1, 0.5],
  [0.35, 0.85, 1],
  [1, 0.45, 0.75],
  [1, 0.42, 0.27],
]
const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
const clock = (s: number) => `${Math.floor(s / 60)}:${two(s % 60)}`

/** Layers in the open comp that have speech to caption. */
export const talkers = () => {
  const s = get(),
    c = comp()
  return c.layers.filter(l => l.asset && s.project.assets[l.asset]?.hasAudio && (l.type === 'video' || l.type === 'audio'))
}

function Beat() {
  const assets = useS(s => s.project.assets),
    list = Object.values(assets) as Asset[]
  const songs = list.filter(a => a.kind === 'audio' || (a.kind === 'video' && a.hasAudio)),
    clips = list.filter(a => a.kind === 'video' || a.kind === 'image')
  const [song, setSong] = useState(songs.find(a => a.kind === 'audio')?.id ?? songs[0]?.id ?? '')
  const [pick, setPick] = useState<string[]>(clips.map(a => a.id)),
    [every, setEvery] = useState(2),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    setPick(p => [...new Set([...p, ...clips.map(a => a.id)])].filter(id => assets[id]))
  }, [clips.length])
  const add = async (accept: string) => {
    try {
      const ids = await importMedia(undefined, false, accept)
      const a = ids.map(i => get().project.assets[i]).find(Boolean)
      if (a?.kind === 'audio') setSong(a.id)
    } catch (e) {
      fail(e)
    }
  }
  const run = async () => {
    const s = assets[song],
      cs = pick.map(id => assets[id]).filter(a => a && a.id !== song)
    if (!s) return
    setBusy(true)
    try {
      set({ busy: 'Finding the beats…' })
      const mono = await monoOf(s, 0, Math.min(s.dur, 180)),
        b = detectBeats(mono)
      const c = comp(),
        k = buildBeatEdit(s, cs, b.beats, { every, w: c.w, h: c.h, fps: c.fps })
      edit('Cut to the beat', p => {
        p.comps[k.id] = k
        p.order.push(k.id)
      })
      openComp(k.id)
      toast(`Cut to ${Math.round(b.bpm)} BPM: ${k.layers.length - 1} cuts.`)
      shut()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
      set({ busy: null })
    }
  }
  return (
    <Sheet
      title="Cut to the beat"
      back
      foot={
        <button className="c-b pri" disabled={!song || busy || !pick.some(id => id !== song)} onClick={run}>
          <Music2 size={15} />
          Make the edit
        </button>
      }
    >
      <p className="c-lead">
        Pick a song and the clips to use. A new cut lands on the beat, and the edit opens as a new comp. Runs on your device, no credits.
      </p>
      <div className="ai-field">
        <label>Song</label>
        {songs.length ? (
          <ul className="ai-src">
            {songs.map(a => (
              <li key={a.id}>
                <button className={cx(song === a.id && 'on')} onClick={() => setSong(a.id)}>
                  <Music2 size={15} />
                  <span>{a.name}</span>
                  <span className="dur">{clock(a.dur)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => add('audio/*,.mp3,.m4a,.wav,.ogg,.flac')}>
          <Music2 size={14} />
          Add a song
        </button>
      </div>
      <div className="ai-field">
        <label>
          Clips <span style={{ fontWeight: 400 }}>({pick.filter(id => id !== song).length} picked)</span>
        </label>
        <div className="ai-chips">
          {clips
            .filter(a => a.id !== song)
            .map(a => (
              <button
                key={a.id}
                className={cx(pick.includes(a.id) && 'on')}
                onClick={() => setPick(p => (p.includes(a.id) ? p.filter(x => x !== a.id) : [...p, a.id]))}
              >
                {a.name}
              </button>
            ))}
        </div>
        <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => add('video/*,image/*,.mkv,.mov')}>
          <Scissors size={14} />
          Add clips
        </button>
      </div>
      <div className="ai-field">
        <label>Cut every</label>
        <div className="ai-seg">
          {[
            [1, 'Beat'],
            [2, '2 beats'],
            [4, 'Bar'],
          ].map(([n, t]) => (
            <button key={n} className={cx(every === n && 'on')} onClick={() => setEvery(n as number)}>
              {t}
            </button>
          ))}
        </div>
      </div>
    </Sheet>
  )
}

function Velocity() {
  const c = useS(s => s.project.comps[s.comp]),
    sel = useS(s => s.sel),
    assets = useS(s => s.project.assets),
    moving = c.layers.filter(l => l.p.speed && l.type !== 'audio' && l.type !== 'text'),
    picked = moving.filter(l => sel.includes(l.id)),
    [all, setAll] = useState(!picked.length),
    [how, setHow] = useState(1),
    [hits, setHits] = useState(false),
    [busy, setBusy] = useState(false)
  const song = c.layers.some(l => l.asset && assets[l.asset]?.hasAudio),
    marks = c.markers.filter(m => m.kind === 'beat').length,
    use = all || !picked.length ? moving : picked
  const run = async () => {
    setBusy(true)
    try {
      if (!marks) {
        const r = await findBeats(hits ? 'hits' : 'beats')
        if (!r && !comp().markers.length) return
      }
      const n = velocityOnBeats(
        use.map(l => l.id),
        [250, 420, 700][how],
        [65, 40, 25][how],
      )
      if (n) {
        toast(`Velocity on ${n} ${n === 1 ? 'clip' : 'clips'}. Undo takes it off again.`)
        shut()
      } else toast('No beats fall inside those clips.')
    } finally {
      setBusy(false)
    }
  }
  const add = async () => {
    const ids = await importMedia(undefined, false, 'audio/*,.mp3,.m4a,.wav,.ogg,.flac')
    if (ids?.length) placeAssets(ids, 0)
  }
  return (
    <Sheet
      title="Auto velocity"
      back
      foot={
        <button className="c-b pri" disabled={!song || !use.length || busy} onClick={() => void run()}>
          <Gauge size={15} />
          {busy ? 'Listening…' : 'Make it move'}
        </button>
      }
    >
      {!moving.length ? (
        <p className="c-lead">Add a video to the timeline first.</p>
      ) : !song ? (
        <>
          <p className="c-lead">Velocity follows a song. Add one, and it finds the beats for you.</p>
          <button className="c-b" style={{ justifySelf: 'start' }} onClick={() => void add()}>
            <Music2 size={14} />
            Add a song
          </button>
        </>
      ) : (
        <>
          <p className="c-lead">Your clips jump forward on each beat and glide in between. The clips keep their length and place.</p>
          {picked.length > 0 && picked.length < moving.length && (
            <div className="ai-field">
              <label>Which clips</label>
              <div className="ai-seg">
                <button className={cx(!all && 'on')} onClick={() => setAll(false)}>
                  {picked.length === 1 ? 'The selected one' : `The ${picked.length} selected`}
                </button>
                <button className={cx(all && 'on')} onClick={() => setAll(true)}>
                  All {moving.length}
                </button>
              </div>
            </div>
          )}
          <div className="ai-field">
            <label>Strength</label>
            <div className="ai-seg">
              {['Soft', 'Medium', 'Hard'].map((n, i) => (
                <button key={n} className={cx(how === i && 'on')} onClick={() => setHow(i)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          {marks ? (
            <p className="c-note">Uses the {marks} beats already marked on your timeline.</p>
          ) : (
            <div className="ai-field">
              <label>Follow</label>
              <div className="ai-seg">
                <button className={cx(!hits && 'on')} onClick={() => setHits(false)}>
                  Every beat
                </button>
                <button className={cx(hits && 'on')} onClick={() => setHits(true)}>
                  Strong hits only
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}

function Silence() {
  useS(s => s.project)
  const sel = useS(s => s.sel),
    layers = talkers(),
    [src, setSrc] = useState(layers.find(l => sel.includes(l.id))?.id ?? layers[0]?.id ?? ''),
    [gap, setGap] = useState(0.45),
    [found, setFound] = useState<{ key: string; parts: [number, number][] } | null>(null),
    [err, setErr] = useState('')
  const l = comp().layers.find(x => x.id === src),
    a = l?.asset ? get().project.assets[l.asset] : undefined,
    sp = l ? steady(l) : null,
    key = l ? [l.id, l.in, l.out, l.start, sp, gap].join() : ''
  useEffect(() => {
    if (!l || !a || !sp) return
    let live = true
    setErr('')
    setFound(null)
    const from = Math.max(0, (l.in - l.start) * sp),
      to = Math.min(a.dur, (l.out - l.start) * sp)
    void monoOf(a, from, to)
      .then(x => {
        if (live)
          setFound({ key, parts: pauses(x, RATE, gap * sp).map(([p, q]) => [l.start + (from + p) / sp, l.start + (from + q) / sp]) })
      })
      .catch(e => {
        if (live) setErr((e as Error).message)
      })
    return () => {
      live = false
    }
  }, [key])
  const parts = found?.key === key ? found.parts : null,
    less = parts?.reduce((n, [p, q]) => n + q - p, 0) ?? 0
  const run = () => {
    let n = 0
    editComp('Remove pauses', c => {
      n = cutPauses(c, src, parts!, x => cloneLayer(JSON.parse(JSON.stringify(x))))
    })
    if (n) {
      toast(`Cut ${n} ${n === 1 ? 'pause' : 'pauses'}. It’s ${less.toFixed(1)} s shorter.`)
      shut()
    }
  }
  return (
    <Sheet
      title="Remove pauses"
      back
      foot={
        <button className="c-b pri" disabled={!parts?.length} onClick={run}>
          <Scissors size={15} />
          {parts?.length ? `Cut ${parts.length} ${parts.length === 1 ? 'pause' : 'pauses'}` : 'Cut pauses'}
        </button>
      }
    >
      {!layers.length ? (
        <p className="c-lead">Add a clip with talking in it first.</p>
      ) : (
        <>
          {layers.length > 1 && (
            <div className="ai-field">
              <label>Clip</label>
              <ul className="ai-src">
                {layers.map(x => (
                  <li key={x.id}>
                    <button className={cx(src === x.id && 'on')} onClick={() => setSrc(x.id)}>
                      <AudioLines size={15} />
                      <span>{x.name}</span>
                      <span className="dur">
                        {clock(x.in)}–{clock(x.out)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="ai-field">
            <label>Cut pauses longer than</label>
            <div className="ai-seg">
              {(
                [
                  [0.3, 'Short', '0.3 s'],
                  [0.45, 'Normal', '0.5 s'],
                  [0.8, 'Long', '0.8 s'],
                ] as [number, string, string][]
              ).map(([v, n, t]) => (
                <button key={n} title={t} className={cx(gap === v && 'on')} onClick={() => setGap(v)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          {!sp ? (
            <p className="ai-err">This clip changes speed along the way. Set it to a steady speed first.</p>
          ) : err ? (
            <p className="ai-err">{err}</p>
          ) : !parts ? (
            <p className="c-note">Listening…</p>
          ) : parts.length ? (
            <>
              <div className="sl-bar" aria-hidden="true">
                {parts.map(([p, q], i) => (
                  <i
                    key={i}
                    style={{ left: `${((p - l!.in) / (l!.out - l!.in)) * 100}%`, width: `${((q - p) / (l!.out - l!.in)) * 100}%` }}
                  />
                ))}
              </div>
              <p className="c-lead">
                Found {parts.length} {parts.length === 1 ? 'pause' : 'pauses'}. Without {parts.length === 1 ? 'it' : 'them'} the clip goes
                from {clock(l!.out - l!.in)} to {clock(l!.out - l!.in - less)}.
              </p>
            </>
          ) : (
            <p className="c-lead">No pauses that long in this clip.</p>
          )}
          <p className="c-note">Captions and overlays move along with the clip. A song on its own track keeps playing.</p>
        </>
      )}
    </Sheet>
  )
}

/** The selected photo or video layer, if it can be cut out. */
const cuttable = (): { l: Layer; a: Asset } | null => {
  const s = get(),
    l = comp().layers.find(x => s.sel.includes(x.id) && (x.type === 'video' || x.type === 'image') && x.asset)
  const a = l?.asset ? s.project.assets[l.asset] : undefined
  return l && a ? { l, a } : null
}

function Cutout() {
  useS(s => s.project)
  useS(s => s.sel)
  const target = cuttable()
  const [prog, setProg] = useState<[number, number] | null>(null),
    stop = useRef(false),
    [err, setErr] = useState('')
  const has = !!target?.l.matte
  const remove = async (): Promise<boolean> => {
    const t = cuttable()
    if (!t || (await needsPlus('Background removal'))) return false
    setErr('')
    stop.current = false
    setProg([0, 1])
    try {
      const f = await makeMask(
        t.a,
        (d, n) => setProg([d, n]),
        () => stop.current,
      )
      const [id] = await importMedia([f], false)
      const m = id && get().project.assets[id]
      if (!m) throw new Error('The cutout couldn’t be added.')
      editComp('Remove background', c => {
        const l = c.layers.find(x => x.id === t.l.id)
        if (l) attachMask(c, l, t.a, m)
      })
      return true
    } catch (e) {
      if ((e as Error).message !== 'cancelled') setErr(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setProg(null)
    }
  }
  const behind = async () => {
    let t = cuttable()
    if (!t) return
    if (!t.l.matte && !(await remove())) return
    t = cuttable()
    if (!t) return
    const look = TEXT_PRESETS.find(p => p.id === 'title')!
    await loadFont(look.font, look.weight, false)
    let textId = ''
    editComp('Text behind subject', c => {
      const l = c.layers.find(x => x.id === t!.l.id)!,
        top = subjectInFront(c, l, uid('l'))
      if (!top) return
      const txt = mkLayer('text', c, { name: 'Text behind', in: l.in, start: l.in, out: l.out })
      txt.text!.text = 'TEXT'
      stylize(txt, look)
      txt.text!.animIn = 'Rise'
      txt.p.size = pr(Math.round(Math.min(c.w, c.h) / 3.2))
      c.layers.splice(
        c.layers.findIndex(x => x.id === l.id),
        0,
        txt,
      ) // between the cut-out copy and the full clip
      textId = txt.id
    })
    if (textId) {
      set({ sel: [textId] })
      toast('Change “TEXT” to your words. It sits behind the subject.')
      shut()
      void usedFonts()
    }
  }
  const undo = () =>
    editComp('Remove cutout', c => {
      const l = c.layers.find(x => x.id === target!.l.id)
      if (!l?.matte) return
      const mid = l.matte.layer
      l.matte = undefined
      if (!c.layers.some(x => x.id !== l.id && x.matte?.layer === mid)) c.layers = c.layers.filter(x => x.id !== mid)
    })
  if (prog)
    return (
      <Sheet
        title="Removing background"
        back
        foot={
          <button
            className="c-b"
            onClick={() => {
              stop.current = true
            }}
          >
            Cancel
          </button>
        }
      >
        <div className="ai-prog">
          <div className="ai-spin" />
          <p>{prog[1] > 1 ? `Frame ${prog[0]} of ${prog[1]}` : 'Working…'}</p>
          <div className="pbar" style={{ width: '100%' }}>
            <i style={{ width: `${(prog[0] / prog[1]) * 100}%` }} />
          </div>
          <p className="c-note">This runs on your device, so it's free and private. Long clips take a while.</p>
        </div>
      </Sheet>
    )
  return (
    <Sheet title="Remove background" back>
      {!target ? (
        <p className="c-lead">Select a video or photo on the timeline first, then come back here.</p>
      ) : (
        <>
          <p className="c-lead">
            Cut out the main subject of <b>{target.l.name}</b>. It runs on your device: free, private, no credits.
          </p>
          <div className="ai-cards">
            <button
              className="ai-card"
              onClick={() =>
                void remove().then(ok => {
                  if (ok) {
                    toast('Background removed.')
                    shut()
                  }
                })
              }
              disabled={has}
            >
              <UserRoundX size={20} />
              <span>
                <b>{has ? 'Background removed' : 'Remove background'}</b>
                <small>Everything except the subject becomes see-through</small>
              </span>
            </button>
            <button className="ai-card" onClick={() => void behind()}>
              <Type size={20} />
              <span>
                <b>Text behind subject</b>
                <small>Big words that sit behind the person</small>
              </span>
            </button>
            {has && (
              <button className="ai-card" onClick={undo}>
                <Sparkles size={20} />
                <span>
                  <b>Bring the background back</b>
                  <small>Undo the cutout on this clip</small>
                </span>
              </button>
            )}
          </div>
          <p className="c-note">Works best on one clear subject: a person, a character, a product. Busy scenes cut out less cleanly.</p>
        </>
      )}
      {err && <p className="ai-err">{err}</p>}
    </Sheet>
  )
}

const Missing = () => (
  <Sheet
    title="Not loaded"
    back
    foot={
      <button className="c-b pri" onClick={() => location.reload()}>
        Reload
      </button>
    }
  >
    <p className="c-lead">This tool couldn’t be loaded. Check your connection, then reload. Your project is saved.</p>
  </Sheet>
)
/** The tools' own screens are fetched the first time one is opened, so the app itself starts faster. */
const from = <M extends Record<string, unknown>>(f: () => Promise<M>, k: keyof M) =>
  lazy(() =>
    f()
      .catch(() => new Promise<M>((ok, no) => setTimeout(() => f().then(ok, no), 900)))
      .then(
        m => ({ default: m[k] as () => React.JSX.Element }),
        () => ({ default: Missing }),
      ),
  )
const track = () => import('./TrackPanel'),
  words = () => import('./WordsPanel'),
  beat = () => import('./BeatPanel'),
  magic = () => import('./MagicPanel'),
  brandy = () => import('./BrandPanel'),
  look = () => import('./LookPanel'),
  space = () => import('../space/Space'),
  caps = () => import('./CaptionsPanel')
const PANELS: Partial<Record<ToolPanel, React.LazyExoticComponent<() => React.JSX.Element>>> = {
  captions: from(caps, 'Captions'),
  song: from(caps, 'SongCaptions'),
  track: from(track, 'Track'),
  words: from(words, 'EditWords'),
  find: from(words, 'FindSaid'),
  beatfx: from(beat, 'BeatFx'),
  sfx: from(beat, 'Sfx'),
  voice: from(beat, 'VoiceFx'),
  type: from(magic, 'TypeEdit'),
  hook: from(magic, 'Hook'),
  moments: from(magic, 'Moments'),
  lyrics: from(magic, 'Lyrics'),
  match: from(look, 'Match'),
  photo3d: from(look, 'Photo3D'),
  duet: from(look, 'Duet'),
  before: from(look, 'Before'),
  comment: from(look, 'Comment'),
  rough: from(look, 'Rough'),
  sizes: from(look, 'Sizes'),
  brand: from(brandy, 'BrandKit'),
  countdown: from(brandy, 'Countdown'),
  space: from(space, 'Shapes3D'),
  scenes: from(space, 'Scenes3D'),
  draw: from(space, 'Draw3D'),
}

export function Tools() {
  const open = ui(s => s.open),
    panel = ui(s => s.panel)
  if (!open) return null
  if (panel === 'beat') return <Beat />
  if (panel === 'velocity') return <Velocity />
  if (panel === 'silence') return <Silence />
  if (panel === 'cutout') return <Cutout />
  const P = PANELS[panel]
  if (P)
    return (
      <Suspense fallback={null}>
        <P />
      </Suspense>
    )
  return <Home />
}
