import { describe, expect, it, vi } from 'vitest'
vi.hoisted(() => {
  ;(globalThis as any).OffscreenCanvas ??= class {
    width = 4
    height = 4
    getContext() {
      return { letterSpacing: '', filter: '', measureText: (s: string) => ({ width: s.length * 10 }) }
    }
  }
})
import { layerFromAsset, mkComp, mkEffect, mkLayer, mkProject, pr } from '../src/core/factory'
import { evalProp, mkKey, vec } from '../src/core/anim'
import { fit, tones, wear, wheel } from '../src/ai/match'
import { fillHoles, scene } from '../src/ai/photo3d'
import { bare, beforeAfter, put, reshape, SIZES, SPLITS } from '../src/ai/layouts'
import { best, buildRough, score } from '../src/ai/rough'
import { wrap } from '../src/ai/comment'

const asset = (id: string, w = 1920, h = 1080, kind: 'video' | 'image' = 'video', dur = 20) => ({
  id,
  name: id + '.mp4',
  kind,
  w,
  h,
  dur,
  fps: 30,
  hasAudio: true,
  bytes: 1,
})
const pic = (f: (i: number) => number[]) => {
  const p = new Uint8ClampedArray(4000 * 4)
  for (let i = 0; i < 4000; i++) p.set([...f(i), 255], i * 4)
  return p
}
describe('matching colors', () => {
  const grey = tones([
      pic(i => {
        const v = 20 + (i / 4000) * 200
        return [v, v, v]
      }),
    ]),
    warm = tones([
      pic(i => {
        const v = 20 + (i / 4000) * 200
        return [Math.min(255, v * 1.15 + 8), v, v * 0.8]
      }),
    ])
  it('leaves a clip alone when it already matches', () => {
    const f = fit(grey, grey)
    for (const c of [...f.lift, ...f.gamma, ...f.gain]) expect(c).toBeCloseTo(0.5, 1)
    expect(f.sat).toBe(0)
  })
  it('gets close to the other clip', () => {
    const f = fit(grey, warm),
      L = grey.q[0]
    let was = 0,
      is = 0
    for (let c = 0; c < 3; c++)
      L.forEach((_, i) => {
        was += Math.abs(grey.q[c][i] - warm.q[c][i])
        is += Math.abs(wheel(grey.q[c][i], L[i], f.lift[c], f.gamma[c], f.gain[c]) - warm.q[c][i])
      })
    expect(is).toBeLessThan(was * 0.3)
  })
  it('replaces an earlier match and keeps your own effects', () => {
    const c = mkComp(),
      l = mkLayer('video', c)
    l.effects = [mkEffect('vig')]
    wear(l, fit(grey, warm), 100)
    wear(l, fit(grey, warm), 50)
    expect(l.effects.map(e => e.type).filter(t => t !== 'hsl')).toEqual(['wheels', 'vig'])
  })
})
describe('3D photo', () => {
  it('fills a hole from its edges and touches nothing else', () => {
    const w = 32,
      h = 32,
      px = new Float32Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4,
          hole = Math.hypot(x - 16, y - 16) < 8
        px.set(hole ? [0, 0, 0, 0] : [x * 8, 100, 50, 1], o)
      }
    const r = fillHoles(px, w, h)
    for (let i = 0; i < w * h; i++) {
      const x = i % w
      expect(Math.abs(r[i * 4] - x * 8)).toBeLessThan(px[i * 4 + 3] ? 0.01 : 60)
      expect(r[i * 4 + 1]).toBeCloseTo(100, 0)
    }
  })
  it('starts out looking like the photo and never shows an edge', () => {
    for (const move of ['push', 'slide', 'orbit', 'rise', 'float'] as const)
      for (const amt of [0.65, 1, 1.5])
        for (const [w, h] of [
          [1080, 1920],
          [1920, 1080],
        ]) {
          const k = scene({ w, h, fps: 30 }, asset('f', 1600, 1200, 'image'), asset('b', 1600, 1200, 'image'), move, 5, amt),
            cam = k.layers[0],
            Z = w * 1.3889
          for (let t = 0; t <= 5; t += 0.25)
            for (const l of k.layers.slice(1)) {
              // where the edges of the picture land, seen by a camera that may look a little sideways
              const p = vec(cam.p.pos, t),
                q = vec(cam.p.poi, t),
                d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
                n = Math.hypot(...d),
                f = d.map(x => x / n),
                R = [f[2], 0, -f[0]],
                rn = Math.hypot(...R),
                r = R.map(x => x / rn),
                u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]],
                pos = vec(l.p.pos, 0),
                s = vec(l.p.scale, 0),
                hw = (800 * s[0]) / 100,
                hh = (600 * s[1]) / 100
              const at = (x: number, y: number) => {
                const v = [pos[0] + x - p[0], pos[1] + y - p[1], pos[2] - p[2]],
                  z = v[0] * f[0] + v[1] * f[1] + v[2] * f[2]
                return [((v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / z) * Z, Math.abs(((v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / z) * Z)]
              }
              for (const y of [-hh, 0, hh]) {
                expect(at(-hw, y)[0], `${move} ${amt} ${w} ${l.name} ${t}`).toBeLessThan(-w / 2)
                expect(at(hw, y)[0], `${move} ${amt} ${w} ${l.name} ${t}`).toBeGreaterThan(w / 2)
              }
              for (const x of [-hw, 0, hw])
                for (const y of [-hh, hh]) expect(at(x, y)[1], `${move} ${amt} ${w} ${l.name} ${t}`).toBeGreaterThan(h / 2)
            }
        }
  })
})
describe('two in one frame', () => {
  it('each fills its box exactly, whatever its shape', () => {
    const p = mkProject('x', { w: 1080, h: 1920 }),
      c = p.comps[p.order[0]]
    p.assets = { a: asset('a'), b: asset('b', 1080, 1920) }
    for (const s of Object.values(SPLITS))
      s.boxes(c).forEach((b, i) => {
        const l = layerFromAsset(p.assets[i ? 'b' : 'a'], c, 0)
        put(p, c, l, b)
        put(p, c, l, b)
        const k = (l.p.scale.v as number[])[0] / 100,
          q = l.p.pos.v as number[]
        expect(l.masks.length).toBe(b.w < 1 || b.h < 1 ? 1 : 0)
        if (l.masks[0]) {
          const xs = l.masks[0].pts.map(m => (m.x - p.assets[l.asset!].w / 2) * k + q[0]),
            ys = l.masks[0].pts.map(m => (m.y - p.assets[l.asset!].h / 2) * k + q[1])
          expect(Math.min(...xs)).toBeCloseTo(b.x * c.w, 3)
          expect(Math.max(...xs)).toBeCloseTo((b.x + b.w) * c.w, 3)
          expect(Math.min(...ys)).toBeCloseTo(b.y * c.h, 3)
          expect(Math.max(...ys)).toBeCloseTo((b.y + b.h) * c.h, 3)
          expect(p.assets[l.asset!].w * k).toBeGreaterThanOrEqual(b.w * c.w - 0.01)
          expect(p.assets[l.asset!].h * k).toBeGreaterThanOrEqual(b.h * c.h - 0.01)
        }
      })
  })
})
describe('before and after', () => {
  const make = () => {
    const p = mkProject('x', { w: 1080, h: 1920, dur: 8 }),
      c = p.comps[p.order[0]]
    p.assets = { a: asset('a') }
    const v = layerFromAsset(p.assets.a, c, 0)
    v.out = 8
    v.effects = [mkEffect('look')]
    v.p.scale = { v: [200, 200, 100], k: [mkKey(0, [200, 200, 100]), mkKey(1, [300, 300, 100])] }
    const s = layerFromAsset(p.assets.a, c, 0)
    s.p.scale = pr([20, 20, 100])
    s.name = 'sticker'
    c.layers = [mkLayer('text', c), mkLayer('adjust', c), s, v]
    return { p, c }
  }
  it('takes everything off that was added, and keeps the timing', () => {
    const { p, c } = make(),
      r = bare(p, c)
    expect(r.layers).toHaveLength(1)
    expect(r.layers[0]).toMatchObject({ effects: [], audio: false, in: 0, out: 8, start: 0 })
    expect(r.layers[0].p.scale.k).toBeUndefined()
    expect(c.layers).toHaveLength(4)
    expect(c.layers[3].effects).toHaveLength(1)
  })
  it('has sound once, and the line and the picture move together', () => {
    const { p, c } = make()
    for (const how of ['sweep', 'stack', 'first'] as const) {
      const [, k] = beforeAfter(p, c, how)
      expect(k.layers.filter(l => l.audio)).toHaveLength(1)
      expect(k.dur).toBeGreaterThanOrEqual(8)
    }
    const k = beforeAfter(p, c, 'sweep')[1],
      line = k.layers.find(l => l.name === 'Line')!,
      m = k.layers.find(l => l.name === 'After')!.masks[0]
    for (const t of [1, 2, 3, 4.4, 5.2, 7])
      expect(Math.abs(vec(line.p.pos, t)[0] - (evalProp(m.p.offset, t) as number[])[0])).toBeLessThan(21)
  })
  it('says when there is nothing to compare', () => {
    const p = mkProject('x'),
      c = p.comps[p.order[0]]
    c.layers = [mkLayer('text', c)]
    expect(() => beforeAfter(p, c, 'sweep')).toThrow(/full-frame/)
  })
})
describe('every size', () => {
  it('clips still fill the frame and nothing hangs over the edge', () => {
    const p = mkProject('x', { w: 1080, h: 1920 }),
      c = p.comps[p.order[0]]
    p.assets = { a: asset('a'), s: asset('s', 400, 400, 'image') }
    const v = layerFromAsset(p.assets.a, c, 0),
      z = layerFromAsset(p.assets.a, c, 0)
    z.p.scale = {
      v: z.p.scale.v,
      k: [
        mkKey(0, z.p.scale.v),
        mkKey(
          1,
          (z.p.scale.v as number[]).map((x, i) => (i < 2 ? x * 1.2 : x)),
        ),
      ],
    }
    const st = layerFromAsset(p.assets.s, c, 0)
    st.p.scale = pr([80, 80, 100])
    st.p.pos = pr([900, 1700, 0])
    const t = mkLayer('text', c)
    t.p.pos = pr([540, 1650, 0])
    c.layers = [t, st, z, v]
    for (const [, , w, h] of SIZES) {
      const k = reshape(p, c, w, h, () => [980, 300])
      expect([k.w, k.h]).toEqual([w, h])
      expect(k.id).not.toBe(c.id)
      for (const l of k.layers.slice(2))
        for (const x of [l.p.scale.v, ...(l.p.scale.k ?? []).map(q => q.v)] as number[][]) {
          expect((1920 * x[0]) / 100).toBeGreaterThanOrEqual(w - 1)
          expect((1080 * x[1]) / 100).toBeGreaterThanOrEqual(h - 1)
        }
      for (const [l, W, H] of [
        [k.layers[0], 980, 300],
        [k.layers[1], 400, 400],
      ] as const) {
        const s = (l.p.scale.v as number[])[0] / 100,
          q = l.p.pos.v as number[]
        expect(q[0] - (W * s) / 2).toBeGreaterThanOrEqual(-1)
        expect(q[0] + (W * s) / 2).toBeLessThanOrEqual(w + 1)
        expect(q[1] - (H * s) / 2).toBeGreaterThanOrEqual(-1)
        expect(q[1] + (H * s) / 2).toBeLessThanOrEqual(h + 1)
      }
    }
    expect(c.w).toBe(1080)
  })
})
describe('rough cut', () => {
  const flat = (hot: [number, number][], dur = 20) => ({
    every: 0.5,
    s: Array.from({ length: dur * 2 }, (_, i) => (hot.some(([a, b]) => i / 2 >= a && i / 2 < b) ? 0.9 : 0.3)),
  })
  it('likes movement, not shaking or the dark', () => {
    const s = (move: number, light = 0.5, sharp = 0.2) => score({ move, light, sharp })
    expect(s(0.08)).toBeGreaterThan(s(0.005))
    expect(s(0.08)).toBeGreaterThan(s(0.3))
    expect(s(0.08)).toBeGreaterThan(s(0.08, 0.03))
    expect(s(0.08)).toBeGreaterThan(s(0.08, 0.5, 0.01))
  })
  it('picks the best parts, in order, without repeating', () => {
    const b = best(
      flat([
        [12, 15],
        [4, 7],
      ]),
      3,
      2,
      20,
    )
    expect(b).toEqual([4, 12])
    expect(best(flat([]), 5, 9, 20).length).toBe(4)
    expect(best(flat([]), 30, 2, 20)).toEqual([0])
  })
  it('fills the time asked for, or what there is', () => {
    const cs = ['a', 'b'].map(id => ({
        a: asset(id),
        r: flat([
          [4, 7],
          [12, 15],
        ]),
      })),
      k = buildRough(cs, { w: 1080, h: 1920, fps: 30, total: 15, piece: 2.5 })
    expect(k.dur).toBeCloseTo(15)
    expect(k.layers).toHaveLength(6)
    k.layers.forEach((l, i) => {
      expect(l.in).toBeCloseTo(i * 2.5)
      expect(l.in - l.start).toBeGreaterThanOrEqual(0)
      expect(l.out - l.start).toBeLessThanOrEqual(20.001)
    })
    const short = buildRough([{ a: asset('a', 1920, 1080, 'video', 4), r: flat([], 4) }], {
      w: 1080,
      h: 1920,
      fps: 30,
      total: 60,
      piece: 2,
    })
    expect(short.dur).toBeCloseTo(4)
  })
  it('cuts on the beats of a song, and only the song is heard', () => {
    const beats = Array.from({ length: 60 }, (_, i) => 0.4 + i * 0.5),
      k = buildRough(
        [{ a: asset('a'), r: flat([[4, 9]]) }],
        { w: 1080, h: 1920, fps: 30, total: 10, piece: 2 },
        { a: { ...asset('m'), kind: 'audio', dur: 30 }, beats, every: 2 },
      )
    expect(k.dur).toBe(10)
    expect(k.layers.filter(l => l.audio)).toHaveLength(1)
    for (const l of k.layers.slice(1, -1)) expect(Math.min(...beats.map(b => Math.abs(b - l.in)))).toBeLessThan(1e-6)
  })
})
it('comments wrap, split long words and end in dots when they run out of room', () => {
  const w = (s: string) => s.length
  expect(wrap('one two three four', 9, 5, w)).toEqual(['one two', 'three', 'four'])
  expect(wrap('aaaaaaaaaaaa b', 5, 5, w)).toEqual(['aaaaa', 'aaaaa', 'aa b'])
  const r = wrap('a b c d e f g h i j k', 3, 2, w)
  expect(r).toHaveLength(2)
  expect(r[1].endsWith('…')).toBe(true)
  expect(r.every(x => x.length <= 3)).toBe(true)
})

import { packLook, readLook } from '../src/core/lookLink'
import { lookOf, stylize, TEXT_PRESETS } from '../src/core/textPresets'
import { nextYear, season } from '../src/core/season'
import { readLink, linkTo } from '../src/cloud/linkparse'
import { countdown } from '../src/ai/countdown'
const FONTS = ['Montserrat', ...new Set(TEXT_PRESETS.map(p => p.font))]
describe('a text look in a link', () => {
  it('comes out the way it went in, for every look we have', () => {
    for (const p of TEXT_PRESETS) {
      const c = mkComp(),
        a = mkLayer('text', c),
        b = mkLayer('text', c)
      stylize(a, p)
      const url = linkTo('look', packLook(lookOf(a, p.name)!)),
        go = readLink(url)!
      expect(url.length).toBeLessThan(600)
      expect(go.to).toBe('look')
      stylize(b, readLook(go.id, FONTS)!)
      const strip = (l: any) => {
        const { id: _i, ...r } = l
        return JSON.stringify({
          ...r,
          effects: r.effects.map((e: any) => ({
            t: e.type,
            p: Object.fromEntries(
              Object.entries(e.p).map(([k, v]: any) => [k, Array.isArray(v.v) ? v.v.map((x: number) => Math.round(x * 100) / 100) : v.v]),
            ),
          })),
          p: { ...r.p, fill: 0, stroke: 0 },
          text: { ...r.text, fillB: 0 },
        })
      }
      expect(strip(b), p.id).toBe(strip(a))
      for (const k of ['fill', 'stroke'] as const)
        (b.p[k].v as number[]).forEach((v, i) => expect(v).toBeCloseTo((a.p[k].v as number[])[i], 1))
    }
  })
  it('refuses anything else, and keeps numbers and names in line', () => {
    const enc = (x: unknown) =>
      btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(x))))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
    for (const x of [
      '',
      'abc',
      'a'.repeat(5000),
      enc({ a: 1, b: 'aaaaaaaaaaaaaaaaaaaaaaa' }),
      enc([2, 'x', 'Anton', 400, 0, 'ffffff']),
      enc(Array(18).fill(null)),
      '../../etc/passwd/////////////',
    ])
      expect(readLook(x, FONTS), x.slice(0, 20)).toBeNull()
    const p = readLook(
      enc([
        1,
        '<img src=x onerror=alert(1)>\u202e',
        'Evil", url(https://x.example)',
        1e9,
        999,
        'ff0000',
        0,
        'zz',
        1e9,
        7,
        0,
        99,
        -4000,
        '__proto__',
        1e9,
        {},
        -5,
        44,
      ]),
      FONTS,
    )!
    expect(p).toMatchObject({
      font: 'Montserrat',
      weight: 900,
      fill: [1, 0, 0],
      stroke: [0, 0, 0],
      strokeW: 60,
      animIn: 'None',
      animOut: 'None',
      animInDur: 5,
      animOutDur: 0,
      animBy: 'line',
      blend: 'overlay',
    })
    expect(p.name).not.toMatch(/[<>\u202e]/)
    expect(p.tilt).toBeUndefined()
    expect(p.fx).toBeUndefined()
  })
  it('keeps upper and lower case, which other links don’t need', () => {
    expect(readLink('https://editapp.pages.dev/look/AbCdEfGhIjKlMnOpQrStUv')).toEqual({ to: 'look', id: 'AbCdEfGhIjKlMnOpQrStUv' })
    expect(readLink('editapp://look/<script>aaaaaaaaaaaaaaaaaaaaa')).toBeNull()
    expect(readLink('https://editapp.pages.dev/c/@June')).toEqual({ to: 'creator', id: 'june' })
  })
})
describe('seasons', () => {
  it('know the date', () => {
    const s = (d: string) => season(new Date(d + 'T12:00'))
    expect([s('2026-12-10'), s('2026-12-24'), s('2027-01-01'), s('2027-01-09'), s('2027-02-14'), s('2027-06-01')]).toEqual([
      'winter',
      'newyear',
      'newyear',
      null,
      'valentine',
      null,
    ])
    expect(nextYear(new Date('2026-12-31T23:00'))).toBe(2027)
    expect(nextYear(new Date('2027-01-01T00:10'))).toBe(2027)
  })
  it('the countdown shows one number a second and ends on zero', () => {
    const c = mkComp({ dur: 20, w: 1080, h: 1920 }),
      l = countdown(c, { from: 10, at: 2, end: 'HAPPY NEW YEAR 2027', look: 'nye', burst: 'fireworks', stay: 5 }),
      n = l.filter(x => /^\d+$/.test(x.name))
    expect(n.map(x => x.name)).toEqual(['10', '9', '8', '7', '6', '5', '4', '3', '2', '1'])
    n.forEach((x, i) => expect([x.in, x.out]).toEqual([2 + i, 3 + i]))
    const end = l.find(x => x.name === 'HAPPY NEW YEAR 2027')!
    expect([end.in, end.out]).toEqual([12, 17])
    expect(end.text!.text.split('\n').length).toBeGreaterThan(1)
    expect(l.at(-1)!.effects[0].type).toBe('fireworks')
  })
})
