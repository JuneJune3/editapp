import { uid } from '../core/anim'
import { probe } from '../engine/media'
import { idb } from './platform'
import { edit } from './store'

/** Bring a file the app made itself (a logo, a sound, a cut-out) into the project, quietly. Returns its id. */
export async function importFile(f: File): Promise<string> {
  const a = await probe(uid('a'), f.name, { blob: f })
  await idb('media', 'readwrite', s => s.put(f, a.id))
  edit('Import', p => {
    p.assets[a.id] = a
  })
  return a.id
}
