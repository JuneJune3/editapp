import * as O from './ops'
import { mkAdjust } from './adjust'
import { act, doc, edit, fail, pset, ps, say, setOpt } from './store'
import { patch } from './doc'
import type { Item } from '../ui/bits'

/** Recording what's done and playing it back on another picture. A step is a menu command, or one of the commands below with its settings. */
export type Step = { m: string[] } | { c: keyof typeof CMDS; a: any[] }
export interface Action {
  id: string
  name: string
  steps: Step[]
  built?: boolean
}
export const CMDS = {
  filter: (id: string, p: any, o?: any) => O.applyFilter(id, p, o),
  adjust: (k: any, v: any) => O.applyAdjust(mkAdjust(k, v)),
  newAdjust: (k: any, v: any) => O.newAdjust(k, v),
  fill: (p: any, label: string, o: any) => O.fillWith(p, label, o),
  newFill: (p: any, n?: string) => O.newFill(p, n),
  layer: (v: any, label = 'Layer') => edit(label, d => patch(d, d.act, l => ({ ...l, ...v }))),
  styles: (fx: any) => O.setStyles(fx),
  name: (n: string) => edit('Rename Layer', d => patch(d, d.act, l => ({ ...l, name: n }))),
  imageSize: (w: number, h: number, how: any, st: boolean) => O.imageSize(w, h, how, st),
  canvas: (w: number, h: number, x: number, y: number, c: any) => O.canvasSize(w, h, x, y, c),
  sel: (k: any, v: number) => O.modSel(k, v),
  stroke: (n: number, pos: any, c: any, op: number, b: any) => O.strokeSel(n, pos, c, op, b),
  aware: () => O.contentAware(),
  stamp: () => O.stamp(),
  dup: () => O.dup(),
  select: (i: number) => {
    const l = doc().layers[i]
    if (l) edit('Pick Layer', d => ({ ...d, act: [l.id], on: 'pix' }), { dirty: [0, 0, 0, 0] })
  },
}
export const rec: { on: Action | null } = { on: null }
/** Do something and, when recording, remember it. */
export function cmd<K extends keyof typeof CMDS>(c: K, ...a: Parameters<(typeof CMDS)[K]>): void {
  if (rec.on) {
    rec.on.steps.push({ c, a: JSON.parse(JSON.stringify(a)) })
    pset(s => ({ tick: s.tick + 1 }))
  }
  const r = (CMDS[c] as any)(...a)
  if (r?.catch) r.catch(fail)
}
const SKIP = /^(File|Window|View|Help)$|Undo|Redo|History|Shortcut/
export const noteMenu = (path: string[]) => {
  if (rec.on && !path.some(p => SKIP.test(p)) && !path[path.length - 1].endsWith('…')) {
    rec.on.steps.push({ m: path })
    pset(s => ({ tick: s.tick + 1 }))
  }
}
export async function runAction(a: Action) {
  const was = rec.on
  rec.on = null
  pset({ busy: a.name })
  try {
    const { menus } = await import('./ui/menus')
    for (const s of a.steps) {
      if ('c' in s) await (CMDS[s.c] as any)(...s.a)
      else {
        let items: Item[] = menus().map(([n, f]) => ({ label: n, sub: f() })),
          it: any
        for (const p of s.m) {
          it = items.find((x: any) => x && x !== '-' && x.label === p)
          items = it?.sub ?? []
        }
        if (!it || it.off) throw new Error(`“${s.m.join(' › ')}” can’t run here.`)
        it.run?.()
      }
      await new Promise(r => setTimeout(r, 0))
    }
  } catch (e) {
    fail(e)
  } finally {
    pset({ busy: null })
    rec.on = was
  }
}
const top = (fx: Step[]): Step[] => [{ c: 'stamp', a: [] }, ...fx]
/** Ready-made ones, built from the same steps people use in tutorials. */
export const BUILT: Action[] = [
  {
    id: 'a-dream',
    name: 'Dreamy Glow',
    steps: top([
      { c: 'name', a: ['Dreamy Glow'] },
      { c: 'filter', a: ['gaussian', { r: 24 }] },
      { c: 'layer', a: [{ blend: 'softlight', op: 70 }, 'Blending Change'] },
    ]),
  },
  {
    id: 'a-pop',
    name: 'Crisp Pop',
    steps: top([
      { c: 'name', a: ['Crisp Pop'] },
      { c: 'filter', a: ['highpass', { r: 3 }] },
      { c: 'layer', a: [{ blend: 'overlay' }, 'Blending Change'] },
    ]),
  },
  {
    id: 'a-drama',
    name: 'Dramatic Portrait',
    steps: [
      { c: 'newAdjust', a: ['bw', {}] },
      { c: 'layer', a: [{ blend: 'softlight', op: 60 }, 'Blending Change'] },
      {
        c: 'newAdjust',
        a: [
          'curves',
          {
            rgb: [
              [0, 0],
              [70, 50],
              [190, 206],
              [255, 255],
            ],
          },
        ],
      },
      { c: 'newAdjust', a: ['vibrance', { vib: -18, sat: -6 }] },
    ],
  },
  {
    id: 'a-duo',
    name: 'Double Tone',
    steps: [
      {
        c: 'newAdjust',
        a: [
          'gradmap',
          {
            grad: {
              stops: [
                { at: 0, c: [0.13, 0.04, 0.36] },
                { at: 0.55, c: [0.93, 0.25, 0.42] },
                { at: 1, c: [1, 0.86, 0.55] },
              ],
              alpha: [
                { at: 0, a: 1 },
                { at: 1, a: 1 },
              ],
            },
            rev: false,
          },
        ],
      },
    ],
  },
  {
    id: 'a-old',
    name: 'Old Photo',
    steps: [
      { c: 'newAdjust', a: ['huesat', { colorize: true, col: [34, 22, 2] }] },
      { c: 'layer', a: [{ op: 72 }, 'Opacity'] },
      {
        c: 'newAdjust',
        a: [
          'curves',
          {
            rgb: [
              [0, 32],
              [70, 74],
              [190, 196],
              [255, 236],
            ],
          },
        ],
      },
      ...top([
        { c: 'name', a: ['Grain'] },
        { c: 'filter', a: ['addnoise', { a: 7, mono: true, md: 'gaussian' }] },
      ]),
    ],
  },
  {
    id: 'a-comic',
    name: 'Comic Book',
    steps: top([
      { c: 'name', a: ['Comic'] },
      { c: 'filter', a: ['posteredges', {}] },
      { c: 'newAdjust', a: ['posterize', { n: 6 }] },
      { c: 'newAdjust', a: ['vibrance', { vib: 30, sat: 22 }] },
    ]),
  },
  {
    id: 'a-pencil',
    name: 'Pencil Drawing',
    steps: top([
      { c: 'name', a: ['Drawing'] },
      { c: 'adjust', a: ['huesat', { master: [0, -100, 0] }] },
      { c: 'dup', a: [] },
      { c: 'adjust', a: ['invert', {}] },
      { c: 'filter', a: ['gaussian', { r: 14 }] },
      { c: 'layer', a: [{ blend: 'colordodge' }, 'Blending Change'] },
    ]),
  },
]
export { act, ps, say, setOpt }
