import { uid } from '../core/anim'

/** Songs count time in beats. A step is a quarter of one, so a bar of four has sixteen. */
export interface Song {
  v: 1
  id: string
  name: string
  bpm: number
  /** 0 to 1: how late every second step lands */ swing: number
  /** root note (0 is C) and scale the keys are colored for */ root: number
  scale: string
  chans: Chan[]
  pats: Pat[]
  tracks: Track[]
  ins: Insert[]
  clips: Clip[]
  sounds: Record<string, Sound>
  loop: [number, number] | null
  /** the editing project this sound belongs to, when it was opened from one */
  from?: { project: string; comp: string; layer?: string; at: number }
}
export interface Sound {
  id: string
  name: string
  dur: number
  /** loudest points for drawing, 60 pairs a second */ peaks?: Int8Array
  bytes: number
}
export interface Chan {
  id: string
  name: string
  c: number
  kind: 'drum' | 'synth' | 'sound'
  inst: string
  p: Record<string, number>
  sound?: string
  vol: number
  pan: number
  mute: boolean
  solo: boolean
  /** semitones */ tune: number
  out: string
}
export interface Note {
  id: string
  t: number
  d: number
  k: number
  v: number
}
/** `len` counts steps. A drum row holds how hard each step hits, 0 for off. */
export interface Pat {
  id: string
  name: string
  c: number
  len: number
  steps: Record<string, number[]>
  notes: Record<string, Note[]>
}
export interface Track {
  id: string
  name: string
  mute: boolean
  solo: boolean
}
export type Tone = 'auto' | 'tape' | 'keep'
export interface Clip {
  id: string
  track: string
  kind: 'pat' | 'sound'
  ref: string
  at: number
  len: number
  /** beats (pattern) or seconds of the finished sound (sound) cut from the front */ off: number
  gain: number
  fadeIn?: number
  fadeOut?: number
  mute?: boolean
  name?: string
  // only for sounds
  in: number
  out: number
  /** 1 is the recorded speed */ speed: number
  tone: Tone
  semi: number
  rev: boolean
  /** pull the song's beat over it: its own tempo, when known */ bpm?: number
  ins: string
}
export interface Fx {
  id: string
  type: string
  on: boolean
  p: Record<string, number>
}
export interface Insert {
  id: string
  name: string
  c: number
  vol: number
  pan: number
  mute: boolean
  solo: boolean
  fx: Fx[]
}

/** Colors for channels, patterns and mixer strips: EditApp's own warm set. */
export const HUES = ['#ff6b45', '#ffb03a', '#f2e05a', '#8fd45e', '#3fcf9b', '#3ec7df', '#5a9bff', '#8d7bff', '#d06bf0', '#ff6fa8']
export const MASTER = 'master'
export const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
export const SCALES: Record<string, number[]> = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  'Harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  'Major pentatonic': [0, 2, 4, 7, 9],
  'Minor pentatonic': [0, 3, 5, 7, 10],
  Blues: [0, 3, 5, 6, 7, 10],
  'All notes': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
}
export const noteName = (k: number) => NOTES[((k % 12) + 12) % 12] + (Math.floor(k / 12) - 1)
export const inScale = (s: Song, k: number) => (SCALES[s.scale] ?? SCALES['All notes']).includes((((k - s.root) % 12) + 12) % 12)

export const mkInsert = (name: string, c = 0): Insert => ({ id: uid('i'), name, c, vol: 0, pan: 0, mute: false, solo: false, fx: [] })
export const mkTrack = (name: string): Track => ({ id: uid('t'), name, mute: false, solo: false })
export const mkPat = (name: string, c: number, len = 16): Pat => ({ id: uid('p'), name, c, len, steps: {}, notes: {} })
export const mkChan = (kind: Chan['kind'], inst: string, name: string, c: number, out = MASTER): Chan => ({
  id: uid('c'),
  name,
  c,
  kind,
  inst,
  p: {},
  vol: 0.8,
  pan: 0,
  mute: false,
  solo: false,
  tune: 0,
  out,
})
export function mkSong(name: string): Song {
  const s: Song = {
    v: 1,
    id: uid('s'),
    name,
    bpm: 120,
    swing: 0,
    root: 0,
    scale: 'Minor',
    chans: [],
    pats: [],
    tracks: Array.from({ length: 6 }, (_, i) => mkTrack(`Track ${i + 1}`)),
    ins: [{ ...mkInsert('Master'), id: MASTER }],
    clips: [],
    sounds: {},
    loop: null,
  }
  return s
}
const row = (s: string) => [...s.replace(/\s/g, '')].map(c => (c === 'X' ? 1 : c === 'x' ? 0.8 : c === 'o' ? 0.5 : c === '-' ? 0.3 : 0))
/** Drum rhythms to start from. One letter a step: X hard, x normal, o soft, - barely. */
export const GROOVES: Record<string, { bpm: number; swing?: number; rows: Record<string, string> }> = {
  'Boom bap': { bpm: 88, swing: 0.28, rows: { kick: 'X..o..x...X..... ', snare: '....X.......X..-', hat: 'x.x.x.x.x.x.x.xo' } },
  Trap: { bpm: 140, rows: { kick: 'X......x..x.....', clap: '........X.......', hat: 'x.x.x.x.xoxox.xx', '808': 'X......x..x.....' } },
  House: { bpm: 124, rows: { kick: 'X...X...X...X...', clap: '....x.......x...', open: '..x...x...x...x.', hat: 'x.o.x.o.x.o.x.o.' } },
  Phonk: { bpm: 130, rows: { kick: 'X..X..X.X..X..X.', snare: '....X.......X...', cowbell: 'x..x..x.x.x..x.x', hat: 'x.x.x.x.x.x.x.x.' } },
  'Drum and bass': {
    bpm: 174,
    rows: { kick: 'X.........X.....', snare: '....X.......X...', hat: 'x.x.x.x.x.x.x.x.', shaker: '.o.o.o.o.o.o.o.o' },
  },
  'Lo-fi': {
    bpm: 78,
    swing: 0.4,
    rows: { kick: 'X.....o.x.......', snare: '....x.......x...', hat: 'o.x.o.x.o.x.o.xo', rim: '.......o......o.' },
  },
  Reggaeton: { bpm: 94, rows: { kick: 'X...X...X...X...', snare: '...x..x....x..x.', hat: 'x.x.x.x.x.x.x.x.' } },
  Drill: { bpm: 142, rows: { kick: 'X.....x....X....', snare: '......X.......X.', hat: 'x..x..x.x..x..xo', '808': 'X.....x....X....' } },
}
export const grooveRow = (g: string, k: string) => row(GROOVES[g].rows[k] ?? '')
/** How long the song is, in beats. */
export const songLen = (s: Song) => Math.max(0, ...s.clips.map(c => c.at + c.len))
export const secs = (s: Song, beats: number) => (beats * 60) / s.bpm
export const beats = (s: Song, sec: number) => (sec * s.bpm) / 60
/** A sound clip's length at its speed, in seconds. */
export const soundLen = (c: Clip) => (c.out - c.in) / c.speed
export const barsAt = (b: number) => {
  const e = b + 1e-4
  return `${Math.floor(e / 4) + 1}.${Math.floor(e % 4) + 1}.${Math.floor((e % 1) * 4) + 1}`
}
