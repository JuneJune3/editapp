import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny'
import type { Asset } from '../core/types'
import { detectBeats, monoOf } from '../engine/audio'

/**
 * Watches an edit and says what happens in it: cuts, flashes, zooms, shakes, whips, speed changes and
 * colors, and which tool in EditApp does the same. It only looks. Nothing is built or changed.
 */
export type Kind =
  'cut' | 'flash' | 'dark' | 'negative' | 'zoom' | 'push' | 'shake' | 'whip' | 'spin' | 'blur' | 'split' | 'slow' | 'fast' | 'freeze' | 'bw'
export interface Use {
  group: 'preset' | 'transition' | 'effect' | 'velocity'
  id: string
  name: string
}
export interface Moment {
  t: number
  end: number
  kind: Kind
  say: string
  how: string
  use?: Use
}
interface Look {
  say: string[]
  colors: string[]
  use: Use[]
}
export interface Study {
  dur: number
  fps: number
  w: number
  h: number
  cuts: number[]
  beats: number[]
  bpm: number
  onBeat: number
  moments: Moment[]
  look: Look
  bars: boolean
}

// ---- one small picture per frame --------------------------------------------------------------
const N = 96
const B = 16,
  R = 7 // blocks of 16 pixels, looked for up to 7 pixels away
interface Shot {
  t: number
  g: Uint8Array
  luma: number
  sat: number
  sharp: number
  con: number
  hist: Float32Array
  rb: number
  dup: number
  dx: number
  dy: number
  zoom: number
  rot: number
  move: number
  lost: number
}

/** Boil a small RGBA picture down to numbers, and work out how it moved since the last one. */
function look(px: Uint8ClampedArray, t: number, prev: Shot | null): Shot {
  const n = N * N,
    g = new Uint8Array(n),
    hist = new Float32Array(64)
  let L = 0,
    S = 0,
    L2 = 0
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = px[j],
      q = px[j + 1],
      b = px[j + 2],
      y = (r * 77 + q * 150 + b * 29) >> 8,
      mx = r > q ? (r > b ? r : b) : q > b ? q : b,
      mn = r < q ? (r < b ? r : b) : q < b ? q : b
    g[i] = y
    L += y
    L2 += y * y
    S += mx > 24 ? (mx - mn) / mx : 0
    hist[(r >> 6) * 16 + (q >> 6) * 4 + (b >> 6)]++
  }
  for (let i = 0; i < 64; i++) hist[i] /= n
  let sh = 0
  for (let y = 1; y < N - 1; y += 2)
    for (let x = 1; x < N - 1; x += 2) {
      const i = y * N + x,
        l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - N] - g[i + N]
      sh += l * l
    }
  const luma = L / n / 255,
    con = Math.sqrt(Math.max(0, L2 / n - (L / n) ** 2)) / 255
  const s: Shot = {
    t,
    g,
    luma,
    sat: S / n,
    sharp: Math.sqrt(sh / (n / 4)) / 255,
    con,
    hist,
    rb: 0,
    dup: 255,
    dx: 0,
    dy: 0,
    zoom: 0,
    rot: 0,
    move: 0,
    lost: 1,
  }
  s.rb = split(px)
  if (prev) {
    let d = 0
    for (let i = 0; i < n; i++) d += Math.abs(g[i] - prev.g[i])
    s.dup = d / n
    if (s.dup < 0.35) s.lost = 0
    else motion(prev.g, g, s)
  }
  return s
}
/** How badly red and blue line up: low when they sit on each other, near 1 when an RGB split has pulled them apart. */
function split(px: Uint8ClampedArray): number {
  const e: number[] = []
  for (let d = -8; d <= 8; d++) {
    let v = 0,
      n = 0
    for (let y = 4; y < N - 4; y += 3)
      for (let x = 11; x < N - 9; x += 2) {
        const i = (y * N + x) * 4,
          j = i + d * 4 + 2,
          k = px[i] - px[i - 8] - px[j] + px[j - 8]
        v += k < 0 ? -k : k
        n++
      }
    e.push(v / n)
  }
  const mid = med(e)
  return mid < 5 ? 0 : Math.min(1.2, e[8] / mid)
}
const M = N / 4
const tiny = (g: Uint8Array) => {
  const o = new Float32Array(M * M)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) o[(y >> 2) * M + (x >> 2)] += g[y * N + x] / 16
  return o
}
/** Big jumps between two frames (a whip pan) are found on a much smaller picture first. */
function leap(a: Uint8Array, b: Uint8Array): [number, number] {
  const p = tiny(a),
    q = tiny(b)
  let best = 0,
    bx = 0,
    by = 0,
    zero = 0
  for (let r = 0; r <= 10; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx += Math.abs(dy) === r ? 1 : 2 * r || 1) {
        let e = 0,
          n = 0
        for (let y = Math.max(0, dy); y < Math.min(M, M + dy); y++)
          for (let x = Math.max(0, dx); x < Math.min(M, M + dx); x++) {
            const d = q[y * M + x] - p[(y - dy) * M + x - dx]
            e += d < 0 ? -d : d
            n++
          }
        e = e / n + r * 0.12
        if (!r) {
          best = zero = e
          if (zero < 4) return [0, 0]
        } else if (e < best) {
          best = e
          bx = dx
          by = dy
        }
      }
  return best < zero * 0.55 && Math.max(Math.abs(bx), Math.abs(by)) > 1 ? [bx * 4, by * 4] : [0, 0]
}
/** Match blocks between two pictures, then describe the whole move as slide + zoom + turn. */
function motion(a: Uint8Array, b: Uint8Array, out: Shot) {
  const [cx, cy] = leap(a, b),
    vs: [number, number, number, number, number][] = []
  let miss = 0,
    all = 0
  for (let by = 0; by + B <= N; by += B)
    for (let bx = 0; bx + B <= N; bx += B) {
      let lo = 255,
        hi = 0
      for (let y = 0; y < B; y += 3)
        for (let x = 0; x < B; x += 3) {
          const v = b[(by + y) * N + bx + x]
          if (v < lo) lo = v
          if (v > hi) hi = v
        }
      if (hi - lo < 14) continue // nothing to hold on to in a flat block
      all++
      let best = 1e9,
        mx = 0,
        my = 0
      for (let r = 0; r <= R; r++)
        for (let ey = -r; ey <= r; ey++)
          for (let ex = -r; ex <= r; ex += Math.abs(ey) === r ? 1 : 2 * r || 1) {
            const dx = ex + cx,
              dy = ey + cy,
              y0 = by - dy,
              x0 = bx - dx
            if (y0 < 0 || x0 < 0 || y0 + B > N || x0 + B > N) continue
            let e = (Math.abs(ex) + Math.abs(ey)) * 10 // ties go to the smaller move
            for (let y = 0; y < B && e < best; y += 2) {
              let i = (by + y) * N + bx,
                j = (y0 + y) * N + x0
              for (let x = 0; x < B; x += 2, i += 2, j += 2) {
                const d = b[i] - a[j]
                e += d < 0 ? -d : d
              }
            }
            if (e < best) {
              best = e
              mx = dx
              my = dy
            }
          }
      if (best > 1e8) {
        all--
        continue
      } // it came from outside the picture
      const per = best / ((B * B) / 4)
      if (per > 22) miss++
      else vs.push([bx + B / 2 - N / 2, by + B / 2 - N / 2, mx, my, per])
    }
  out.lost = all ? miss / all : 0
  if (vs.length < 4) return
  // fit once, drop the blocks that disagree (a person walking through), fit again
  let use = vs,
    tx = 0,
    ty = 0,
    z = 0,
    w = 0
  for (let pass = 0; pass < 3; pass++) {
    const n = use.length
    let sx = 0,
      sy = 0,
      su = 0,
      sv = 0
    for (const [x, y, u, v] of use) {
      sx += x
      sy += y
      su += u
      sv += v
    }
    sx /= n
    sy /= n
    su /= n
    sv /= n
    let q = 0,
      a1 = 0,
      b1 = 0
    for (const [x, y, u, v] of use) {
      const X = x - sx,
        Y = y - sy,
        U = u - su,
        V = v - sv
      q += X * X + Y * Y
      a1 += X * U + Y * V
      b1 += X * V - Y * U
    }
    z = q ? a1 / q : 0
    w = q ? b1 / q : 0
    tx = su - (z * sx - w * sy)
    ty = sv - (w * sx + z * sy)
    const off = (m: (typeof use)[0]) => Math.hypot(m[2] - (tx + z * m[0] - w * m[1]), m[3] - (ty + w * m[0] + z * m[1])),
      keep = use.filter(m => off(m) < 1.6)
    if (keep.length < Math.max(4, vs.length * 0.4)) break
    use = keep
  }
  out.dx = tx / N
  out.dy = ty / N
  out.zoom = z
  out.rot = (w * 180) / Math.PI
  out.move = vs.reduce((s, v) => s + Math.hypot(v[2], v[3]), 0) / vs.length / N
}

// ---- reading the story ------------------------------------------------------------------------
const P = (id: string, name: string): Use => ({ group: 'preset', id, name }),
  T = (id: string, name: string): Use => ({ group: 'transition', id, name }),
  E = (id: string, name: string): Use => ({ group: 'effect', id, name }),
  V = (id: string, name: string): Use => ({ group: 'velocity', id, name })
const med = (a: number[]) => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y)
  return s[s.length >> 1]
}
const apart = (a: Shot, b: Shot) => {
  let d = 0
  for (let i = 0; i < 64; i++) d += Math.abs(a.hist[i] - b.hist[i])
  return d / 2
}
/** Alike when compared by shape, not brightness: 1 the same, 0 unrelated, -1 a negative. */
function alike(a: Shot, b: Shot): number {
  const n = a.g.length,
    ma = a.luma * 255,
    mb = b.luma * 255
  let p = 0,
    q = 0,
    r = 0
  for (let i = 0; i < n; i += 2) {
    const x = a.g[i] - ma,
      y = b.g[i] - mb
    p += x * y
    q += x * x
    r += y * y
  }
  return q && r ? p / Math.sqrt(q * r) : 0
}
const hex = (r: number, g: number, b: number) =>
  '#' +
  [r, g, b]
    .map(x =>
      Math.round(Math.max(0, Math.min(255, x)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`
const secs = (x: number) => (x < 0.095 ? 'a few frames' : `${x < 1 ? Math.round(x * 10) / 10 || 0.1 : Math.round(x * 10) / 10} s`)

function tell(f: Shot[], fps: number): { cuts: number[]; moments: Moment[] } {
  const n = f.length,
    dt = 1 / fps,
    out: Moment[] = []
  if (n < 3) return { cuts: [], moments: [] }
  const lum = f.map(s => s.luma),
    base = (i: number, w = Math.round(fps * 0.5)) => med(lum.slice(Math.max(0, i - w), Math.min(n, i + w + 1)))
  // bright and dark hits first, because a cut can hide inside one
  const covered = new Uint8Array(n)
  for (let i = 1; i < n; i++) {
    const b = base(i),
      up = f[i].luma - b,
      bright = up > 0.2 && f[i].luma > 0.62 && f[i].con < 0.22,
      dark = f[i].luma < 0.035 && b > 0.08
    if (!bright && !dark) continue
    let e = i
    while (e + 1 < n && (bright ? f[e + 1].luma - b > 0.08 : f[e + 1].luma < 0.05)) e++
    let s = i
    while (s > 1 && (bright ? f[s - 1].luma - b > 0.08 : f[s - 1].luma < 0.05)) s--
    if ((e - s) * dt < 0.7) {
      for (let k = s; k <= e; k++) covered[k] = 1
      out.push(
        bright
          ? {
              t: f[s].t,
              end: f[e].t + dt,
              kind: 'flash',
              say: 'White flash',
              how: 'Bright for ' + secs((e - s + 1) * dt),
              use: P('flashhit', 'White flash'),
            }
          : {
              t: f[s].t,
              end: f[e].t + dt,
              kind: 'dark',
              say: 'Blink to black',
              how: 'Black for ' + secs((e - s + 1) * dt),
              use: T('t-fade', 'Fade to black'),
            },
      )
    }
    i = e
  }
  // negatives: the same picture with light and dark swapped
  for (let i = 1; i < n; i++)
    if (!covered[i] && f[i].con > 0.05 && alike(f[i - 1], f[i]) < -0.45) {
      let e = i
      while (e + 1 < n && alike(f[e], f[e + 1]) > -0.3 && (e - i) * dt < 1) e++
      if (e + 1 < n && (e - i) * dt < 1) {
        for (let k = i; k <= e + 1; k++) covered[k] = 1
        out.push({
          t: f[i].t,
          end: f[e].t + dt,
          kind: 'negative',
          say: 'Negative blink',
          how: 'Colors flip for ' + secs((e - i + 1) * dt),
          use: P('inverthit', 'Invert blink'),
        })
        i = e + 1
      }
    }
  // cuts: the picture turns into a different one from one frame to the next
  const cuts: number[] = [],
    score = f.map((s, i) => (i ? apart(f[i - 1], s) * 0.55 + s.lost * 0.45 : 0))
  for (let i = 1; i < n; i++) {
    if (covered[i]) continue
    const near = [...score.slice(Math.max(1, i - 6), i), ...score.slice(i + 1, i + 7)],
      m = med(near),
      v = score[i]
    if (
      v > Math.max(0.3, m * 2.4 + 0.1) &&
      v >= Math.max(...near.slice(0, 6), ...near.slice(6)) * 0.92 &&
      alike(f[i - 1], f[i]) < 0.62 &&
      f[i].t - (cuts[cuts.length - 1] ?? -1) > 0.07
    )
      cuts.push(f[i].t)
  }
  for (const m of out)
    if (m.kind === 'flash' || m.kind === 'dark') {
      const a = f.findIndex(s => s.t >= m.t - dt * 1.5),
        b = Math.min(n - 1, f.findIndex(s => s.t >= m.end - dt / 2) + 1 || n - 1)
      if (a >= 0 && (alike(f[a], f[b]) < 0.5 || apart(f[a], f[b]) > 0.45) && !cuts.some(c => c >= m.t - 0.05 && c <= m.end + 0.05)) {
        let top = a
        for (let i = a; i <= b; i++) if (m.kind === 'flash' ? f[i].luma > f[top].luma : f[i].luma < f[top].luma) top = i
        cuts.push(f[top].t)
        m.how += ', hiding a cut'
        if (m.kind === 'flash') m.use = T('t-flash', 'Flash')
      }
    }
  cuts.sort((a, b) => a - b)
  const nearCut = (t: number, w = 0.28) => cuts.find(c => Math.abs(c - t) < w),
    at = (t: number) => Math.max(0, Math.min(n - 1, Math.round(t * fps)))
  const edges = [0, ...cuts, f[n - 1].t + dt],
    usual = med(f.filter(s => s.lost < 0.5).map(s => s.sharp)) || 0.01
  const add = (m: Moment) => {
    if (!out.some(o => o.kind === m.kind && m.t < o.end + 0.12 && m.end > o.t - 0.12)) out.push(m)
  }
  const isCut = new Set(cuts.map(at))

  // whips, spins and quick zooms, mostly right at a cut
  const run = (
    get: (s: Shot) => number,
    floor: number,
    total: number,
    longest: number,
    f2: (a: number, b: number, sum: number) => void,
  ) => {
    for (let i = 1; i < n; i++) {
      const s = Math.sign(get(f[i]))
      if (!s || Math.abs(get(f[i])) < floor || isCut.has(i) || covered[i] || f[i].lost > 0.7) continue
      let e = i,
        sum = get(f[i])
      while (
        e + 1 < n &&
        !isCut.has(e + 1) &&
        !covered[e + 1] &&
        Math.sign(get(f[e + 1])) === s &&
        Math.abs(get(f[e + 1])) >= floor * 0.55
      ) {
        e++
        sum += get(f[e])
      }
      if (Math.abs(sum) >= total && (e - i + 1) * dt <= longest) f2(i, e, sum)
      i = e
    }
  }
  const osc = (a: number, b: number) => {
    let turns = 0,
      amp = 0,
      px = 0,
      py = 0
    for (let i = Math.max(1, a); i <= Math.min(n - 1, b); i++) {
      const { dx, dy } = f[i]
      if (Math.abs(dx) > 0.006) {
        if (px && Math.sign(dx) !== px) turns++
        px = Math.sign(dx)
      }
      if (Math.abs(dy) > 0.006) {
        if (py && Math.sign(dy) !== py) turns++
        py = Math.sign(dy)
      }
      amp = Math.max(amp, Math.hypot(dx, dy))
    }
    return { turns, amp }
  }
  const win = Math.max(4, Math.round(fps * 0.4))
  for (let i = 1; i + win < n; i++) {
    const o = osc(i, i + win)
    if (o.turns >= 4 && o.amp > 0.012) {
      let e = i + win
      while (e + 1 < n && osc(e - win + 1, e + 1).turns >= 3) e++
      const strong = (j: number) => Math.hypot(f[j].dx, f[j].dy) > o.amp * 0.28
      let s = i
      while (s < e && !strong(s)) s++
      const last = e
      while (e > s && !strong(e)) e--
      const big = o.amp > 0.045
      add({
        t: f[s].t,
        end: f[e].t,
        kind: 'shake',
        say: big ? 'Hard shake' : 'Shake',
        how: `The picture jolts back and forth for ${secs((e - s) * dt)}`,
        use: big ? P('impact', 'Impact shake') : o.amp > 0.022 ? P('twitch', 'Twitch') : P('handheld', 'Handheld'),
      })
      i = last
    }
  }
  const shaky = (t: number) => out.some(m => m.kind === 'shake' && t > m.t - 0.05 && t < m.end + 0.05)
  run(
    s => s.rot,
    0.8,
    7,
    0.8,
    (a, b, sum) =>
      add({
        t: f[a].t,
        end: f[b].t + dt,
        kind: 'spin',
        say: 'Spin',
        how: `Turns ${Math.round(Math.abs(sum))}° in ${secs((b - a + 1) * dt)}`,
        use: (nearCut(f[a].t) ?? nearCut(f[b].t)) ? T('t-spin', 'Spin') : P('spinin', 'Spin in'),
      }),
  )
  const spins = (t: number) => out.some(m => m.kind === 'spin' && t > m.t - 0.12 && t < m.end + 0.12)
  run(
    s => s.zoom,
    0.012,
    0.07,
    0.7,
    (a, b, sum) => {
      const t = f[a].t,
        c = nearCut(f[sum > 0 ? b : a].t) ?? nearCut(t),
        len = (b - a + 1) * dt
      if (spins(t) || (shaky(t) && Math.abs(sum) < 0.3)) return
      add({
        t,
        end: f[b].t + dt,
        kind: 'zoom',
        say: sum > 0 ? (c ? 'Zoom through the cut' : 'Punch in') : c ? 'Zooms out of the cut' : 'Snap back',
        how: `${pct(Math.exp(sum) - 1)} ${sum > 0 ? 'closer' : 'wider'} in ${secs(len)}`,
        use: c ? (sum > 0 ? T('t-zoom', 'Zoom through') : T('t-zoomin', 'Zoom in')) : P('zoomin', 'Punch in'),
      })
    },
  )
  run(
    s => s.dx,
    0.025,
    0.13,
    0.5,
    (a, b, sum) => {
      if (shaky(f[a].t)) return
      const c = nearCut(f[b].t) ?? nearCut(f[a].t)
      add({
        t: f[a].t,
        end: f[b].t + dt,
        kind: 'whip',
        say: `Whip ${sum < 0 ? 'left' : 'right'}`,
        how: `Slides ${pct(Math.min(1, Math.abs(sum)))} of the width in ${secs((b - a + 1) * dt)}${c === undefined ? '' : ', across a cut'}`,
        use: c === undefined ? P('slidein', 'Whip in') : sum < 0 ? T('t-left', 'Whip left') : T('t-right', 'Whip right'),
      })
    },
  )
  run(
    s => s.dy,
    0.025,
    0.13,
    0.5,
    (a, b, sum) => {
      if (shaky(f[a].t)) return
      const c = nearCut(f[b].t) ?? nearCut(f[a].t)
      add({
        t: f[a].t,
        end: f[b].t + dt,
        kind: 'whip',
        say: `Whip ${sum < 0 ? 'up' : 'down'}`,
        how: `Slides ${pct(Math.min(1, Math.abs(sum)))} of the height in ${secs((b - a + 1) * dt)}${c === undefined ? '' : ', across a cut'}`,
        use: c === undefined ? P('dropin', 'Drop in') : sum < 0 ? T('t-up', 'Whip up') : T('t-down', 'Whip down'),
      })
    },
  )
  // color splits and blur, for a moment or over a cut
  const spans = (on: (i: number) => boolean, min: number, max: number, f2: (a: number, b: number) => void) => {
    for (let i = 1; i < n; i++)
      if (on(i)) {
        let e = i
        while (e + 1 < n && (on(e + 1) || (e + 2 < n && on(e + 2)))) e++
        const len = (e - i + 1) * dt
        if (len >= min && len <= max) f2(i, e)
        i = e
      }
  }
  const rbs = med(f.filter(s => s.rb > 0).map(s => s.rb))
  spans(
    i => !covered[i] && f[i].rb > 0.68 && f[i].rb > rbs + 0.2,
    dt * 2.5,
    1.5,
    (a, b) =>
      add({
        t: f[a].t,
        end: f[b].t + dt,
        kind: 'split',
        say: 'RGB split',
        how: `Red and blue pull apart for ${secs((b - a + 1) * dt)}`,
        use: nearCut(f[a].t) === undefined ? P('rgbhit', 'RGB hit') : T('t-rgb', 'RGB split'),
      }),
  )
  spans(
    i => !covered[i] && f[i].sharp < usual * 0.38 && f[i].con > 0.05 && f[i].luma > 0.06,
    dt * 2.5,
    0.8,
    (a, b) => {
      if (nearCut((f[a].t + f[b].t) / 2, 0.35) !== undefined)
        add({
          t: f[a].t,
          end: f[b].t + dt,
          kind: 'blur',
          say: 'Blur into the next shot',
          how: `Out of focus for ${secs((b - a + 1) * dt)}`,
          use: T('t-blur', 'Blur'),
        })
    },
  )

  // inside each shot: a slow push, a freeze, or a change of speed
  const quick = new Uint8Array(n)
  for (const m of out)
    if (['zoom', 'whip', 'spin', 'shake', 'flash', 'dark', 'negative', 'split'].includes(m.kind))
      for (let i = at(m.t) - 1; i <= at(m.end) + 1; i++) if (i >= 0 && i < n) quick[i] = 1
  for (let k = 0; k + 1 < edges.length; k++) {
    let a = at(edges[k]) + 1,
      b = at(edges[k + 1] - dt)
    const eased = (t: number) =>
      out.some(m => ['zoom', 'whip', 'spin', 'blur', 'flash', 'split'].includes(m.kind) && m.t < t + 0.3 && m.end > t - 0.3)
        ? Math.round(0.3 * fps)
        : 0
    if (k) a += eased(edges[k])
    if (k + 2 < edges.length) b -= eased(edges[k + 1])
    while (a < b && (quick[a] || covered[a])) a++
    while (b > a && (quick[b] || covered[b])) b--
    const len = (b - a) * dt
    if (len < 0.5) continue
    // a push is too slow to see between two frames, so look further apart
    const hop = Math.max(3, Math.round(fps * 0.3))
    let z = 0,
      same = 0,
      hops = 0
    if (len > 0.8)
      for (let i = a; i + hop <= b; i += hop) {
        if (quick[i] || quick[i + hop]) continue
        const q = { dx: 0, dy: 0, zoom: 0, rot: 0, move: 0, lost: 1 } as Shot
        motion(f[i].g, f[i + hop].g, q)
        if (q.lost > 0.5 || Math.hypot(q.dx, q.dy) > Math.abs(q.zoom)) continue
        z += q.zoom
        hops++
        same += Math.sign(q.zoom)
      }
    if (hops > 1 && Math.abs(z) > 0.03 && Math.abs(z / (hops * hop * dt)) > 0.012 && Math.abs(same) > hops * 0.6)
      add({
        t: f[a].t,
        end: f[b].t,
        kind: 'push',
        say: z > 0 ? 'Slow push in' : 'Slow pull out',
        how: `${pct(Math.exp((z * (b - a)) / (hops * hop)) - 1)} over ${secs(len)}`,
        use: P('zoomout', 'Slow push'),
      })
    const alive = Math.max(...f.slice(a, b + 1).map(x => x.dup)) > 1.2
    let s0 = -1
    if (alive)
      for (let i = a; i <= b + 1; i++) {
        const still = i <= b && f[i].dup < 0.1 && !covered[i]
        if (still && s0 < 0) s0 = i
        if (!still && s0 >= 0) {
          if ((i - s0) * dt > 0.22)
            add({
              t: f[s0].t,
              end: f[i - 1].t,
              kind: 'freeze',
              say: 'Freeze',
              how: `Holds one picture for ${secs((i - s0) * dt)}`,
              use: undefined,
            })
          s0 = -1
        }
      }
    // movement over time, evened out; a ramp is when it climbs or drops several times over
    const idx: number[] = []
    for (let i = a; i <= b; i++) if (!quick[i]) idx.push(i)
    const mv = idx.map(i => f[i].move + (f[i].lost > 0.4 && f[i].dup > 6 ? 0.06 : 0)),
      w = Math.max(3, Math.round(fps * 0.13)),
      avg = mv.map((_, i) => {
        let s = 0,
          m = 0
        for (let j = Math.max(0, i - w); j <= Math.min(mv.length - 1, i + w); j++) {
          s += mv[j]
          m++
        }
        return s / m
      }),
      hi = Math.max(...avg),
      lo = Math.min(...avg)
    if (mv.length * dt > 0.5 && hi > 0.008 && hi > lo * 3.2) {
      const mid = (hi + lo) / 2
      let i = 0
      const seg: { a: number; b: number; fast: boolean }[] = []
      while (i < avg.length) {
        const fast = avg[i] > mid
        let e = i
        while (e + 1 < avg.length && avg[e + 1] > mid === fast) e++
        seg.push({ a: i, b: e, fast })
        i = e + 1
      }
      const real = seg.filter(s => (s.b - s.a + 1) * dt > 0.1)
      if (real.length > 1) {
        const pat = real.map(s => (s.fast ? 'fast' : 'slow')),
          first = pat[0],
          many = real.length,
          use =
            many >= 4
              ? V('v-montage', 'Montage')
              : many === 3
                ? first === 'fast'
                  ? V('v-hero', 'Hero')
                  : V('v-jump', 'Jump')
                : first === 'fast'
                  ? V('v-in', 'Fast in')
                  : V('v-out', 'Fast out')
        add({
          t: f[a].t,
          end: f[b].t,
          kind: first === 'fast' ? 'fast' : 'slow',
          say: 'Speed ramp',
          how: pat.slice(0, 4).join(', then ') + (many > 4 ? ', and on' : ''),
          use,
        })
      }
    }
  }
  spans(
    i => f[i].sat < 0.035 && f[i].luma > 0.05 && f[i].luma < 0.95,
    0.3,
    1e9,
    (a, b) => {
      if (b - a < n * 0.9)
        add({
          t: f[a].t,
          end: f[b].t + dt,
          kind: 'bw',
          say: 'Black and white',
          how: `For ${secs((b - a + 1) * dt)}`,
          use: E('bw', 'Black & White'),
        })
    },
  )
  for (const c of cuts) out.push({ t: c, end: c + dt, kind: 'cut', say: 'Cut', how: '', use: undefined })
  return { cuts, moments: out.sort((x, y) => x.t - y.t || (x.kind === 'cut' ? 1 : -1)) }
}

/** Put the overall color into words, with the closest tools. Pixels come from a handful of frames. */
function readLook(px: Uint8ClampedArray[]): { look: Look; bars: boolean } {
  let n = 0,
    L = 0,
    L2 = 0,
    S = 0
  const sh = [0, 0, 0, 0],
    hi = [0, 0, 0, 0],
    bins = new Map<number, number[]>()
  for (const p of px)
    for (let j = 0; j < p.length; j += 8) {
      const r = p[j],
        g = p[j + 1],
        b = p[j + 2],
        y = (r * 77 + g * 150 + b * 29) / 256,
        mx = Math.max(r, g, b),
        mn = Math.min(r, g, b)
      n++
      L += y
      L2 += y * y
      S += mx > 20 ? (mx - mn) / mx : 0
      const q = y < 70 ? sh : y > 165 ? hi : null
      if (q) {
        q[0] += r
        q[1] += g
        q[2] += b
        q[3]++
      }
      const k = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5),
        c = bins.get(k) ?? [0, 0, 0, 0]
      c[0] += r
      c[1] += g
      c[2] += b
      c[3]++
      bins.set(k, c)
    }
  const luma = L / n / 255,
    con = Math.sqrt(L2 / n - (L / n) ** 2) / 255,
    sat = S / n,
    tint = (q: number[]) => (q[3] < n * 0.03 ? null : { warm: (q[0] - q[2]) / q[3], green: (q[1] - (q[0] + q[2]) / 2) / q[3] }),
    a = tint(sh),
    z = tint(hi),
    say: string[] = [],
    use: Use[] = []
  say.push(
    luma < 0.24 ? 'Dark' : luma > 0.58 ? 'Bright' : 'Medium brightness',
    con > 0.27 ? 'strong contrast' : con < 0.15 ? 'soft contrast' : 'normal contrast',
    sat < 0.05 ? 'no color' : sat < 0.2 ? 'faded color' : sat > 0.5 ? 'rich color' : 'natural color',
  )
  if (a && a.warm < -14) say.push('blue shadows')
  else if (a && a.warm > 16) say.push('warm shadows')
  if (z && z.warm > 22) say.push('warm highlights')
  else if (z && z.warm < -14) say.push('cool highlights')
  const film = (name: string) => E('look', 'Filter: ' + name)
  if (sat < 0.05) use.push(P('ccmanga', 'Manga'), film('Noir'))
  else if (a && a.warm < -12 && z && z.warm > 12) use.push(film('Teal & orange'))
  else if (z && z.warm > 24) use.push(film('Golden hour'))
  else if (a && a.warm < -14) use.push(film('Cold steel'))
  else if (sat < 0.2) use.push(film(con > 0.24 ? 'Bleach bypass' : 'Faded film'))
  else if (con > 0.27) use.push(P('cchdr', 'Crisp quality'))
  if (luma < 0.24 && con > 0.16) use.push(P('ccdark', 'Dark cinematic'))
  if (!use.length) use.push(E('grade', 'Adjust'))
  // the main colors, skipping ones that look the same
  const colors: number[][] = []
  for (const c of [...bins.values()].sort((x, y) => y[3] - x[3])) {
    const v = [c[0] / c[3], c[1] / c[3], c[2] / c[3]]
    if (colors.every(o => Math.hypot(o[0] - v[0], o[1] - v[1], o[2] - v[2]) > 62)) colors.push(v)
    if (colors.length === 5) break
  }
  // black bars: the same black rows at the top and bottom of every picture
  const row = (p: Uint8ClampedArray, y: number) => {
      let m = 0
      for (let x = 0; x < N; x++) m = Math.max(m, p[(y * N + x) * 4], p[(y * N + x) * 4 + 1], p[(y * N + x) * 4 + 2])
      return m < 18
    },
    bars =
      px.length > 2 && luma > 0.06 && px.every(p => [1, 2, 3, N - 4, N - 3, N - 2].every(y => row(p, y))) && px.some(p => !row(p, N >> 1))
  return { look: { say, colors: colors.map(c => hex(c[0], c[1], c[2])), use }, bars }
}

// ---- doing it ---------------------------------------------------------------------------------
export async function study(a: Asset, blob: Blob, on: (done: number) => void, stop: () => boolean): Promise<Study> {
  if (a.kind !== 'video') throw new Error('Pick a video to learn from.')
  if (a.dur > 300) throw new Error('Pick something shorter than five minutes.')
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const track = (await input.getPrimaryVideoTrack())!,
      sink = new VideoSampleSink(track),
      cv = new OffscreenCanvas(N, N),
      x = cv.getContext('2d', { willReadFrequently: true })!
    x.imageSmoothingQuality = 'medium'
    const fps = Math.min(30, a.fps || 30),
      shots: Shot[] = [],
      keep: Uint8ClampedArray[] = [],
      every = Math.max(1, Math.floor((a.dur * fps) / 24))
    let next = 0,
      first = -1,
      i = 0
    for await (const s of sink.samples()) {
      if (stop()) {
        s.close()
        throw new Error('cancelled')
      }
      if (first < 0) first = s.timestamp
      const t = s.timestamp - first
      if (t + 1e-3 < next) {
        s.close()
        continue
      }
      next = ++i / fps
      const turn = Math.round(((s as any).rotation ?? 0) / 90) % 4,
        vf = s.toVideoFrame()
      s.close()
      x.save()
      if (turn) {
        x.translate(N / 2, N / 2)
        x.rotate((turn * Math.PI) / 2)
        x.translate(-N / 2, -N / 2)
      }
      x.drawImage(vf, 0, 0, N, N)
      x.restore()
      vf.close()
      const px = x.getImageData(0, 0, N, N).data
      shots.push(look(px, t, shots[shots.length - 1] ?? null))
      if (shots.length % every === 1 || every === 1) keep.push(px)
      if (i % 12 === 0) {
        on(Math.min(0.94, t / a.dur))
        await new Promise(r => setTimeout(r))
      }
    }
    if (shots.length < 3) throw new Error('That video is too short to learn from.')
    let beats: number[] = [],
      bpm = 0
    if (a.hasAudio)
      try {
        const r = detectBeats(await monoOf(a, 0, a.dur))
        beats = r.beats
        bpm = Math.round(r.bpm)
      } catch {
        /* no clear beat */
      }
    const { cuts, moments } = tell(shots, shots.length / Math.max(0.1, shots[shots.length - 1].t + 1 / fps)),
      hit = (t: number) => beats.some(b => Math.abs(b - t) < 0.075),
      { look: l, bars } = readLook(keep)
    for (const m of moments) if (hit(m.t)) m.how += m.how ? ', on the beat' : 'On the beat'
    on(1)
    return {
      dur: a.dur,
      fps: a.fps,
      w: a.w,
      h: a.h,
      cuts,
      beats,
      bpm,
      onBeat: cuts.length && beats.length ? cuts.filter(hit).length / cuts.length : 0,
      moments,
      look: l,
      bars,
    }
  } finally {
    input.dispose()
  }
}
