// The parts of the photo editor that don't need a screen: pixels in tiles, blending, text, paths, layers and history.
import { describe, expect, it, vi } from 'vitest'
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
vi.stubGlobal('screen', { width: 1600, height: 900 })
vi.stubGlobal('window', globalThis)
class Cx {
  font = ''
  letterSpacing = '0px'
  measureText(s: string) {
    return { width: s.length * +(/(\d+(\.\d+)?)px/.exec(this.font)?.[1] ?? 10) * 0.5 }
  }
}
vi.stubGlobal(
  'OffscreenCanvas',
  class {
    width
    height
    constructor(w: number, h: number) {
      this.width = w
      this.height = h
    }
    getContext() {
      return new Cx()
    }
  },
)
const { Surface } = await import('../src/photo/surface'),
  { mix3 } = await import('../src/photo/blend'),
  D = await import('../src/photo/doc'),
  X = await import('../src/photo/text'),
  P = await import('../src/photo/path'),
  S = await import('../src/photo/select'),
  { BLENDS } = await import('../src/photo/types')

describe('pixels in tiles', () => {
  it('reads back what was written, across tile edges, without touching the old picture', () => {
    const a = new Surface(4),
      px = new Uint8ClampedArray(20 * 10 * 4).map((_, i) => (i % 251) + 1),
      b = a.write(250, 252, 20, 10, px)
    expect([...b.read(250, 252, 20, 10)]).toEqual([...px])
    expect(a.box).toBe(null)
    expect(b.box).toEqual([250, 252, 270, 262])
    expect(b.tiles.size).toBe(4)
    const c = b.write(0, 0, 1, 1, new Uint8ClampedArray([9, 9, 9, 255]))
    expect([...b.read(0, 0, 1, 1)]).toEqual([0, 0, 0, 0])
    expect(c.tiles.get('1,1')).toBe(b.tiles.get('1,1'))
  })
  it('works left of and above the page too', () => {
    const b = new Surface(4).write(-5, -7, 3, 3, new Uint8ClampedArray(36).fill(200))
    expect(b.box).toEqual([-5, -7, -2, -4])
    expect(b.read(-4, -6, 1, 1)[0]).toBe(200)
  })
})
describe('blend modes', () => {
  const at = (m: any, a: number, b: number) => +mix3(m, a, a, a, b, b, b)[0].toFixed(3)
  it('gives the known results', () => {
    expect(at('multiply', 0.5, 0.5)).toBe(0.25)
    expect(at('screen', 0.5, 0.5)).toBe(0.75)
    expect(at('difference', 0.8, 0.3)).toBe(0.5)
    expect(at('overlay', 0.25, 0.5)).toBe(0.25)
    expect(at('lighten', 0.2, 0.7)).toBe(0.7)
    expect(at('darken', 0.2, 0.7)).toBe(0.2)
    expect(at('lineardodge', 0.7, 0.7)).toBe(1)
  })
  it('never leaves 0 to 1', () => {
    for (const m of BLENDS)
      if (m !== '-')
        for (const a of [0, 0.3, 1])
          for (const b of [0, 0.6, 1])
            for (const v of mix3(m as any, a, b, 1 - a, b, a, 0.5)) {
              expect(v, `${m} ${a} ${b}`).toBeGreaterThanOrEqual(-1e-6)
              expect(v, `${m} ${a} ${b}`).toBeLessThanOrEqual(1 + 1e-6)
            }
  })
})
describe('layers', () => {
  const L = (name: string, kids?: any[]) => D.mkLayer({ name, id: name, ...(kids ? { kind: 'group' as const, kids } : {}) }),
    doc = D.mkDoc('t', 100, 100, [L('a'), L('g', [L('b'), L('c')]), L('d')])
  it('finds and changes them inside groups', () => {
    expect(D.find(doc.layers, 'c')?.name).toBe('c')
    const e = D.patch(doc, 'c', l => ({ ...l, op: 40 }))
    expect(D.find(e.layers, 'c')?.op).toBe(40)
    expect(D.find(doc.layers, 'c')?.op).toBe(100)
    expect(e.layers[0]).toBe(doc.layers[0])
  })
  it('puts a new one above the current one', () => {
    const e = D.put({ ...doc, act: ['c'] }, [L('n')])
    expect(D.find(e.layers, 'g')!.kids!.map(l => l.id)).toEqual(['b', 'n', 'c'])
    expect(e.act).toEqual(['n'])
  })
})
describe('text', () => {
  const s = { ...X.TS0, size: 20 },
    t = (text: string, o = {}) => ({ ...X.mkText(10, 50, s), text, runs: [{ n: text.length, s }], ...o })
  it('breaks lines in a box and keeps every letter', () => {
    const L = X.layout(t('one two three', { box: { w: 80, h: 200 } }))
    expect(L.lines.length).toBe(2)
    expect(L.lines[0].end).toBe(8)
    expect(L.lines.at(-1)!.end).toBe(13)
    expect(L.lines[1].y - L.lines[0].y).toBe(24)
  })
  it('colors only the picked letters', () => {
    const r = X.restyle(t('hello'), 1, 3, x => ({ ...x, c: [1, 0, 0] })).runs
    expect(r.map(q => q.n)).toEqual([1, 2, 2])
    expect(r[1].s.c).toEqual([1, 0, 0])
    expect(
      X.restyle(
        X.restyle(t('hello'), 1, 3, x => ({ ...x, c: [1, 0, 0] })),
        0,
        5,
        () => s,
      ).runs.length,
    ).toBe(1)
  })
  it('types and deletes in the middle', () => {
    const a = X.splice(t('hello'), 2, 4, 'XY!')
    expect(a.text).toBe('heXY!o')
    expect(a.runs.reduce((n, r) => n + r.n, 0)).toBe(6)
  })
  it('stacks vertical type, one column per line, right to left', () => {
    const L = X.layout(t('ab\nc', { vertical: true }))
    expect(L.lines.map(l => l.at)).toEqual([0, 1, 3])
    expect(L.lines[1].y).toBeGreaterThan(L.lines[0].y)
    expect(L.lines[2].x).toBeLessThan(L.lines[0].x)
    expect(X.hit(t('ab\nc', { vertical: true }), L, L.lines[1].x + 5, L.lines[1].y)).toBe(2)
  })
})
describe('paths and selections', () => {
  it('walks a curve from end to end', () => {
    const f = P.flat(P.rectPath(2, 3, 5, 4))
    expect(f[0]).toEqual([2, 3])
    expect(Math.max(...f.map(p => p[0]))).toBe(7)
    expect(Math.max(...f.map(p => p[1]))).toBe(7)
  })
  it('adds, takes away and crosses', () => {
    const m = (x0: number, x1: number) => {
        const a = new Uint8Array(100)
        for (let y = 0; y < 10; y++) for (let x = x0; x < x1; x++) a[y * 10 + x] = 255
        return a
      },
      A = S.combine(null, m(0, 6), 10, 10, 'new')!,
      n = (s: any) => (s ? s.a.reduce((p: number, v: number) => p + (v > 0 ? 1 : 0), 0) : 0)
    expect(A.box).toEqual([0, 0, 6, 10])
    expect(n(S.combine(A, m(4, 9), 10, 10, 'add'))).toBe(90)
    expect(n(S.combine(A, m(4, 9), 10, 10, 'sub'))).toBe(40)
    expect(n(S.combine(A, m(4, 9), 10, 10, 'int'))).toBe(20)
    expect(S.combine(A, m(0, 10), 10, 10, 'sub')).toBe(null)
  })
})
describe('layered files', () => {
  it('opens a .psd with its groups, names, places, opacity and blend modes', async () => {
    const { readFileSync } = await import('node:fs'),
      { readLayered } = await import('../src/photo/io/layered'),
      b = readFileSync('tests/media/layers.psd'),
      d = readLayered(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'x')
    expect([d.w, d.h]).toEqual([40, 30])
    expect(d.layers.map(l => [l.name, l.kind])).toEqual([
      ['Group A', 'group'],
      ['Red box', 'pixel'],
    ])
    const k = d.layers[0].kids![0]
    expect([k.name, k.op, k.blend, k.vis, k.x, k.y]).toEqual(['Blue – ü', 50, 'multiply', false, 20, 10])
    expect([...k.pix!.read(0, 0, 1, 1)]).toEqual([0, 80, 255, 255])
    expect(d.layers[1].pix!.box).toEqual([0, 0, 20, 10])
  })
})
