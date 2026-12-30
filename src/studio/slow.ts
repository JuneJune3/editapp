import type { Tone } from './song'

/**
 * What a speed does to a sound. Slowing a song the old way drags its pitch down with it: past a point voices turn to mud.
 * "Auto" lets the pitch follow for the first bit, which is the part people like, and holds it back after that, then
 * brings back the brightness that slowing takes away and clears the low mids it piles up.
 */
export interface Turn {
  /** how much longer the sound is made without changing its pitch */ stretch: number
  /** how fast that is then played, which moves the pitch */ rate: number
  mud: number
  air: number
  low: number
  /** the change in pitch, in semitones */ semis: number
}
export function turn(speed: number, tone: Tone, semi = 0): Turn {
  const n = 12 * Math.log2(speed),
    d = Math.abs(n),
    held = tone === 'keep' ? 0 : tone === 'tape' ? n : Math.sign(n) * (d <= 1 ? d : 1 + (d - 1) * 0.28),
    semis = held + semi,
    rate = 2 ** (semis / 12),
    stretch = rate / speed,
    down = Math.max(0, -semis),
    up = Math.max(0, semis)
  const a = tone === 'auto' ? 1 : 0
  return {
    stretch,
    rate,
    semis,
    mud: a * -Math.min(5, down * 0.9),
    air: a * (Math.min(6, down * 1.3) - Math.min(4, up * 0.8)),
    low: a * Math.min(3, up * 0.8),
  }
}
