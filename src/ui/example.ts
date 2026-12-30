import { uid } from '../core/anim'
import type { Asset } from '../core/types'
import { probe } from '../engine/media'
import { openNew } from './library'
import { idb } from './platform'
import { EXAMPLE, NAMES, sampleProject } from './sample'
import { fail, seek } from './store'

/** Opens the example, with its pictures. */
export async function openSample() {
  try {
    const pics: Record<string, Asset> = {}
    await Promise.all(
      EXAMPLE.map(async n => {
        const r = await fetch(`./ex/${n}.jpg`)
        if (!r.ok) throw new Error('The example couldn’t be loaded. Check your internet and try again.')
        const f = new File([await r.blob()], `${NAMES[n]}.jpg`, { type: 'image/jpeg' }),
          a = await probe(uid('a'), f.name, { blob: f })
        await idb('media', 'readwrite', s => s.put(f, a.id))
        pics[n] = a
      }),
    )
    // past the first half second, which is still coming into focus
    openNew(sampleProject(pics))
    seek(0.9)
  } catch (e) {
    fail(e)
  }
}
