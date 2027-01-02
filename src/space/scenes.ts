import { mkKey } from '../core/anim'
import { mkLayer, mkSolid, pr } from '../core/factory'
import type { Comp, Ease, Layer, MeshDoc, Prop, Val } from '../core/types'

const IO: Ease = [0.45, 0, 0.55, 1],
  OUT: Ease = [0.16, 0.8, 0.3, 1]
/** What a scene is made of: its layers, front-most first, and how the camera goes past them. Times count from its start. */
export interface Made {
  layers: Layer[]
  /** [time, where it is, what it looks at, how it gets to the next one] */
  cam: [number, number[], number[], Ease?][]
}
export interface Scene {
  id: string
  name: string
  about: string
  /** how many pictures it likes */
  pics: number
  dur: number
  make: (c: Comp, pics: string[], t: number, dur: number) => Made
}
const keyed = (k: [number, Val, Ease?][]): Prop => ({ v: k[0][1], k: k.map(([t, v, e]) => mkKey(t, v, e)) })
/** The usual distance of the camera, where things look their own size. */
const far = (c: Comp) => c.w * 1.3889

function kit(c: Comp, pics: string[], t: number, dur: number) {
  const when = { in: t, start: t, out: t + dur },
    X = c.w / 2,
    Y = c.h / 2,
    U = Math.min(c.w, c.h),
    layers: Layer[] = [],
    pic = (i: number) => (pics.length ? pics[i % pics.length] : undefined),
    put = (name: string, mesh: MeshDoc, at: number[], p: Record<string, Prop> = {}, o: Partial<Layer> = {}) => {
      const l = mkSolid(mesh, c, { name, ...when, motionBlur: true, ...o }, { pos: pr([X + at[0], Y + at[1], at[2]]), ...p })
      layers.push(l)
      return l
    },
    /** A picture on a thin card, the same on its back. */
    card = (i: number, w: number, h: number, at: number[], p: Record<string, Prop> = {}) => {
      const id = pic(i)
      return put(
        `Picture ${i + 1}`,
        {
          kind: 'cube',
          dims: [Math.round(w), Math.round(h), Math.max(4, Math.round(U * 0.012))],
          ...(id ? { pics: { 0: id, 2: id } } : {}),
        },
        at,
        { shade: pr(35), shine: pr(10), ...p },
      )
    },
    hub = (name: string, at: number[], p: Record<string, Prop>) => {
      const l = mkLayer('null', c, { name, threeD: true, ...when }, [100, 100], { pos: pr([X + at[0], Y + at[1], at[2]]), ...p })
      layers.push(l)
      return l
    }
  return { X, Y, U, layers, pic, put, card, hub, at: (x: number, y: number, z: number) => [X + x, Y + y, z] }
}

export const SCENES: Scene[] = [
  {
    id: 'cube',
    name: 'Photo cube',
    about: 'A picture on every side',
    pics: 6,
    dur: 6,
    make: (c, pics, t, dur) => {
      const k = kit(c, pics, t, dur),
        s = Math.round(k.U * 0.62),
        Z = far(c)
      k.put(
        'Photo cube',
        {
          kind: 'cube',
          dims: [s, s, s],
          ...(pics.length ? { pics: Object.fromEntries([0, 1, 2, 3, 4, 5].map(i => [i, k.pic(i)!])) } : {}),
        },
        [0, 0, 0],
        {
          rotY: keyed([
            [0, 30],
            [dur, 390],
          ]),
          shade: pr(45),
        },
      )
      return {
        layers: k.layers,
        cam: [
          [0, k.at(0, -k.U * 0.2, -Z * 1.15), k.at(0, 0, 0), IO],
          [dur * 0.5, k.at(0, -k.U * 0.62, -Z * 0.92), k.at(0, 0, 0), IO],
          [dur, k.at(0, -k.U * 0.3, -Z * 1.1), k.at(0, 0, 0)],
        ],
      }
    },
  },
  {
    id: 'tunnel',
    name: 'Picture tunnel',
    about: 'Fly through your pictures',
    pics: 8,
    dur: 8,
    make: (c, pics, t, dur) => {
      const k = kit(c, pics, t, dur),
        n = 20,
        gap = k.U * 0.58,
        r = k.U * 0.6,
        Z = far(c)
      for (let i = 0; i < n; i++) {
        const a = i * 2.4,
          x = Math.cos(a),
          y = Math.sin(a)
        k.card(i, k.U * 0.7, k.U * 0.7, [x * r * (c.w > c.h ? 1.5 : 1), y * r * (c.h > c.w ? 1.45 : 1), i * gap], {
          rotY: pr(x * 32),
          rotX: pr(0 - y * 24),
        })
      }
      const end = (n - 2) * gap
      return {
        layers: k.layers,
        cam: [
          [0, k.at(0, 0, -Z), k.at(0, 0, 0), IO],
          [dur * 0.5, k.at(k.U * 0.08, -k.U * 0.06, end / 2 - Z), k.at(-k.U * 0.1, k.U * 0.05, end / 2), IO],
          [dur, k.at(0, 0, end - Z * 0.8), k.at(0, 0, end + Z * 0.2)],
        ],
      }
    },
  },
  {
    id: 'wall',
    name: 'Spinning wall',
    about: 'A ring of pictures going around',
    pics: 8,
    dur: 8,
    make: (c, pics, t, dur) => {
      const k = kit(c, pics, t, dur),
        n = 10,
        w = k.U * 0.5,
        R = (w * 1.12) / (2 * Math.tan(Math.PI / n)),
        hub = k.hub('Spin', [0, 0, 0], {
          rotY: keyed([
            [0, 0],
            [dur, -216],
          ]),
        })
      for (const [row, y] of [-0.36, 0.36].entries())
        for (let i = 0; i < n; i++) {
          const a = ((i + row * 0.5) / n) * Math.PI * 2,
            l = k.card(i + row * 3, w, k.U * 0.64, [0, 0, 0], { rotY: pr(0 - (a * 180) / Math.PI) })
          l.p.pos = pr([50 + Math.sin(a) * R, 50 + y * k.U, -Math.cos(a) * R])
          l.parent = hub.id
        }
      return {
        layers: k.layers,
        cam: [
          [0, k.at(0, -k.U * 0.9, -R - far(c) * 1.25), k.at(0, 0, 0), IO],
          [dur * 0.45, k.at(0, 0, -R - far(c) * 0.8), k.at(0, 0, 0), IO],
          [dur, k.at(0, k.U * 0.5, -R - far(c) * 1.1), k.at(0, 0, 0)],
        ],
      }
    },
  },
  {
    id: 'room',
    name: 'Gallery room',
    about: 'Walk into a room with your pictures on the walls',
    pics: 5,
    dur: 8,
    make: (c, pics, t, dur) => {
      const k = kit(c, pics, t, dur),
        W = Math.round(k.U * 2.4),
        H = Math.round(Math.max(k.U * 1.7, c.h * 0.95)),
        D = Math.round(k.U * 3.2),
        T = 20,
        wall = (name: string, dims: [number, number, number], at: number[], fill: number[]) =>
          k.put(name, { kind: 'cube', dims }, at, { fill: pr(fill), shade: pr(50), shine: pr(0) }, { motionBlur: false }),
        light = [0.93, 0.91, 0.88]
      wall('Floor', [W, T, D], [0, H / 2, D / 2], [0.55, 0.42, 0.32])
      wall('Ceiling', [W, T, D], [0, -H / 2, D / 2], [0.97, 0.96, 0.94])
      wall('Back wall', [W, H, T], [0, 0, D], light)
      wall('Left wall', [T, H, D], [-W / 2, 0, D / 2], light)
      wall('Right wall', [T, H, D], [W / 2, 0, D / 2], light)
      const s = k.U * 0.95
      k.card(0, s * 1.15, s * 1.15, [0, -H * 0.03, D - 30])
      k.card(1, s * 0.85, s * 0.85, [-W / 2 + 30, -H * 0.03, D * 0.3], { rotY: pr(-90) })
      k.card(2, s * 0.85, s * 0.85, [W / 2 - 30, -H * 0.03, D * 0.36], { rotY: pr(90) })
      k.card(3, s * 0.85, s * 0.85, [-W / 2 + 30, -H * 0.03, D * 0.68], { rotY: pr(-90) })
      k.card(4, s * 0.85, s * 0.85, [W / 2 - 30, -H * 0.03, D * 0.74], { rotY: pr(90) })
      const y = -H * 0.03
      return {
        layers: k.layers,
        cam: [
          [0, k.at(0, y, -far(c) * 0.75), k.at(0, y, D), IO],
          [dur * 0.38, k.at(W * 0.16, y, -D * 0.05), k.at(-W / 2, y, D * 0.42), IO],
          [dur * 0.68, k.at(-W * 0.16, y, D * 0.18), k.at(W / 2, y, D * 0.7), IO],
          [dur, k.at(0, y, D - s * 1.9), k.at(0, y, D)],
        ],
      }
    },
  },
  {
    id: 'planets',
    name: 'Planets',
    about: 'Balls with your pictures, circling the big one',
    pics: 4,
    dur: 8,
    make: (c, pics, t, dur) => {
      const k = kit(c, pics, t, dur),
        ball = (i: number, d: number, at: number[], turn: number) => {
          const id = k.pic(i),
            s = Math.round(k.U * d)
          return k.put(`Planet ${i + 1}`, { kind: 'ball', dims: [s, s, s], ...(id ? { pics: { all: id } } : {}) }, at, {
            rotY: keyed([
              [0, 0],
              [dur, turn],
            ]),
            shade: pr(85),
          })
        }
      ball(0, 0.62, [0, 0, 0], 180)
      k.put('Ring', { kind: 'ring', dims: [Math.round(k.U * 1.05), Math.round(k.U * 1.05), Math.round(k.U * 0.025)] }, [0, 0, 0], {
        rotX: pr(74),
        fill: pr([1, 0.78, 0.45]),
        shine: pr(70),
      })
      ;[0.24, 0.17, 0.3].forEach((d, i) => {
        const hub = k.hub(`Path ${i + 1}`, [0, 0, 0], {
            rot: pr([8, -12, 5][i]),
            rotY: keyed([
              [0, i * 130],
              [dur, i * 130 + [420, -560, 260][i]],
            ]),
          }),
          l = ball(i + 1, d, [0, 0, 0], 360)
        l.p.pos = pr([50 + k.U * [0.72, 0.9, 1.2][i], 50, 0])
        l.parent = hub.id
      })
      const Z = far(c)
      return {
        layers: k.layers,
        cam: [
          [0, k.at(-k.U * 0.9, -k.U * 0.35, -Z * 1.2), k.at(0, 0, 0), IO],
          [dur, k.at(k.U * 0.9, -k.U * 0.7, -Z * 0.85), k.at(0, 0, 0)],
        ],
      }
    },
  },
  {
    id: 'stack',
    name: 'Falling stack',
    about: 'Pictures land on a table one by one',
    pics: 6,
    dur: 7,
    make: (c, pics, t, dur) => {
      const k = kit(c, pics, t, dur),
        n = 7,
        s = k.U * 0.62,
        floor = k.U * 0.35,
        each = (dur * 0.72) / n
      k.put(
        'Table',
        { kind: 'cylinder', dims: [Math.round(k.U * 1.9), 30, Math.round(k.U * 1.9)] },
        [0, floor + 20, 0],
        { fill: pr([0.2, 0.17, 0.2]), shine: pr(35), shade: pr(50) },
        { motionBlur: false },
      )
      for (let i = 0; i < n; i++) {
        const a = i * each,
          x = [0, -0.1, 0.12, -0.05, 0.08, -0.12, 0][i] * k.U,
          z = [0, 0.08, -0.06, 0.1, -0.1, 0, 0][i] * k.U,
          turn = [4, -16, 12, 22, -9, 15, -3][i],
          y = floor - i * (k.U * 0.013),
          // its front side faces up
          l = k.card(i, s, s, [0, 0, 0], {
            rotX: keyed([
              [a, -35, OUT],
              [a + 0.55, -90],
            ]),
            rot: pr(0),
            rotY: pr(0),
          }),
          hub = k.hub(`Drop ${i + 1}`, [0, 0, 0], {
            rotY: pr(turn),
            pos: keyed([
              [a, [k.X + x, k.Y + y - k.U * 1.7, z], OUT],
              [a + 0.55, [k.X + x, k.Y + y, z]],
            ]),
          })
        l.p.pos = pr([50, 50, 0])
        l.parent = hub.id
        l.in = hub.in = t + a
      }
      const Z = far(c)
      return {
        layers: k.layers,
        cam: [
          [0, k.at(-k.U * 0.7, -Z * 0.55, -Z * 1.0), k.at(0, floor * 0.6, 0), IO],
          [dur, k.at(k.U * 0.5, -Z * 1.0, -Z * 0.5), k.at(0, floor, 0)],
        ],
      }
    },
  },
]
