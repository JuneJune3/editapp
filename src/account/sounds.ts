import { setting } from './settings'

/** Small sounds made on the spot, so there are no files to load. */
let ctx: AudioContext | null = null
const tone = (at: number, hz: number, len: number, vol = .12) => {
  const c = ctx!, o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = hz; o.connect(g); g.connect(c.destination)
  const t = c.currentTime + at; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .015); g.gain.exponentialRampToValueAtTime(.0008, t + len); o.start(t); o.stop(t + len + .02)
}
const ready = () => { try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); return true } catch { return false } }
export const ping = () => { if (setting('sounds') && ready()) { tone(0, 880, .16); tone(.09, 1318, .24) } }
export const blip = (up: boolean) => { if (setting('sounds') && ready()) { tone(0, up ? 520 : 660, .12, .08); tone(.08, up ? 780 : 440, .16, .08) } }
let loop: ReturnType<typeof setInterval> | undefined
/** Ring until told to stop. The caller hears a soft tone, the person called hears a melody. */
export function ring(kind: 'in' | 'out') {
  hush(); const play = () => { if (!setting('sounds') || !ready()) return; if (kind === 'in') [659, 784, 988, 784].forEach((h, i) => tone(i * .16, h, .3, .15)); else tone(0, 425, .9, .05) }
  play(); loop = setInterval(play, kind === 'in' ? 2200 : 3200)
}
export const hush = () => { clearInterval(loop); loop = undefined }
