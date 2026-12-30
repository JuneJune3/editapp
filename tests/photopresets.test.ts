import { describe, expect, it } from 'vitest'
import { BRUSHES, CUSTOM_SHAPES, GRADIENTS, LOOKS, PATTERNS, STYLES, TIPS, mkBrush, tip } from '../src/photo/presets'

const unique = (ids: string[]) => expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([])

describe('brush tips and brushes', () => {
  it('draws every tip, with something on it and nothing on its border', () => {
    unique(TIPS.map(t => t.id))
    for (const { id } of TIPS) {
      const t = tip(id)!,
        { w, h, a } = t
      expect(w, id).toBeGreaterThanOrEqual(128)
      expect(w, id).toBeLessThanOrEqual(400)
      expect(h).toBe(w)
      expect(a).toHaveLength(w * h)
      let sum = 0,
        max = 0,
        edge = 0
      a.forEach((v, i) => {
        sum += v
        max = Math.max(max, v)
        const x = i % w,
          y = (i / w) | 0
        if (!x || !y || x === w - 1 || y === h - 1) edge = Math.max(edge, v)
      })
      expect(max, id).toBeGreaterThan(150)
      expect(sum / a.length, id).toBeGreaterThan(1.5)
      expect(edge, id).toBe(0)
      expect(tip(id)).toBe(t)
    }
    expect(tip('nothing')).toBeUndefined()
  }, 120_000)
  it('has many brushes, each pointing at a tip that exists', () => {
    expect(BRUSHES.length).toBeGreaterThanOrEqual(70)
    unique(BRUSHES.map(b => b.id))
    const ids = new Set(TIPS.map(t => t.id)),
      pats = new Set(PATTERNS.map(p => p.id))
    for (const b of BRUSHES) {
      if (b.tip) expect(ids, b.name).toContain(b.tip)
      if (b.dual.tip) expect(ids, b.name).toContain(b.dual.tip)
      if (b.tex.on) expect(pats, b.name).toContain(b.tex.pat)
      expect(b.scatter.count).toBeGreaterThanOrEqual(1)
      expect(b.flow).toBeGreaterThan(0)
    }
    expect(mkBrush({ name: 'x' })).toMatchObject({
      size: 40,
      hard: 100,
      space: 25,
      round: 100,
      op: 100,
      flow: 100,
      blend: 'normal',
      smoothing: 10,
    })
  })
})

describe('patterns', () => {
  it('tiles without seams', () => {
    unique(PATTERNS.map(p => p.id))
    for (const p of PATTERNS) {
      const d = p.make(),
        { w, h, id } = p
      expect(d).toHaveLength(w * h * 4)
      expect(Math.min(w, h)).toBeGreaterThanOrEqual(128)
      expect(Math.max(w, h)).toBeLessThanOrEqual(512)
      const diff = (a: number, b: number) =>
        Math.abs(d[a * 4] - d[b * 4]) + Math.abs(d[a * 4 + 1] - d[b * 4 + 1]) + Math.abs(d[a * 4 + 2] - d[b * 4 + 2])
      // the step over the seam is no bigger than the biggest step found inside the tile
      for (const [n, m, at] of [
        [w, h, (i: number, j: number) => j * w + i],
        [h, w, (i: number, j: number) => i * w + j],
      ] as const) {
        const steps = Array.from({ length: n }, (_, i) => {
          let s = 0
          for (let j = 0; j < m; j++) s += diff(at(i, j), at((i + 1) % n, j))
          return s / m
        })
        const seam = steps.pop()!
        expect(seam, id).toBeLessThanOrEqual(Math.max(...steps) * 1.1 + 2)
      }
    }
  }, 120_000)
})

describe('gradients, shapes, styles, looks', () => {
  it('has gradients with stops in order from 0 to 1', () => {
    const all = GRADIENTS.flatMap(g => g.items)
    expect(GRADIENTS[0].items.slice(0, 3).map(g => g.name)).toEqual([
      'Foreground to Background',
      'Foreground to Transparent',
      'Black, White',
    ])
    unique(all.map(g => g.name!))
    expect(all.length).toBeGreaterThanOrEqual(65)
    for (const g of all)
      for (const s of [g.stops, g.alpha]) {
        expect(s[0].at, g.name).toBe(0)
        expect(s.at(-1)!.at, g.name).toBe(1)
        s.forEach((p, i) => i && expect(p.at, g.name).toBeGreaterThan(s[i - 1].at))
      }
  })
  it('keeps shapes in the unit box', () => {
    unique(CUSTOM_SHAPES.map(s => s.id))
    expect(CUSTOM_SHAPES.length).toBeGreaterThanOrEqual(80)
    for (const s of CUSTOM_SHAPES) {
      expect(s.ar, s.id).toBeGreaterThan(0)
      for (const sub of s.subs) {
        expect(sub.closed).toBe(true)
        expect(sub.pts.length, s.id).toBeGreaterThanOrEqual(2)
        for (const k of sub.pts) {
          for (const v of [k.x, k.y]) {
            expect(v, s.id).toBeGreaterThanOrEqual(0)
            expect(v, s.id).toBeLessThanOrEqual(1)
          }
          for (const v of [k.ix, k.iy, k.ox, k.oy]) expect(Number.isFinite(v), s.id).toBe(true)
        }
      }
    }
  })
  it('has styles that use patterns that exist', () => {
    unique(STYLES.map(s => s.id))
    expect(STYLES.length).toBeGreaterThanOrEqual(45)
    const pats = new Set(PATTERNS.map(p => p.id))
    for (const { name, fx } of STYLES)
      for (const p of [fx.pattern?.pat, fx.bevel?.texture, ...(fx.stroke ?? []).map(s => s.pat)]) if (p) expect(pats, name).toContain(p.id)
  })
  it('has looks that stay in range and move smoothly', () => {
    unique(LOOKS.map(l => l.id))
    for (const l of LOOKS)
      for (let r = 0; r <= 16; r++)
        for (let g = 0; g <= 16; g++)
          for (let b = 0; b <= 16; b++) {
            const a = l.f(r / 16, g / 16, b / 16),
              n = l.f(r / 16 + 0.002, g / 16, b / 16)
            if (!a.every((v, i) => v >= 0 && v <= 1 && Math.abs(v - n[i]) < 0.03)) expect.fail(`${l.id} ${r} ${g} ${b}: ${a} ${n}`)
          }
  }, 60_000)
})
