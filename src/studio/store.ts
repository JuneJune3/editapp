import { saveBeat, type OwnBeat } from './presets'
import { create } from 'zustand'
import { current, isDraft, produce } from 'immer'
import { uid } from '../core/anim'
import { set as appSet, toast } from '../ui/store'
import { deck } from './deck'
import { DRUMS } from './drums'
import { blobs, pcm, render } from './engine'
import { peaksOf, takeAll, type Taken } from './extract'
import { mkFx, tidy, type Chain } from './fx'
import {
  beats,
  GROOVES,
  grooveRow,
  HUES,
  MASTER,
  mkChan,
  mkInsert,
  mkPat,
  mkSong,
  mkTrack,
  secs,
  type Chan,
  type Clip,
  type Insert,
  type Note,
  type Pat,
  type Song,
  type Sound,
} from './song'
import { INSTS } from './synth'

/** A copy that shares nothing, also of something that's being changed. */
const twin = <T>(v: T): T => structuredClone(isDraft(v) ? current(v as any) : v)
export type Pane = 'song' | 'beat' | 'keys' | 'mix' | 'remix'
interface S {
  song: Song | null
  saved: Song | null
  past: { label: string; s: Song }[]
  future: { label: string; s: Song }[]
  merge: string
  /** what the lower half shows on a computer, or the whole screen on a phone */
  pane: Pane
  pat: string
  chan: string
  ins: string
  clips: string[]
  notes: string[]
  fx: string | null
  playing: boolean
  at: number
  mode: 'song' | 'pat'
  /** beats; 0 is free */ snap: number
  zoom: number
  tool: 'move' | 'draw' | 'cut'
  rec: 'off' | 'mic' | 'keys'
  clip: { clips: Clip[]; notes: Note[] } | null
  /** export window */ out: boolean
  sheet: string | null
}
export const useStudio = create<S>(() => ({
  song: null,
  saved: null,
  past: [],
  future: [],
  merge: '',
  pane: 'beat',
  pat: '',
  chan: '',
  ins: MASTER,
  clips: [],
  notes: [],
  fx: null,
  playing: false,
  at: 0,
  mode: 'pat',
  snap: 1,
  zoom: 26,
  tool: 'move',
  rec: 'off',
  clip: null,
  out: false,
  sheet: null,
}))
export const ss = useStudio.getState,
  put = useStudio.setState
export const song = () => ss().song!
deck.get = () => song()
deck.onStop = () => put({ playing: false, at: song().loop?.[0] ?? 0 })
const apply = (now: Song) => {
  const was = song()
  put({ song: now })
  void deck.changed(was, now)
}
/** Every change goes through here, so it can be undone. Changes with the same `merge` count as one. */
export function edit(label: string, f: (s: Song) => void, merge = '') {
  const s = ss(),
    was = s.song!,
    now = produce(was, f)
  if (now === was) return
  put({ past: merge && merge === s.merge ? s.past : [...s.past.slice(-120), { label, s: was }], future: [], merge })
  apply(now)
}
export const settleEdit = () => put({ merge: '' })
addEventListener('pointerup', settleEdit)
const keepSel = () => {
  const s = song(),
    q = ss()
  put({
    pat: s.pats.some(p => p.id === q.pat) ? q.pat : (s.pats[0]?.id ?? ''),
    chan: s.chans.some(c => c.id === q.chan) ? q.chan : (s.chans[0]?.id ?? ''),
    ins: s.ins.some(i => i.id === q.ins) ? q.ins : MASTER,
    clips: q.clips.filter(i => s.clips.some(c => c.id === i)),
    notes: [],
  })
}
export function undo() {
  const s = ss(),
    p = s.past.at(-1)
  if (!p) return
  put({ past: s.past.slice(0, -1), future: [{ label: p.label, s: s.song! }, ...s.future], merge: '' })
  apply(p.s)
  keepSel()
}
export function redo() {
  const s = ss(),
    p = s.future[0]
  if (!p) return
  put({ future: s.future.slice(1), past: [...s.past, { label: p.label, s: s.song! }], merge: '' })
  apply(p.s)
  keepSel()
}
export function openSong(s: Song, pane: Pane, saved: Song | null = null) {
  deck.close()
  put({
    song: s,
    saved,
    past: [],
    future: [],
    merge: '',
    pane,
    pat: s.pats[0]?.id ?? '',
    chan: s.chans[0]?.id ?? '',
    ins: MASTER,
    clips: pane === 'remix' && s.clips[0] ? [s.clips[0].id] : [],
    notes: [],
    playing: false,
    at: 0,
    mode: pane === 'beat' || pane === 'keys' ? 'pat' : 'song',
    rec: 'off',
    out: false,
    sheet: null,
    fx: null,
  })
  appSet({ view: 'studio' })
}

// ---- playing ----
export async function play(from = ss().at) {
  const s = ss()
  try {
    await deck.play(from, s.mode === 'pat' && s.pat ? { pat: s.pat } : 'song', at =>
      appSet({ busy: at < 0.999 ? `Getting the sound ready, ${Math.round(at * 100)}%` : null }),
    )
  } finally {
    appSet({ busy: null })
  }
  put({ playing: deck.playing })
}
export function stop(back = false) {
  const at = deck.playing && deck.mode === 'song' ? deck.time() : ss().at
  deck.stop()
  put({ playing: false, at: back ? (song().loop?.[0] ?? 0) : at })
}
export const toggle = () => {
  deck.wake()
  if (ss().playing) stop()
  else void play()
}
export function seek(b: number) {
  const at = Math.max(0, b)
  put({ at })
  if (ss().playing && ss().mode === 'song') void play(at)
}
export function setMode(mode: 'song' | 'pat') {
  const on = ss().playing
  if (on) stop()
  put({ mode })
  if (on) void play()
}

// ---- sounds ----
const HUE = (n: number) => n % HUES.length
export function keepSound(t: Taken): Sound {
  const id = uid('snd')
  pcm.set(id, t.sound)
  blobs.set(id, t.keep)
  return { id, name: t.name, dur: t.sound.duration, peaks: peaksOf(t.sound), bytes: t.keep.size }
}
const freeTrack = (s: Song, at: number, len: number, from = 0) => {
  for (let i = from; i < s.tracks.length; i++)
    if (!s.clips.some(c => c.track === s.tracks[i].id && c.at < at + len - 1e-6 && c.at + c.len > at + 1e-6)) return s.tracks[i].id
  const t = mkTrack(`Track ${s.tracks.length + 1}`)
  s.tracks.push(t)
  return t.id
}
export const soundClip = (s: Song, x: Sound, at: number, track: string): Clip => ({
  id: uid('k'),
  track,
  kind: 'sound',
  ref: x.id,
  at,
  len: beats(s, x.dur),
  off: 0,
  gain: 0,
  in: 0,
  out: x.dur,
  speed: 1,
  tone: 'auto',
  semi: 0,
  rev: false,
  ins: MASTER,
})
export function placeSounds(list: Sound[], at = ss().at, track?: string) {
  const ids: string[] = []
  edit(list.length > 1 ? 'Add sounds' : 'Add sound', s => {
    for (const x of list) {
      s.sounds[x.id] = x
      const t =
          track && !s.clips.some(c => c.track === track && c.at < at + beats(s, x.dur) && c.at + c.len > at)
            ? track
            : freeTrack(s, at, beats(s, x.dur)),
        c = soundClip(s, x, at, t)
      s.clips.push(c)
      ids.push(c.id)
    }
  })
  put({ clips: ids, mode: 'song' })
}
export async function addFiles(files: File[], at?: number, track?: string): Promise<Sound[]> {
  if (!files.length) return []
  try {
    const { got, bad } = await takeAll(files, busy => appSet({ busy }))
    const list = got.map(keepSound)
    if (list.length) placeSounds(list, at, track)
    if (bad.length) toast(bad[0] + (bad.length > 1 ? ` ${bad.length - 1} more couldn’t be read.` : ''), true)
    return list
  } finally {
    appSet({ busy: null })
  }
}

// ---- channels and patterns ----
const pat = () => song().pats.find(p => p.id === ss().pat)
export function addChan(kind: Chan['kind'], inst: string, name?: string): string {
  let id = ''
  edit('Add instrument', s => {
    const c = mkChan(
      kind,
      inst,
      name ?? (kind === 'drum' ? DRUMS[inst].name : kind === 'synth' ? INSTS[inst].name : inst),
      HUE(s.chans.length),
    )
    if (inst === '808' || kind === 'synth') c.p = {}
    s.chans.push(c)
    id = c.id
  })
  put({ chan: id })
  return id
}
export function soundChan(x: Sound) {
  const id = addChan('sound', '', x.name.slice(0, 24))
  edit(
    'Add instrument',
    s => {
      s.sounds[x.id] = x
      const c = s.chans.find(c => c.id === id)!
      c.sound = x.id
      c.p = { root: 60 }
    },
    'x',
  )
  return id
}
export function dropChan(id: string) {
  edit('Delete instrument', s => {
    s.chans = s.chans.filter(c => c.id !== id)
    for (const p of s.pats) {
      delete p.steps[id]
      delete p.notes[id]
    }
  })
  keepSel()
}
export function addPat(copy?: Pat) {
  let id = ''
  edit(copy ? 'Copy pattern' : 'New pattern', s => {
    const p = copy
      ? { ...twin(copy), id: uid('p'), name: `${copy.name} copy`, c: HUE(copy.c + 1) }
      : mkPat(`Pattern ${s.pats.length + 1}`, HUE(s.pats.length))
    for (const l of Object.values(p.notes)) for (const n of l) n.id = uid('n')
    s.pats.push(p)
    id = p.id
  })
  put({ pat: id, notes: [] })
  return id
}
export function dropPat(id: string) {
  edit('Delete pattern', s => {
    s.pats = s.pats.filter(p => p.id !== id)
    s.clips = s.clips.filter(c => c.ref !== id)
    if (!s.pats.length) s.pats.push(mkPat('Pattern 1', 0))
  })
  keepSel()
}
export const setStep = (c: string, i: number, v: number, merge = '') =>
  edit(
    v ? 'Add step' : 'Remove step',
    s => {
      const p = s.pats.find(p => p.id === ss().pat)
      if (!p) return
      const r = (p.steps[c] ??= Array(p.len).fill(0))
      while (r.length < p.len) r.push(0)
      r[i] = v
    },
    merge,
  )
export function setLen(len: number) {
  edit('Pattern length', s => {
    const p = s.pats.find(p => p.id === ss().pat)
    if (!p) return
    const old = p.len
    p.len = len
    for (const [k, r] of Object.entries(p.steps))
      if (len > r.length) p.steps[k] = Array.from({ length: len }, (_, i) => r[i] ?? r[i % old] ?? 0)
    for (const l of Object.values(p.notes))
      if (len > old)
        for (let b = old; b < len; b += old)
          l.push(...l.filter(n => n.t < old && n.t + b < len).map(n => ({ ...n, id: uid('n'), t: n.t + b })))
  })
}
export function groove(name: string) {
  const g = GROOVES[name]
  edit('Load a beat', s => {
    const p = s.pats.find(p => p.id === ss().pat)
    if (!p) return
    s.bpm = g.bpm
    s.swing = g.swing ?? 0
    p.steps = {}
    p.len = Math.max(16, p.len)
    for (const k of Object.keys(g.rows)) {
      let c = s.chans.find(c => c.kind === 'drum' && (c.inst === k || c.inst.startsWith(k)))
      if (!c) {
        c = mkChan('drum', k, DRUMS[k].name, HUE(s.chans.length))
        s.chans.push(c)
      }
      const r = grooveRow(name, k)
      p.steps[c.id] = Array.from({ length: p.len }, (_, i) => r[i % r.length] ?? 0)
    }
  })
  keepSel()
}
/** One of your own rhythms, into the open pattern. Drums it needs are added. */
export function ownBeat(b: OwnBeat) {
  edit('Load a beat', s => {
    const p = s.pats.find(p => p.id === ss().pat)
    if (!p) return
    s.bpm = b.bpm
    s.swing = b.swing
    p.steps = {}
    p.len = Math.max(p.len, b.len)
    const used = new Set<string>()
    for (const r of b.rows) {
      let c = s.chans.find(c => c.kind === 'drum' && c.inst === r.inst && !used.has(c.id))
      if (!c) {
        if (!DRUMS[r.inst]) continue
        c = mkChan('drum', r.inst, DRUMS[r.inst].name, HUE(s.chans.length))
        s.chans.push(c)
      }
      used.add(c.id)
      p.steps[c.id] = Array.from({ length: p.len }, (_, i) => r.steps[i % b.len] ?? 0)
    }
  })
  keepSel()
}
/** The drums of the open pattern, to use again in other songs. */
export function keepBeat(name: string) {
  const s = song(),
    p = pat()
  if (!p) return false
  const rows = s.chans
    .filter(c => c.kind === 'drum' && p.steps[c.id]?.some(v => v))
    .map(c => ({ inst: c.inst, steps: p.steps[c.id].slice(0, p.len) }))
  if (!rows.length) return false
  saveBeat({ name, bpm: s.bpm, swing: s.swing, len: p.len, rows })
  return true
}
/** Put the open pattern in the song, after whatever's there. */
export function patToSong(at?: number, track?: string) {
  const p = pat()
  if (!p) return
  edit('Add pattern to the song', s => {
    const len = p.len / 4,
      t = track ?? s.tracks.find(t => s.clips.some(c => c.track === t.id && c.kind === 'pat'))?.id ?? freeTrack(s, 0, 1e9),
      z = at ?? Math.max(0, ...s.clips.filter(c => c.track === t).map(c => c.at + c.len))
    s.clips.push({
      id: uid('k'),
      track: t,
      kind: 'pat',
      ref: p.id,
      at: z,
      len,
      off: 0,
      gain: 0,
      in: 0,
      out: 0,
      speed: 1,
      tone: 'auto',
      semi: 0,
      rev: false,
      ins: MASTER,
    })
  })
  if (!ss().playing) put({ mode: 'song' })
}

// ---- notes ----
export const notesOf = (p: Pat | undefined, c: string) => p?.notes[c] ?? []
export const editNotes = (label: string, f: (l: Note[]) => Note[] | void, merge = '') =>
  edit(
    label,
    s => {
      const p = s.pats.find(p => p.id === ss().pat)
      if (!p) return
      const l = (p.notes[ss().chan] ??= [])
      const r = f(l)
      if (r) p.notes[ss().chan] = r
    },
    merge,
  )
export const CHORDS: Record<string, number[]> = {
  'One note': [0],
  Major: [0, 4, 7],
  Minor: [0, 3, 7],
  Seventh: [0, 4, 7, 10],
  'Minor seventh': [0, 3, 7, 10],
  'Major seventh': [0, 4, 7, 11],
  Sus: [0, 5, 7],
  Octave: [0, 12],
  Power: [0, 7, 12],
}
/** Play one note after another instead of together. */
export const strum = (step: number) =>
  editNotes('Spread chord', l => {
    const q = l.filter(n => ss().notes.includes(n.id)).sort((a, b) => a.t - b.t || a.k - b.k)
    let t = -1,
      i = 0
    for (const n of q) {
      if (Math.abs(n.t - t) > 0.01) {
        t = n.t
        i = 0
      }
      n.t += i++ * step
    }
  })
export const quantize = (g: number) =>
  editNotes('Snap notes to the beat', l => {
    for (const n of l)
      if (!ss().notes.length || ss().notes.includes(n.id)) {
        n.t = Math.round(n.t / g) * g
        n.d = Math.max(g, Math.round(n.d / g) * g)
      }
  })

// ---- clips ----
export const picked = () => song().clips.filter(c => ss().clips.includes(c.id))
export const editClips = (label: string, f: (c: Clip, s: Song) => void, merge = '', ids = ss().clips) =>
  edit(
    label,
    s => {
      for (const c of s.clips) if (ids.includes(c.id)) f(c, s)
    },
    merge,
  )
export function dropClips() {
  const ids = ss().clips
  if (!ids.length) return
  edit(ids.length > 1 ? 'Delete clips' : 'Delete clip', s => {
    s.clips = s.clips.filter(c => !ids.includes(c.id))
  })
  put({ clips: [] })
}
export function split(at = ss().playing ? deck.time() : ss().at, ids = ss().clips) {
  const fresh: string[] = []
  edit('Split', s => {
    for (const c of [...s.clips])
      if ((ids.length ? ids.includes(c.id) : true) && c.at < at - 0.01 && c.at + c.len > at + 0.01) {
        const d = at - c.at,
          b: Clip = { ...twin(c), id: uid('k'), at, len: c.len - d, off: c.off + (c.kind === 'pat' ? d : secs(s, d)), fadeIn: 0 }
        c.len = d
        c.fadeOut = 0
        s.clips.push(b)
        fresh.push(b.id)
      }
  })
  if (fresh.length) put({ clips: fresh })
}
export function twinClips() {
  const l = picked()
  if (!l.length) return
  const a = Math.min(...l.map(c => c.at)),
    w = Math.max(...l.map(c => c.at + c.len)) - a,
    d = Math.ceil(w * 4 - 1e-4) / 4,
    ids: string[] = []
  edit('Duplicate', s => {
    for (const c of l) {
      const n = { ...twin(c), id: uid('k'), at: c.at + d }
      s.clips.push(n)
      ids.push(n.id)
    }
  })
  put({ clips: ids })
}
export const copyClips = () => {
  const l = picked()
  if (l.length) put({ clip: { clips: twin(l), notes: [] } })
}
export function pasteClips() {
  const l = ss().clip?.clips
  if (!l?.length) return
  const a = Math.min(...l.map(c => c.at)),
    at = ss().at,
    ids: string[] = []
  edit('Paste', s => {
    for (const c of l) {
      const n = { ...twin(c), id: uid('k'), at: c.at - a + at, track: s.tracks.some(t => t.id === c.track) ? c.track : s.tracks[0].id }
      s.clips.push(n)
      ids.push(n.id)
    }
  })
  put({ clips: ids })
}

// ---- mixer ----
export function addInsert(name?: string) {
  let id = ''
  edit('Add mixer track', s => {
    const i = mkInsert(name ?? `Mix ${s.ins.length}`, HUE(s.ins.length))
    s.ins.push(i)
    id = i.id
  })
  put({ ins: id })
  return id
}
export const editIns = (label: string, id: string, f: (i: Insert) => void, merge = '') =>
  edit(
    label,
    s => {
      const i = s.ins.find(i => i.id === id)
      if (i) f(i)
    },
    merge,
  )
export function addFx(id: string, type: string, p: Record<string, number> = {}) {
  const f = mkFx(type, p)
  editIns('Add effect', id, i => {
    i.fx.push(f)
  })
  put({ fx: f.id })
}
export const loadChain = (id: string, c: Chain) => {
  editIns(`Preset ${c.name}`, id, i => {
    i.fx = tidy(c.fx.map(([t, p]) => mkFx(t, { ...p })))
  })
  put({ fx: null })
}
/** An own mixer track for one instrument or sound, made when it's first needed. */
export function ownInsert(what: { chan?: string; clip?: string }): string {
  const s = song(),
    o = what.chan ? s.chans.find(c => c.id === what.chan)?.out : s.clips.find(c => c.id === what.clip)?.ins
  if (o && o !== MASTER && s.ins.some(i => i.id === o)) return o
  const x = what.chan ? s.chans.find(c => c.id === what.chan)! : s.clips.find(c => c.id === what.clip)!,
    name = 'kind' in x && x.kind === 'sound' && 'ref' in x ? (s.sounds[x.ref]?.name ?? 'Sound') : ((x as Chan).name ?? 'Sound'),
    id = uid('i')
  edit('Add mixer track', q => {
    q.ins.push({ ...mkInsert(name.slice(0, 18), HUE(q.ins.length)), id })
    if (what.chan) q.chans.find(c => c.id === what.chan)!.out = id
    else q.clips.find(c => c.id === what.clip)!.ins = id
  })
  return id
}

/** Turn part of the song into one sound, back on the timeline. */
export async function bounce(ids = ss().clips) {
  const l = song().clips.filter(c => ids.includes(c.id))
  if (!l.length) return
  const a = Math.min(...l.map(c => c.at)),
    b = Math.max(...l.map(c => c.at + c.len))
  appSet({ busy: 'Making one sound' })
  try {
    const s = { ...song(), clips: l, tracks: song().tracks.map(t => ({ ...t, mute: false, solo: false })) },
      out = await render(s, { from: a, to: b }),
      { wav } = await import('./extract'),
      x = keepSound({ name: 'Joined sound', sound: out, keep: wav(out), tracks: [] })
    edit('Join into one sound', q => {
      q.sounds[x.id] = x
      q.clips = q.clips.filter(c => !ids.includes(c.id))
      q.clips.push({ ...soundClip(q as Song, x, a, l[0].track), len: b - a })
    })
    put({ clips: [] })
  } finally {
    appSet({ busy: null })
  }
}

// ---- new songs ----
export function newBeat(g = 'Boom bap'): Song {
  const s = mkSong('New beat'),
    G = GROOVES[g]
  s.ins[0].fx = [mkFx('limit', { push: 0 })]
  s.bpm = G.bpm
  s.swing = G.swing ?? 0
  const kit = ['kick', 'snare', 'clap', 'hat', 'open', '808']
  for (const k of new Set([...kit, ...Object.keys(G.rows)])) s.chans.push(mkChan('drum', k, DRUMS[k].name, HUE(s.chans.length)))
  s.chans.push(mkChan('synth', 'piano', 'Soft piano', HUE(s.chans.length)), mkChan('synth', 'bass', 'Round bass', HUE(s.chans.length + 1)))
  const p = mkPat('Pattern 1', 0)
  s.pats.push(p)
  for (const c of s.chans) if (G.rows[c.inst] && c.kind === 'drum') p.steps[c.id] = grooveRow(g, c.inst)
  const [dr, ba, ke] = [
    ['Drums', 0],
    ['Bass', 5],
    ['Keys', 6],
  ].map(([n, c]) => mkInsert(n as string, c as number))
  s.ins.push(dr, ba, ke)
  for (const c of s.chans) c.out = (c.kind === 'drum' ? (c.inst === '808' ? ba : dr) : c.inst === 'bass' ? ba : ke).id
  return s
}
export function blankSong(): Song {
  const s = mkSong('New song')
  s.ins[0].fx = [mkFx('limit', { push: 0 })]
  s.pats.push(mkPat('Pattern 1', 0))
  for (const k of ['kick', 'snare', 'hat']) s.chans.push(mkChan('drum', k, DRUMS[k].name, HUE(s.chans.length)))
  s.chans.push(mkChan('synth', 'piano', 'Soft piano', 3))
  return s
}
/** A song around sounds that were just picked, laid one under the other. */
export function songOf(list: Sound[], name = list[0]?.name ?? 'New song'): Song {
  const s = mkSong(name)
  s.pats.push(mkPat('Pattern 1', 0))
  list.forEach((x, i) => {
    s.sounds[x.id] = x
    if (!s.tracks[i]) s.tracks.push(mkTrack(`Track ${i + 1}`))
    s.clips.push(soundClip(s, x, 0, s.tracks[i].id))
  })
  return s
}
