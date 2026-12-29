/** Every drum is a formula, so there's nothing to download and nothing to license. */
export const SR = 48000
type F = (t: number, i: number) => number
const TAU = Math.PI * 2
/** The same noise every time, so a song always sounds the same. */
function noise(seed: number) { let s = seed * 7919 + 1; return () => { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x6d2b79f5 | 0; return ((s ^ s >>> 14) >>> 0) / 2147483648 - 1 } }
const env = (t: number, a: number, d: number) => t < a ? t / a : Math.exp(-(t - a) / d)
/** Phase of a tone that slides from f0 to f1. */
const slide = (t: number, f0: number, f1: number, k: number) => TAU * (f1 * t + (f0 - f1) * k * (1 - Math.exp(-t / k)))
/** Simple filters that keep their own memory. */
function band(f: number, q: number) { const g = Math.tan(Math.PI * Math.min(f, SR * .45) / SR), k = 1 / q; let a = 0, b = 0; return (x: number) => { const h = (x - (k + g) * a - b) / (1 + g * (g + k)), bp = g * h + a, lp = g * bp + b; a = g * h + bp; b = g * bp + lp; return { h, b: bp, l: lp } } }
const make = (len: number, f: () => F, drive = 1): Float32Array<ArrayBuffer> => { const n = Math.round(len * SR), o = new Float32Array(n), g = f(); let m = 0; for (let i = 0; i < n; i++) { o[i] = Math.tanh(g(i / SR, i) * drive); m = Math.max(m, Math.abs(o[i])) } const k = .92 / (m || 1), e = Math.min(n, 400); for (let i = 0; i < n; i++) o[i] *= k * Math.min(1, (n - i) / e); return o }
const metal = [2.0, 3.01, 4.16, 5.43, 6.79, 8.21]
const hats = (len: number, d: number, tone = 320, seed = 3) => make(len, () => { const n = noise(seed), hp = band(7600, .8); return t => { let s = 0; for (const m of metal) s += Math.sin(TAU * tone * m * t * 2.1) > 0 ? 1 : -1; return hp(s * .16 + n() * .7).h * env(t, .0005, d) } }, 1.3)
interface Drum { name: string; group: 'Kicks' | 'Snares and claps' | 'Hats and cymbals' | 'Percussion' | 'Effects'; make(): Float32Array<ArrayBuffer>; /** notes play it higher or lower */ keys?: boolean }
export const DRUMS: Record<string, Drum> = {
  kick: { name: 'Kick', group: 'Kicks', make: () => make(.45, () => { const n = noise(1); return t => Math.sin(slide(t, 190, 48, .035)) * env(t, .001, .16) + n() * env(t, .0004, .004) * .5 }, 1.7) },
  kickhard: { name: 'Hard kick', group: 'Kicks', make: () => make(.5, () => { const n = noise(2); return t => Math.tanh(Math.sin(slide(t, 340, 52, .022)) * 3) * env(t, .0005, .17) + n() * env(t, .0004, .006) }, 2.2) },
  kicksoft: { name: 'Soft kick', group: 'Kicks', make: () => make(.4, () => t => Math.sin(slide(t, 120, 50, .03)) * env(t, .004, .13)) },
  kicklofi: { name: 'Dusty kick', group: 'Kicks', make: () => make(.38, () => { const n = noise(5), lp = band(1700, .7); return t => lp(Math.sin(slide(t, 150, 58, .03)) * env(t, .002, .11) + n() * .05 * env(t, .001, .14)).l }, 2.4) },
  '808': { name: '808 bass', group: 'Kicks', keys: true, make: () => make(2.4, () => t => Math.sin(slide(t, 180, 65.41, .028)) * env(t, .002, .85), 1.9) },
  snare: { name: 'Snare', group: 'Snares and claps', make: () => make(.4, () => { const n = noise(7), bp = band(1900, .6); return t => (Math.sin(slide(t, 260, 182, .02)) * env(t, .0006, .06) * .9 + bp(n()).h * env(t, .0006, .1) * .75) }, 1.6) },
  snaretrap: { name: 'Sharp snare', group: 'Snares and claps', make: () => make(.42, () => { const n = noise(9), bp = band(3300, .8); return t => Math.sin(slide(t, 420, 230, .012)) * env(t, .0004, .035) + bp(n()).h * env(t, .0004, .12) * .8 }, 1.9) },
  snarelofi: { name: 'Dusty snare', group: 'Snares and claps', make: () => make(.36, () => { const n = noise(10), lp = band(4200, .7); return t => lp(Math.sin(slide(t, 230, 175, .02)) * env(t, .001, .07) + n() * env(t, .001, .09) * .8).l }, 1.7) },
  clap: { name: 'Clap', group: 'Snares and claps', make: () => make(.42, () => { const n = noise(11), bp = band(1500, 1.4); return t => { const c = [0, .011, .022, .031].reduce((s, d, i) => s + (t >= d ? Math.exp(-(t - d) / (i === 3 ? .085 : .0045)) : 0), 0); return bp(n()).b * c } }, 2) },
  snap: { name: 'Finger snap', group: 'Snares and claps', make: () => make(.22, () => { const n = noise(12), bp = band(2300, 4); return t => bp(n()).b * (env(t, .0004, .02) + (t > .012 ? Math.exp(-(t - .012) / .03) : 0)) }, 2) },
  rim: { name: 'Rim', group: 'Snares and claps', make: () => make(.12, () => t => (Math.sin(TAU * 1720 * t) + Math.sin(TAU * 820 * t) * .8) * env(t, .0003, .014), 1.4) },
  hat: { name: 'Closed hat', group: 'Hats and cymbals', make: () => hats(.12, .022) },
  hattight: { name: 'Tight hat', group: 'Hats and cymbals', make: () => hats(.07, .011, 410, 4) },
  open: { name: 'Open hat', group: 'Hats and cymbals', make: () => hats(.6, .16) },
  ride: { name: 'Ride', group: 'Hats and cymbals', make: () => make(1.6, () => { const n = noise(14), hp = band(5200, .8); return t => { let s = 0; for (const m of metal) s += Math.sin(TAU * 430 * m * t); return s * .12 * env(t, .001, .5) + hp(n()).h * env(t, .001, .3) * .3 } }) },
  crash: { name: 'Crash', group: 'Hats and cymbals', make: () => make(2.4, () => { const n = noise(15), hp = band(3800, .7); return t => { let s = 0; for (const m of metal) s += Math.sin(TAU * 517 * m * t) > 0 ? 1 : -1; return hp(s * .1 + n()).h * env(t, .002, .55) } }) },
  shaker: { name: 'Shaker', group: 'Hats and cymbals', make: () => make(.16, () => { const n = noise(16), bp = band(6800, 1.1); return t => bp(n()).b * Math.sin(Math.min(1, t / .13) * Math.PI) }, 1.5) },
  tomlow: { name: 'Low tom', group: 'Percussion', make: () => make(.6, () => t => Math.sin(slide(t, 150, 88, .06)) * env(t, .001, .2), 1.4) },
  tomhigh: { name: 'High tom', group: 'Percussion', make: () => make(.45, () => t => Math.sin(slide(t, 260, 165, .05)) * env(t, .001, .14), 1.4) },
  conga: { name: 'Conga', group: 'Percussion', make: () => make(.4, () => { const n = noise(17); return t => (Math.sin(slide(t, 340, 292, .015)) + Math.sin(TAU * 610 * t) * .25) * env(t, .0008, .1) + n() * env(t, .0004, .004) * .4 }) },
  cowbell: { name: 'Cowbell', group: 'Percussion', keys: true, make: () => make(.5, () => { const bp = band(1500, 1.1); return t => bp((Math.sin(TAU * 540 * t) > 0 ? 1 : -1) + (Math.sin(TAU * 800 * t) > 0 ? 1 : -1)).b * (env(t, .0005, .035) * .7 + env(t, .0005, .14) * .5) }, 1.5) },
  wood: { name: 'Wood block', group: 'Percussion', make: () => make(.16, () => t => Math.sin(slide(t, 1250, 1020, .008)) * env(t, .0004, .03)) },
  tamb: { name: 'Tambourine', group: 'Percussion', make: () => make(.3, () => { const n = noise(18), hp = band(8200, 1); return t => hp(n()).h * (env(t, .001, .03) + env(Math.max(0, t - .025), .001, .07) * .5) + Math.sin(TAU * 9300 * t) * env(t, .001, .05) * .2 }) },
  zap: { name: 'Zap', group: 'Effects', make: () => make(.4, () => t => Math.sin(slide(t, 3600, 60, .05)) * env(t, .001, .11), 1.5) },
  riser: { name: 'Riser', group: 'Effects', make: () => make(3.6, () => { const n = noise(20), a = noise(21); let ph = 0, y = 0; return t => { const u = t / 3.6; ph += (180 + 2400 * u * u) / SR; y += (n() - y) * (.02 + u * u * .6); return (y * 1.6 + Math.sin(TAU * ph) * .25 + a() * .02) * u * u } }) },
  impact: { name: 'Impact', group: 'Effects', make: () => make(3, () => { const n = noise(22); let y = 0; return t => { y += (n() - y) * (.03 + .4 * Math.exp(-t / .12)); return Math.sin(slide(t, 130, 31, .1)) * env(t, .002, .6) + y * env(t, .001, .5) * 1.3 } }, 2) },
  crackle: { name: 'Vinyl crackle', group: 'Effects', make: () => make(4, () => { const n = noise(23), m = noise(24); let y = 0; return () => { const p = m() > .9994 ? n() * 6 : 0; y = y * .72 + p; return y + n() * .035 } }) },
}
const done = new Map<string, AudioBuffer>()
export function drumBuffer(id: string): AudioBuffer { let b = done.get(id); if (!b) { const d = (DRUMS[id] ?? DRUMS.kick).make(); b = new AudioBuffer({ length: d.length, numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(d, 0); done.set(id, b) } return b }
/** Drums that play notes are tuned to this key. */
export const DRUM_ROOT = 36
