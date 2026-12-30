import { setting } from './settings'

/** Small sounds made on the spot, so there are no files to load. */
let ctx: AudioContext | null = null
const tone = (at: number, hz: number, len: number, vol = 0.12) => {
  const c = ctx!,
    o = c.createOscillator(),
    g = c.createGain()
  o.type = 'sine'
  o.frequency.value = hz
  o.connect(g)
  g.connect(c.destination)
  const t = c.currentTime + at
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(vol, t + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0008, t + len)
  o.start(t)
  o.stop(t + len + 0.02)
}
const ready = () => {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return true
  } catch {
    return false
  }
}
export const ping = () => {
  if (setting('sounds') && ready()) {
    tone(0, 880, 0.16)
    tone(0.09, 1318, 0.24)
  }
}
export const blip = (up: boolean) => {
  if (setting('sounds') && ready()) {
    tone(0, up ? 520 : 660, 0.12, 0.08)
    tone(0.08, up ? 780 : 440, 0.16, 0.08)
  }
}
let loop: ReturnType<typeof setInterval> | undefined
/** Ring until told to stop. The caller hears a soft tone, the person called hears a melody. */
export function ring(kind: 'in' | 'out') {
  hush()
  const play = () => {
    if (!setting('sounds') || !ready()) return
    if (kind === 'in') [659, 784, 988, 784].forEach((h, i) => tone(i * 0.16, h, 0.3, 0.15))
    else tone(0, 425, 0.9, 0.05)
  }
  play()
  loop = setInterval(play, kind === 'in' ? 2200 : 3200)
}
export const hush = () => {
  clearInterval(loop)
  loop = undefined
}
