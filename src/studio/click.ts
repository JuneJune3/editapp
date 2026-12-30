import { create } from 'zustand'
import { deck } from './deck'
import { drumBuffer } from './drums'

/** A click on every beat, only while playing here. It's never in an export. */
const useC = create<{ on: boolean }>(() => ({ on: false }))
export const useClickOn = () => useC(s => s.on)
let last = -1,
  timer: ReturnType<typeof setInterval> | undefined
export function setClick(on: boolean) {
  useC.setState({ on })
  clearInterval(timer)
  if (!on) return
  last = -1
  timer = setInterval(() => {
    const c = deck.ctx
    if (!deck.playing || !c) {
      last = -1
      return
    }
    const t = deck.time(),
      spb = 60 / deck.get().bpm,
      n = Math.floor(t) + 1,
      w = (n - t) * spb
    if (w < 0.06 && n !== last) {
      last = n
      const s = c.createBufferSource(),
        g = c.createGain()
      s.buffer = drumBuffer('rim')
      s.playbackRate.value = n % 4 ? 1 : 1.5
      g.gain.value = 0.5
      s.connect(g)
      g.connect(c.destination)
      s.start(c.currentTime + w)
    }
  }, 15)
}
