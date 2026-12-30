import { expect, it } from 'vitest'
import { EFFECTS, FX } from '../src/core/effects'
import { curve, FILTER_CATS, FILTERS, table } from '../src/core/filters'
import { MORE } from '../src/engine/fxmore'
it('filters keep the number that projects saved', () => {
  expect(FILTERS.slice(0, 12).map(f => f.name)).toEqual([
    'Teal & orange',
    'Faded film',
    'Cold steel',
    'Golden hour',
    'Bleach bypass',
    'Noir',
    'Neon night',
    'Crisp HDR',
    'Warm Film',
    'Cool Film',
    'Slide Film',
    'Cross Processed',
  ])
  for (const [i, n] of [
    [12, 'Night'],
    [24, 'Creamy Skin'],
    [35, 'Porcelain'],
    [43, 'City Rain'],
    [59, 'Lime Pop'],
  ] as [number, string][])
    expect(FILTERS[i].name).toBe(n)
  expect(new Set(FILTERS.map(f => f.name)).size).toBe(FILTERS.length)
  for (const f of FILTERS) expect(FILTER_CATS).toContain(f.cat)
  for (let i = 8; i < FILTERS.length; i++) {
    const t = table(i)
    expect(t.length).toBe(17 ** 3 * 4)
    expect(new Set(t).size).toBeGreaterThan(40)
  }
})
it('every free effect can be drawn, and no two share a name', () => {
  for (const e of EFFECTS) if (e.cat !== 'Plus' && !['echo', 'poster'].includes(e.type)) expect(MORE[e.type], e.type).toBeTypeOf('function')
  expect(new Set(EFFECTS.map(e => e.type)).size).toBe(EFFECTS.length)
  expect(new Set(EFFECTS.map(e => e.name)).size).toBe(EFFECTS.length)
  expect(
    FX.grade.params
      .slice(0, 9)
      .map(p => p.id)
      .join(),
  ).toBe('temp,tint,con,hi,sh,wh,bl,vib,sat')
})
it('a straight curve changes nothing, and a bent one never overshoots', () => {
  curve([0, 0.25, 0.5, 0.75, 1]).forEach((v, i) => expect(v).toBeCloseTo(i / 255, 5))
  const c = curve([0, 0, 1, 1, 1])
  for (let i = 1; i < 256; i++) {
    expect(c[i]).toBeGreaterThanOrEqual(c[i - 1] - 1e-9)
    expect(c[i]).toBeLessThanOrEqual(1)
  }
})
