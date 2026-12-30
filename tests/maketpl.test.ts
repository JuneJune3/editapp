// Making a template from an edit, and looking over one that somebody else made.
import { describe, expect, it } from 'vitest'
import { safeDoc, spotsOf, toTemplateDoc, wordsOf } from '../src/templates/doc'
import { starterDoc, STARTERS } from '../src/templates/starters'
import type { Project } from '../src/core/types'
const copy = (p: Project): Project => JSON.parse(JSON.stringify(p))
describe('making a template', () => {
  it('uses the names given to the spots, and keeps the words that were unticked', () => {
    const p = starterDoc('s-dump')!,
      c = p.comps[p.order[0]],
      spots = spotsOf(p, c.id),
      words = wordsOf(c)
    expect(spots.length).toBeGreaterThan(3)
    expect(spots[0].at).toBeLessThanOrEqual(spots[1].at)
    const { doc } = toTemplateDoc(p, c.id, { names: { [spots[0].id]: '  My dog ', [spots[1].id]: '   ' }, fixed: [words[0].id] }),
      a = Object.values(doc.assets),
      main = doc.comps[doc.order[0]]
    expect(a[0].name).toBe('My dog')
    expect(a[1].name).toMatch(/2$/)
    expect(wordsOf(main).length).toBe(words.length - 1)
    expect(wordsOf(main, true).length).toBe(words.length)
    expect(wordsOf(c).length).toBe(words.length)
    const priv = starterDoc('s-dump')!,
      pc = priv.comps[priv.order[0]]
    for (const l of pc.layers) if (l.asset) l.name = 'my-street-12.mov'
    for (const x of Object.values(priv.assets)) x.name = 'my-street-12.mov'
    expect(JSON.stringify(toTemplateDoc(priv, pc.id).doc)).not.toContain('my-street')
    // and it can be let go again when someone makes a new one from it
    expect(wordsOf(toTemplateDoc(doc, main.id, { fixed: [] }).doc.comps[main.id]).length).toBe(words.length)
  })
  it('lets every ready-made one through unchanged', () => {
    for (const s of STARTERS) {
      const p = starterDoc(s.id)!,
        q = safeDoc(copy(p))
      expect(q.comps).toEqual(p.comps)
      expect(Object.keys(q.assets)).toEqual(Object.keys(p.assets))
    }
  })
  it('takes files and links to other people out', () => {
    const p = starterDoc('s-quote')! as any,
      id = Object.keys(p.assets)[0]
    p.assets[id].path = 'C:/Users/me/secret.mp4'
    p.assets[id].bytes = 99
    p.from = { id: 'x', name: 'y', by: 'z' }
    p.room = 'abc'
    const c = p.comps[p.order[0]]
    c.talk = [{}]
    c.parts = [{}]
    c.cover = { t: 0, pic: 'data:image/jpeg;base64,x' }
    const q = safeDoc(p) as any
    expect(q.assets[id].path).toBeUndefined()
    expect(q.assets[id].bytes).toBe(0)
    expect(q.from).toBeUndefined()
    expect(q.room).toBeUndefined()
    expect(q.comps[q.order[0]].talk).toBeUndefined()
    expect(q.comps[q.order[0]].parts).toBeUndefined()
    expect(q.comps[q.order[0]].cover).toBeUndefined()
  })
  it('refuses anything that could freeze a phone', () => {
    const copyOf = (x: any) => JSON.parse(JSON.stringify(x)),
      try1 = (f: (p: any, c: any) => void) => () => {
        const p = starterDoc('s-quote')!
        f(p, p.comps[p.order[0]])
        safeDoc(p)
      }
    for (const f of [
      (_: any, c: any) => {
        c.w = 100000
      },
      (_: any, c: any) => {
        c.fps = 0
      },
      (_: any, c: any) => {
        c.dur = 1e9
      },
      (_: any, c: any) => {
        c.dur = 'x'
      },
      (_: any, c: any) => {
        c.layers = Array(2000).fill(c.layers[0])
      },
      (_: any, c: any) => {
        c.layers[0].comp = c.id
      },
      (_: any, c: any) => {
        c.layers[0].comp = 'gone'
      },
      (_: any, c: any) => {
        c.layers = 'no'
      },
      (p: any) => {
        p.order = ['nope']
      },
      (p: any) => {
        p.comps = {}
      },
    ])
      expect(try1(f)).toThrow('can’t be opened')
    const p = starterDoc('s-quote')! as any,
      c = p.comps[p.order[0]]
    p.comps.a = { ...copyOf(c), id: 'a', layers: [{ ...copyOf(c).layers[0], comp: 'b' }] }
    p.comps.b = { ...copyOf(c), id: 'b', layers: [{ ...copyOf(c).layers[0], comp: 'a' }] }
    expect(() => safeDoc(p)).toThrow('can’t be opened')
  })
})
