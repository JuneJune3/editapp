import type { Asset, Comp, Layer } from '../core/types'
import { layerFromAsset, mkComp } from '../core/factory'

export interface BeatOpts {
  every: number
  w: number
  h: number
  fps: number
  maxDur?: number
}

/**
 * Cut your clips to a song: a new cut lands on every `every`-th beat, cycling through the clips
 * and moving forward through each one so repeats show new footage. Pure: returns a new comp.
 */
export function buildBeatEdit(song: Asset, clips: Asset[], beats: number[], o: BeatOpts): Comp {
  if (!clips.length) throw new Error('Add some clips or photos first.')
  const end = Math.min(song.dur, o.maxDur ?? 180)
  const bs = [...beats].filter(b => b > 0.05 && b < end - 0.1).sort((a, b) => a - b)
  if (bs.length < 2) throw new Error('No clear beats were found in that song.')
  const every = Math.max(1, Math.round(o.every))
  // cut points: the start, every n-th beat, the end
  const cuts = [0]
  for (let i = 0; i < bs.length; i += every) if (bs[i] - cuts[cuts.length - 1] > 0.12) cuts.push(bs[i])
  if (end - cuts[cuts.length - 1] > 0.12) cuts.push(end)
  else cuts[cuts.length - 1] = end
  const c = mkComp({ name: 'Beat edit', w: o.w, h: o.h, fps: o.fps, dur: end, auto: false })
  c.markers = bs.map(t => ({ t, kind: 'beat' as const }))
  const at = new Map<string, number>() // how far into each clip we've used
  const layers: Layer[] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i],
      b = cuts[i + 1],
      d = b - a,
      src = clips[i % clips.length]
    const l = layerFromAsset(src, c, a)
    if (src.kind === 'video') {
      let from = at.get(src.id) ?? Math.min(src.dur * 0.1, Math.max(0, src.dur - d))
      if (from + d > src.dur) from = 0 // used it all up: start the clip over
      l.start = a - from
      at.set(src.id, from + d)
      l.audio = false // the song is the sound
    }
    l.in = a
    l.out = b
    l.main = true
    layers.push(l)
  }
  const music = layerFromAsset(song, c, 0)
  music.out = end
  c.layers = [...layers, music]
  return c
}
