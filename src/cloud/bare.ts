import type { Asset, Project } from '../core/types'
import type { Op } from './ops'

/**
 * Where a clip sits on this computer (C:\Users\name\…) is nobody else's business and useless on another
 * device, so it's taken off everything that leaves, and put back on what comes in.
 */
const known = new WeakMap<Project, Project>()
export function bare(p: Project): Project {
  if (!Object.values(p.assets).some(a => a.path)) return p
  let b = known.get(p)
  if (!b) {
    b = {
      ...p,
      assets: Object.fromEntries(
        Object.entries(p.assets).map(([k, a]) => {
          const { path, ...r } = a
          void path
          return [k, r as Asset]
        }),
      ),
    }
    known.set(p, b)
  }
  return b
}
/** Put this device's own file locations back, from the copy of the project it had before. */
export function dress(p: Project, mine: Project | null | undefined): Project {
  if (!mine || !Object.values(mine.assets).some(a => a.path)) return p
  return {
    ...p,
    assets: Object.fromEntries(
      Object.entries(p.assets).map(([k, a]) => [k, !a.path && mine.assets[k]?.path ? { ...a, path: mine.assets[k].path } : a]),
    ),
  }
}
/** The same for a list of changes. */
export function bareOps(ops: Op[]): Op[] {
  return ops.flatMap(q => {
    if (q.p[0] !== 'assets' || q.o === 'sort') return [q]
    if (q.p[2] === 'path') return []
    if (q.o === 'set' && q.p.length === 2 && (q.v as Asset)?.path) {
      const { path, ...r } = q.v as Asset
      void path
      return [{ ...q, v: r }]
    }
    return [q]
  })
}
