import { uid } from '../core/anim'
import { layerFromAsset, pr } from '../core/factory'
import type { Asset, Comp, Layer } from '../core/types'
import { importFile } from '../ui/addfile'
import { get } from '../ui/store'
import { soundFile, SOUNDS } from './sounds'

/** The file for a sound, added to the project once however often it's used. */
export async function soundAsset(id: string): Promise<Asset> {
  const name = SOUNDS[id].name + '.wav',
    old = Object.values(get().project.assets).find(a => a.name === name && a.kind === 'audio')
  const k = old?.id ?? (await importFile(soundFile(id)))
  return get().project.assets[k]
}
/** Layers that make a sound land on these moments. */
export const soundsAt = (c: Comp, a: Asset, id: string, times: number[], vol = 70): Layer[] =>
  times
    .map(t => {
      const l = layerFromAsset(a, c, 0),
        s = t - SOUNDS[id].at
      l.id = uid('l')
      l.start = s
      l.in = Math.max(0, s)
      l.out = Math.min(c.dur, s + a.dur)
      l.p.volume = pr(vol)
      return l
    })
    .filter(l => l.out - l.in > 0.03)
