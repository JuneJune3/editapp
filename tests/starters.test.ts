// The templates that come with the app are ordinary projects with empty spots, and every one of them holds together.
import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assetsOf } from '../src/core/mesh'
import { FX } from '../src/core/effects'
import { readLink } from '../src/cloud/linkparse'
import { CATS, spots, STARTERS, starterDoc } from '../src/templates/starters'
describe('ready-made templates', () => {
  it('there are plenty, in every kind, with their own names and pictures', () => {
    expect(STARTERS.length).toBeGreaterThanOrEqual(20)
    expect(new Set(STARTERS.map(s => s.id)).size).toBe(STARTERS.length)
    expect(new Set(STARTERS.map(s => s.name)).size).toBe(STARTERS.length)
    for (const c of CATS) expect(STARTERS.some(s => s.cat === c)).toBe(true)
    for (const s of STARTERS) {
      expect(readLink(`https://editapp.pages.dev/t/${s.id}`)).toEqual({ to: 'template', id: s.id })
      expect(existsSync(`public/tpl/${s.id}.mp4`), s.id).toBe(true)
      expect(existsSync(`public/tpl/${s.id}.jpg`), s.id).toBe(true)
    }
  })
  it.each(STARTERS.map(s => [s.id, s] as const))('%s is a sound project', (_id, s) => {
    const p = starterDoc(s.id)!,
      main = p.comps[p.order[0]],
      ids = new Set<string>()
    expect([main.w, main.h, main.dur]).toEqual([s.w, s.h, s.dur])
    expect(s.at).toBeLessThan(s.dur)
    expect(spots(p)).toBeGreaterThan(0)
    expect(Object.values(p.assets).every(a => a.bytes === 0 && !a.path)).toBe(true)
    const used = new Set<string>()
    for (const c of Object.values(p.comps))
      for (const l of c.layers) {
        expect(ids.has(l.id)).toBe(false)
        ids.add(l.id)
        expect(l.out).toBeGreaterThan(l.in)
        if (c === main) {
          expect(l.in).toBeGreaterThanOrEqual(0)
          expect(l.out).toBeLessThanOrEqual(s.dur + 1e-6)
        }
        for (const id of assetsOf(l)) {
          used.add(id)
          expect(p.assets[id]).toBeTruthy()
        }
        if (l.asset) {
          used.add(l.asset)
          expect(p.assets[l.asset]).toBeTruthy()
          if (l.type !== 'audio') expect(l.audio).toBe(false)
        }
        if (l.comp) expect(p.comps[l.comp]).toBeTruthy()
        for (const e of l.effects) {
          expect(FX[e.type], e.type).toBeTruthy()
          for (const k of Object.keys(e.p))
            expect(
              FX[e.type].params.some(q => q.id === k),
              `${e.type}.${k}`,
            ).toBe(true)
        }
        for (const q of [...Object.values(l.p), ...l.effects.flatMap(e => Object.values(e.p))])
          for (let i = 1; i < (q.k?.length ?? 0); i++) expect(q.k![i].t).toBeGreaterThan(q.k![i - 1].t)
      }
    expect([...used].sort()).toEqual(Object.keys(p.assets).sort())
    // the picture is never left empty: something covers every moment
    for (let t = 0; t < s.dur; t += 0.05)
      expect(
        main.layers.some(l => l.type !== 'adjust' && l.type !== 'audio' && l.type !== 'text' && l.in <= t + 1e-6 && l.out > t),
        `${s.id} at ${t.toFixed(2)}`,
      ).toBe(true)
  })
  it('gives a fresh copy every time', () => {
    const a = starterDoc('s-dump')!,
      b = starterDoc('s-dump')!
    expect(a.id).not.toBe(b.id)
    a.comps[a.order[0]].layers.length = 0
    expect(b.comps[b.order[0]].layers.length).toBeGreaterThan(5)
    expect(starterDoc('s-nothing')).toBeNull()
  })
})
