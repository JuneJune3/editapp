// The 3D solids: every side closed and facing out, drawn outlines with holes, model files, and the way the camera moves.
import { describe, expect, it, vi } from 'vitest'
vi.hoisted(() => {
  ;(globalThis as any).OffscreenCanvas = class {
    getContext = () => ({})
  }
})
import { fitPaths, profile, solid, SOLIDS, tidyLine, type Geo } from '../src/core/mesh'
import { readModel } from '../src/core/model'
import { mkLayer, mkProject, mkSolid } from '../src/core/factory'
import { mkKey } from '../src/core/anim'
import { camPose, cameraAt, outline, project, layerMVP } from '../src/engine/renderer'
import { aim, nearer, slide, thin, turn } from '../src/space/pose'
import { bareDoc, refit, safeDoc, toTemplateDoc } from '../src/templates/doc'

/** What's inside, by adding up the pyramids every triangle makes with the middle. Only right when it's closed and all triangles turn the same way. */
const volume = (g: Geo) => {
  let v = 0,
    wrong = 0
  for (let i = 0; i < g.v.length; i += 24) {
    const p = [0, 8, 16].map(k => [...g.v.subarray(i + k, i + k + 3)]),
      n = [...g.v.subarray(i + 3, i + 6)],
      a = p[1].map((x, k) => x - p[0][k]),
      b = p[2].map((x, k) => x - p[0][k]),
      f = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
      s = f[0] * n[0] + f[1] * n[1] + f[2] * n[2]
    if (Math.hypot(...f) < 1e-6) continue
    // measured with the side it says it faces
    v += (Math.sign(s) * (p[0][0] * f[0] + p[0][1] * f[1] + p[0][2] * f[2])) / 6
    if (Math.abs(s) < Math.hypot(...f) * 0.5) wrong++
  }
  return { v, wrong }
}
describe('solids', () => {
  const is: Record<string, number> = {
    cube: 1,
    ball: Math.PI / 6,
    cylinder: Math.PI / 4,
    cone: Math.PI / 12,
    pyramid: 1 / 3,
  }
  it.each(SOLIDS.filter(s => is[s.kind]).map(s => s.kind))('a %s is closed and faces out', k => {
    const g = solid({ kind: k, dims: [100, 200, 50] }),
      { v, wrong } = volume(g)
    expect(v / 1e6).toBeGreaterThan(is[k] * 0.97)
    expect(v / 1e6).toBeLessThan(is[k] * 1.01)
    expect(wrong).toBe(0)
    for (let i = 0; i < g.v.length; i += 8) {
      expect(g.v[i + 6]).toBeGreaterThanOrEqual(-1e-6)
      expect(g.v[i + 6]).toBeLessThanOrEqual(1 + 1e-6)
    }
  })
  it('a ring has a hole', () => {
    const { v, wrong } = volume(solid({ kind: 'ring', dims: [200, 200, 40] }))
    expect(v).toBeGreaterThan(2 * Math.PI ** 2 * 80 * 400 * 0.95)
    expect(v).toBeLessThan(2 * Math.PI ** 2 * 80 * 400 * 1.01)
    expect(wrong).toBe(0)
  })
  const sq = (r: number) => [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
  ]
  it('an outline gets thick, whichever way round it was drawn, and one inside it is a hole', () => {
    for (const a of [sq(0.5), sq(0.5).reverse()])
      for (const b of [sq(0.25), sq(0.25).reverse()]) {
        expect(volume(solid({ kind: 'draw', dims: [100, 100, 10], paths: [a] })).v / 1e5).toBeCloseTo(1, 3)
        const h = volume(solid({ kind: 'draw', dims: [100, 100, 10], paths: [b, a] }))
        expect(h.v / 1e5).toBeCloseTo(0.75, 3)
        expect(h.wrong).toBe(0)
      }
  })
  it('a line that crosses itself doesn’t break it', () => {
    const g = solid({
      kind: 'draw',
      dims: [100, 100, 10],
      paths: [
        [
          [-0.5, -0.5],
          [0.5, 0.5],
          [0.5, -0.4],
          [-0.5, 0.5],
        ],
      ],
    })
    expect(g.v.length).toBeGreaterThan(0)
    expect([...g.v].every(Number.isFinite)).toBe(true)
  })
  it('a shaky circle from a finger is a clean one', () => {
    const p = Array.from({ length: 200 }, (_, i) => [
        50 + Math.cos(i / 31.8) * 40 + Math.sin(i * 7) * 0.3,
        50 + Math.sin(i / 31.8) * 40 + Math.cos(i * 5) * 0.3,
      ]),
      q = tidyLine(p, true, false, 1.1)
    expect(q.length).toBeLessThan(130)
    for (const [x, y] of q) expect(Math.abs(Math.hypot(x - 50, y - 50) - 40)).toBeLessThan(2.5)
    expect(fitPaths([q])!.w / fitPaths([q])!.h).toBeCloseTo(1, 1)
  })
  it('a side drawn from the bottom up spins the same', () => {
    const p = [
      [10, 0],
      [30, 50],
      [20, 100],
    ]
    expect(profile([...p].reverse())).toEqual(profile(p))
    expect(
      volume(
        solid({
          kind: 'spin',
          dims: [100, 100, 100],
          paths: [
            profile([
              [0, 0],
              [20, 0],
              [20, 50],
              [0, 50],
            ])!,
          ],
        }),
      ).wrong,
    ).toBe(0)
  })
})

/** A small .glb: one square two wide and one tall, in front of the middle, red. */
function glb(extra: any = {}, cut = 0) {
  const pos = new Float32Array([-1, 0, 1, 1, 0, 1, 1, 1, 1, -1, 1, 1]),
    ix = new Uint16Array([0, 1, 2, 0, 2, 3]),
    bin = new Uint8Array(60)
  bin.set(new Uint8Array(pos.buffer), 0)
  bin.set(new Uint8Array(ix.buffer), 48)
  const j = {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [
      { children: [1], translation: [5, 0, 0] },
      { mesh: 0, scale: [1, 2, 1] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3' },
      { bufferView: 1, componentType: 5123, count: 6, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 48 },
      { buffer: 0, byteOffset: 48, byteLength: 12 },
    ],
    buffers: [{ byteLength: 60 }],
    ...extra,
  }
  let s = JSON.stringify(j)
  while (s.length % 4) s += ' '
  const t = new TextEncoder().encode(s),
    o = new Uint8Array(12 + 8 + t.length + 8 + 60),
    d = new DataView(o.buffer)
  d.setUint32(0, 0x46546c67, true)
  d.setUint32(4, 2, true)
  d.setUint32(8, o.length, true)
  d.setUint32(12, t.length, true)
  d.setUint32(16, 0x4e4f534a, true)
  o.set(t, 20)
  d.setUint32(20 + t.length, 60, true)
  d.setUint32(24 + t.length, 0x004e4942, true)
  o.set(bin, 28 + t.length)
  return new Blob([o.slice(0, o.length - cut)])
}
describe('model files', () => {
  it('a .glb is read with its parts in place, the right way up', async () => {
    const { geo, size } = await readModel(glb(), 'a.glb')
    expect(size[0]).toBeCloseTo(1)
    expect(size[1]).toBeCloseTo(1)
    expect(geo.parts).toMatchObject([{ n: 6, color: [1, 0, 0] }])
    // its first corner is at the left, at the bottom: down is bigger here
    expect(geo.v[0]).toBeCloseTo(-0.5)
    expect(geo.v[1]).toBeCloseTo(0.5)
    // the side that faces you there faces the camera here
    expect(geo.v[5]).toBeLessThan(0)
  })
  it('says why one can’t be opened', async () => {
    await expect(readModel(glb({ extensionsRequired: ['KHR_draco_mesh_compression'] }), 'a.glb')).rejects.toThrow(/without compression/)
    await expect(readModel(glb({}, 30), 'a.glb')).rejects.toThrow(/damaged/)
    await expect(readModel(glb({ buffers: [{ uri: 'a.bin' }] }), 'a.glb')).rejects.toThrow(/as a \.glb/)
    await expect(readModel(new Blob(['hello']), 'a.glb')).rejects.toThrow(/couldn’t be opened|damaged/)
    await expect(readModel(new Blob(['']), 'a.obj')).rejects.toThrow(/nothing to show/)
    await expect(readModel(new Blob(['v 0 0 0\nf 1 2 9']), 'a.obj')).rejects.toThrow(/damaged/)
  })
  it('.obj and .stl too', async () => {
    const o = await readModel(new Blob(['v 0 0 0\nv 1 0 0\nv 1 2 0\nv 0 2 0\nvt 0 0\nvt 1 1\nf 1/1 2/2 3/2 4/1']), 'a.obj')
    expect(o.geo.parts[0].n).toBe(6)
    expect(o.size[0]).toBeCloseTo(0.5)
    const s = await readModel(
      new Blob(['solid x\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 0 1\nendloop\nendfacet']),
      'a.stl',
    )
    expect(s.size[1]).toBeCloseTo(1)
  })
})

describe('the camera', () => {
  const P = { pos: [540, 960, -1500], poi: [540, 960, 0], zoom: 1500, roll: 0 }
  it('goes around without getting nearer, and never over the top', () => {
    let p = turn(P, 0.6, 0.3, 'around')
    expect(Math.hypot(...p.pos.map((v, i) => v - p.poi[i]))).toBeCloseTo(1500)
    for (let i = 0; i < 50; i++) p = turn(p, 0, 0.3, 'around')
    expect(Math.abs(p.pos[1] - 960)).toBeLessThan(1500)
    expect(turn(P, 0.5, 0, 'look').pos).toEqual(P.pos)
  })
  it('things follow the finger', () => {
    const pj = mkProject('x', { w: 1080, h: 1920 }),
      c = Object.values(pj.comps)[0],
      l = mkLayer('camera', c),
      box = mkSolid({ kind: 'cube', dims: [10, 10, 10] }, c)
    c.layers.push(l, box)
    const at = (p: typeof P) => {
      l.p.pos = { v: p.pos }
      l.p.poi = { v: p.poi }
      return project(c, layerMVP(c, box, 0), 5, 5)!
    }
    const a = at(P),
      b = at(slide(P, 120, -70))
    expect(b[0] - a[0]).toBeCloseTo(120, 0)
    expect(b[1] - a[1]).toBeCloseTo(-70, 0)
    expect(at(turn(P, 0.1, 0, 'look'))[0]).toBeGreaterThan(a[0])
    expect(at(turn(P, 0, 0.1, 'look'))[1]).toBeGreaterThan(a[1])
    expect(nearer(P, 2, 'around').pos[2]).toBeCloseTo(-750)
    expect(outline(c, box, 0)!.length).toBeGreaterThanOrEqual(4)
  })
  it('swings around between two views', () => {
    const pj = mkProject('x', { w: 1080, h: 1080 }),
      c = Object.values(pj.comps)[0],
      l = mkLayer('camera', c, { arc: true })
    l.p.pos = { v: [0, 0, 0], k: [mkKey(0, [540, 540, -1000]), mkKey(1, [1540, 540, 0])] }
    l.p.poi = { v: [540, 540, 0], k: [mkKey(0, [540, 540, 0]), mkKey(1, [540, 540, 0])] }
    const m = camPose(l, 0.5, 1080).pos
    expect(Math.hypot(m[0] - 540, m[1] - 540, m[2])).toBeCloseTo(1000, 0)
    l.arc = false
    expect(Math.hypot(camPose(l, 0.5, 1080).pos[0] - 540, camPose(l, 0.5, 1080).pos[2])).toBeLessThan(750)
    c.layers.push(l)
    expect(cameraAt(c, 0).zoom).toBeGreaterThan(0)
  })
  it('a recorded move keeps its shape with few keyframes', () => {
    const s = Array.from({ length: 180 }, (_, i) => ({ t: i / 30, v: [Math.sin(i / 30) * 500, 0, 0, 0, 0, 0] })),
      k = thin(s, 4)
    expect(k.length).toBeLessThan(30)
    expect(k[0]).toBe(s[0])
    expect(k.at(-1)).toBe(s.at(-1))
  })
  it('knows which way a phone points', () => {
    const near = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]))
    near(aim(0, 90, 0), [0, 0]) // upright, facing north
    near(aim(270, 90, 0), [Math.PI / 2, 0]) // turned right
    expect(aim(0, 120, 0)[1]).toBeCloseTo(Math.PI / 6) // leaned back, it looks up
  })
})
describe('3D in templates', () => {
  const pic = (id: string, kind: any = 'image') => ({
    id,
    name: id + '.jpg',
    kind,
    w: 100,
    h: 50,
    dur: 0,
    fps: 0,
    hasAudio: false,
    bytes: 9,
  })
  it('pictures on solids are spots, and model files stay home', () => {
    const p = mkProject('x'),
      c = Object.values(p.comps)[0]
    p.assets = { a: pic('a'), b: pic('b'), m: pic('m', 'model') }
    c.layers.push(
      mkSolid({ kind: 'cube', dims: [9, 9, 9], pics: { all: 'a', 1: 'b' } }, c),
      mkSolid({ kind: 'file', file: 'm', dims: [9, 9, 9] }, c),
    )
    const d = toTemplateDoc(p, c.id),
      q = safeDoc(bareDoc(d.doc)),
      l = Object.values(q.comps)[0].layers
    expect(d.slots).toBe(2)
    expect(l.length).toBe(1)
    expect(l[0].mesh!.pics).toEqual({ all: 'spot-a', 1: 'spot-b' })
    refit(l[0], q.assets['spot-a'], pic('new') as any)
    expect(l[0].mesh!.pics).toEqual({ all: 'new', 1: 'spot-b' })
    for (const bad of [
      { kind: 'cube', dims: [1, 1, 1e9] },
      { kind: 'x', dims: [1, 1, 1] },
      { kind: 'draw', dims: [1, 1, 1], paths: [[[9, 'a']]] },
      { kind: 'file', file: 'a', dims: [1, 1, 1] },
    ]) {
      const e = structuredClone(q)
      Object.values(e.comps)[0].layers[0].mesh = bad as any
      expect(() => safeDoc(e)).toThrow()
    }
  })
})
