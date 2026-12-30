import type { Project } from '../core/types'
import { io } from '../engine/media'
import { getData } from '../ui/platform'
import { Zip } from './zip'

/** A project with all of its clips in one file, to move to another device or keep safe. */
export async function packProject(
  p: Project,
  put: (b: Uint8Array<ArrayBuffer>) => Promise<unknown> | unknown,
  on: (done: number, total: number) => void,
  stopped: () => boolean,
): Promise<{ left: string[] }> {
  const z = new Zip(put),
    left: string[] = [],
    list = Object.values(p.assets),
    total = Math.max(
      1,
      list.reduce((n, a) => n + a.bytes, 0),
    )
  let done = 0
  const clean: Project = { ...p, assets: Object.fromEntries(list.map(a => [a.id, { ...a, path: undefined }])) }
  await z.add('project.json', new TextEncoder().encode(JSON.stringify(clean)))
  const names = new Set<string>()
  for (const c of Object.values(p.comps)) for (const l of c.layers) if (l.text) names.add(l.text.font)
  for (const f of await getData<string[]>('fonts', []))
    if (names.has(f)) {
      const d = await getData<string | null>('font-' + f, null)
      if (d)
        await z.add(
          `fonts/${f}`,
          Uint8Array.from(atob(d), c => c.charCodeAt(0)),
        )
    }
  for (const a of list) {
    if (stopped()) throw new Error('cancelled')
    const b = io.blobs.get(a.id),
      ext = a.name.match(/\.\w{1,5}$/)?.[0] ?? ''
    try {
      const src =
        b ??
        (a.path && io.files ? { size: await io.files.size(a.path), read: (s: number, e: number) => io.files!.read(a.path!, s, e) } : null)
      if (!src) {
        left.push(a.name)
        continue
      }
      const from = done
      await z.add(`media/${a.id}${ext}`, src, n => {
        if (stopped()) throw new Error('cancelled')
        done += n
        on(Math.min(done, total), total)
      })
      done = from + a.bytes
    } catch (e) {
      if (stopped() || !(a.path && !b)) throw e
      left.push(a.name)
    }
  }
  await z.end()
  return { left }
}
