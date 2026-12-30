import { mkComp, mkLayer, fitScale, pr } from '../core/factory'
import type { Comp, Project } from '../core/types'

/** Gives everything in a template new names, so the same one can be used twice in an edit. */
function fresh(p: Project, n: number): Project {
  const to = new Map(
      [...Object.keys(p.assets), ...Object.keys(p.comps), ...Object.values(p.comps).flatMap(c => c.layers.map(l => l.id))].map(id => [
        id,
        `j${n}-${id}`,
      ]),
    ),
    re = <T>(v: T): T => JSON.parse(JSON.stringify(v), (_k, x) => (typeof x === 'string' && to.has(x) ? to.get(x) : x)),
    keys = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [to.get(k)!, re(v)]))
  return { ...p, assets: keys(p.assets), comps: keys(p.comps), order: p.order.map(id => to.get(id)!) }
}
/** Several templates as one edit, one after the other in the order they were picked. The first one decides the shape; each stays a part of its own that can be opened, moved or cut. */
export function joinDocs(list: { name: string; doc: Project }[]): Project {
  const parts = list.map((x, i) => ({ name: x.name, p: fresh(x.doc, i + 1) })),
    a = parts[0].p.comps[parts[0].p.order[0]],
    main: Comp = mkComp({ name: 'Main', w: a.w, h: a.h, fps: a.fps, bg: a.bg, shutter: a.shutter, layers: [] }),
    out: Project = {
      format: 1,
      id: 'join',
      name: list
        .map(x => x.name)
        .join(' + ')
        .slice(0, 60),
      assets: {},
      comps: {},
      order: [main.id],
    }
  let t = 0
  for (const { name, p } of parts) {
    const c = p.comps[p.order[0]]
    c.name = name
    // a part inside an edit has no background of its own, so it gets one it can keep
    if (c.bg.some(v => v > 0)) {
      const s = mkLayer('solid', c, { name: 'Background', out: c.dur })
      s.p.fill = pr([...c.bg])
      c.layers.push(s)
    }
    const l = mkLayer('comp', main, { name, comp: c.id, start: t, in: t, out: t + c.dur, audio: true, main: true }, [c.w, c.h]),
      k = fitScale(main, c.w, c.h, Math.abs(c.w / c.h - main.w / main.h) < 0.08)
    l.p.scale = pr([k, k, 100])
    for (const x of Object.values(p.assets)) x.name = `${name}, ${x.name}`.slice(0, 60)
    main.layers.push(l)
    Object.assign(out.assets, p.assets)
    Object.assign(out.comps, p.comps)
    out.order.push(...p.order)
    t += c.dur
  }
  main.dur = t
  main.work = [0, t]
  out.comps = { [main.id]: main, ...out.comps }
  return out
}
