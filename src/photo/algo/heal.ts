import { type Box, boxOf, type Bytes, clamp, cut, nearest, paste, rng, widen } from './num'

/**
 * Stretch a soap film over the pixels that aren't known: their values run smoothly from the known ones around them.
 * `kind` per pixel: 0 to work out, 1 known, 2 not part of it. Coarse steps first, then finer ones, so big areas settle quickly.
 */
export function membrane(u: Float32Array, kind: Uint8Array, w: number, h: number, ch = 3, rounds = 3): Float32Array {
  let n = 0,
    red = 0
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++)
      if (!kind[i]) {
        n++
        if (!((x + y) & 1)) red++
      }
  if (!n) return u
  const list = new Int32Array(n)
  {
    let a = 0,
      b = red
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (!kind[i]) list[(x + y) & 1 ? b++ : a++] = i
  }
  if (w > 2 || h > 2) {
    const W = (w + 1) >> 1,
      H = (h + 1) >> 1,
      U = new Float32Array(W * H * ch),
      k = new Uint8Array(W * H)
    for (let y = 0, o = 0; y < H; y++)
      for (let x = 0; x < W; x++, o++) {
        let c = 0,
          open = false
        for (let v = 0; v < 2; v++)
          for (let s = 0; s < 2; s++) {
            const X = 2 * x + s,
              Y = 2 * y + v
            if (X >= w || Y >= h) continue
            const i = Y * w + X
            if (kind[i] === 1) {
              c++
              for (let q = 0; q < ch; q++) U[o * ch + q] += u[i * ch + q]
            } else if (!kind[i]) open = true
          }
        if (c) {
          k[o] = 1
          for (let q = 0; q < ch; q++) U[o * ch + q] /= c
        } else k[o] = open ? 0 : 2
      }
    membrane(U, k, W, H, ch, rounds)
    for (let j = 0; j < n; j++) {
      const i = list[j],
        x = i % w,
        y = (i - x) / w,
        X = x >> 1,
        Y = y >> 1,
        X1 = x & 1 ? Math.min(W - 1, X + 1) : Math.max(0, X - 1),
        Y1 = y & 1 ? Math.min(H - 1, Y + 1) : Math.max(0, Y - 1)
      const a = Y * W + X,
        b = Y * W + X1,
        c = Y1 * W + X,
        d = Y1 * W + X1,
        wa = k[a] === 2 ? 0 : 9,
        wb = k[b] === 2 ? 0 : 3,
        wc = k[c] === 2 ? 0 : 3,
        wd = k[d] === 2 ? 0 : 1,
        s = 1 / (wa + wb + wc + wd || 1)
      for (let q = 0; q < ch; q++) u[i * ch + q] = (U[a * ch + q] * wa + U[b * ch + q] * wb + U[c * ch + q] * wc + U[d * ch + q] * wd) * s
    }
  } else {
    let c = 0
    const m = [0, 0, 0, 0]
    for (let i = 0; i < w * h; i++)
      if (kind[i] === 1) {
        c++
        for (let q = 0; q < ch; q++) m[q] += u[i * ch + q]
      }
    for (let j = 0; j < n; j++) for (let q = 0; q < ch; q++) u[list[j] * ch + q] = c ? m[q] / c : 0
  }
  for (let r = 0; r < rounds * 2; r++) {
    const a = r & 1 ? red : 0,
      b = r & 1 ? n : red,
      over = r > 1 ? 1.25 : 1
    for (let j = a; j < b; j++) {
      const i = list[j],
        x = i % w,
        l = x > 0 && kind[i - 1] !== 2 ? i - 1 : i,
        rt = x < w - 1 && kind[i + 1] !== 2 ? i + 1 : i,
        t = i >= w && kind[i - w] !== 2 ? i - w : i,
        d = i + w < kind.length && kind[i + w] !== 2 ? i + w : i
      for (let q = 0; q < ch; q++) {
        const o = i * ch + q,
          v = u[o]
        u[o] = v + ((u[l * ch + q] + u[rt * ch + q] + u[t * ch + q] + u[d * ch + q]) * 0.25 - v) * over
      }
    }
  }
  return u
}

export interface HealOpts {
  /** 1 to 7: how far light and color from around the spot are averaged. Low suits fine detail, high suits coarse texture and soft areas. */ diffuse?: number
  /** how far in pixels the matching reaches into the area. Without it the whole area is matched. */ reach?: number
}
/** Put `src` into `dst` where `mask` is on, keeping its texture but taking light and color from what's around it. Soft masks fade in. */
export function heal(
  dst: Uint8ClampedArray,
  src: Uint8ClampedArray,
  mask: Uint8Array,
  w: number,
  h: number,
  o: HealOpts = {},
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dst),
    b = boxOf(mask, w, h)
  if (!b) return out
  const bx = widen(b, 1, w, h),
    cw = bx[2] - bx[0],
    c = bx[3] - bx[1],
    N = cw * c,
    kind = new Uint8Array(N).fill(2),
    u = new Float32Array(N * 3),
    ring: number[] = []
  const rad = Math.round(1 + clamp(o.diffuse ?? 4, 1, 7) * 0.8)
  for (let y = 0, i = 0; y < c; y++)
    for (let x = 0; x < cw; x++, i++) {
      const p = (y + bx[1]) * w + x + bx[0]
      if (mask[p]) {
        kind[i] = 0
        continue
      }
      if (!dst[p * 4 + 3] || !src[p * 4 + 3]) continue
      if ((x && mask[p - 1]) || (x < cw - 1 && mask[p + 1]) || (y && mask[p - w]) || (y < c - 1 && mask[p + w])) {
        kind[i] = 1
        ring.push(i)
      }
    }
  // along the border the difference is averaged a little, so coarse texture outside doesn't pull streaks into the area
  const rest = new Float32Array(ring.length * 3)
  ring.forEach((i, j) => {
    const X = (i % cw) + bx[0],
      Y = Math.floor(i / cw) + bx[1],
      x0 = Math.max(0, X - rad),
      x1 = Math.min(w - 1, X + rad),
      y0 = Math.max(0, Y - rad),
      y1 = Math.min(h - 1, Y + rad)
    let n = 0,
      r = 0,
      g = 0,
      b = 0
    for (let y = y0; y <= y1; y++)
      for (let x = x0, p = y * w + x0, q = p * 4; x <= x1; x++, p++, q += 4)
        if (!mask[p] && dst[q + 3] && src[q + 3]) {
          n++
          r += dst[q] - src[q]
          g += dst[q + 1] - src[q + 1]
          b += dst[q + 2] - src[q + 2]
        }
    const q = (Y * w + X) * 4,
      k = i * 3
    u[k] = r / n
    u[k + 1] = g / n
    u[k + 2] = b / n
    for (let s = 0; s < 3; s++) rest[j * 3 + s] = dst[q + s] - src[q + s] - u[k + s]
  })
  if (ring.length) membrane(u, kind, cw, c)
  if (o.reach) {
    const d = nearest(i => kind[i] === 1, cw, c, false).d2,
      k = -1 / (o.reach * o.reach)
    for (let i = 0; i < N; i++)
      if (!kind[i]) {
        const f = Math.exp(d[i] * k)
        u[i * 3] *= f
        u[i * 3 + 1] *= f
        u[i * 3 + 2] *= f
      }
  }
  // what the averaging left over fades out within a few pixels, so the border itself matches exactly
  const near = seam(ring, rest, kind, cw, c)
  for (let y = 0, i = 0; y < c; y++)
    for (let x = 0; x < cw; x++, i++) {
      if (kind[i]) continue
      const p = (y + bx[1]) * w + x + bx[0],
        q = p * 4,
        sa = src[q + 3],
        a = (mask[p] / 255) * (sa / 255)
      if (!a) continue
      const da = dst[q + 3] / 255,
        k = a / (a + da * (1 - a)),
        e = near[i]
      for (let s = 0; s < 3; s++) {
        const v = src[q + s] + u[i * 3 + s] + (e >= 0 ? NEAR[e * 3 + s] : 0)
        out[q + s] = dst[q + s] + (v - dst[q + s]) * k
      }
      out[q + 3] = (a + da * (1 - a)) * 255
    }
  return out
}
let NEAR = new Float32Array(0)
/** Spread the border leftovers over the first few pixels inside, fading fast. Gives a place in NEAR for each pixel, or -1. */
function seam(ring: number[], rest: Float32Array, kind: Uint8Array, w: number, h: number): Int32Array {
  const at = new Int32Array(w * h).fill(-1),
    list = [...ring],
    R = 5
  ring.forEach((i, j) => {
    at[i] = j
  })
  for (let r = 0, from = 0; r < R; r++) {
    const to = list.length
    for (let j = from; j < to; j++) {
      const i = list[j],
        x = i % w
      for (const n of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (n >= 0 && n < w * h && at[n] < 0 && !kind[n]) {
          at[n] = list.length
          list.push(n)
        }
    }
    from = to
  }
  NEAR = new Float32Array(list.length * 3)
  NEAR.set(rest)
  const k = 1 / 4.7
  for (let round = 0; round < 4; round++)
    for (let j = ring.length; j < list.length; j++) {
      const i = list[j],
        x = i % w,
        l = x ? at[i - 1] : -1,
        r = x < w - 1 ? at[i + 1] : -1,
        t = i >= w ? at[i - w] : -1,
        d = i + w < w * h ? at[i + w] : -1
      for (let s = 0; s < 3; s++)
        NEAR[j * 3 + s] =
          ((l < 0 ? 0 : NEAR[l * 3 + s]) + (r < 0 ? 0 : NEAR[r * 3 + s]) + (t < 0 ? 0 : NEAR[t * 3 + s]) + (d < 0 ? 0 : NEAR[d * 3 + s])) *
          k
    }
  return at
}
/** Heal with what lies `dx`, `dy` away in the same picture. Only the part around the mask is worked on. */
export function healFrom(
  px: Uint8ClampedArray,
  w: number,
  h: number,
  mask: Uint8Array,
  dx: number,
  dy: number,
  o?: HealOpts,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px),
    b = boxOf(mask, w, h)
  if (!b) return out
  const c = widen(b, 9, w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1]
  paste(out, w, c, heal(cut(px, w, c, 4), shifted(px, w, h, c, dx, dy), cut(mask, w, c, 1), cw, ch, o), 4)
  return out
}
/** What a box shows of the picture moved by dx, dy. Clear where that runs off the picture. */
export function shifted(px: Uint8ClampedArray, w: number, h: number, c: Box, dx: number, dy: number): Uint8ClampedArray {
  const cw = c[2] - c[0],
    out = new Uint8ClampedArray(cw * (c[3] - c[1]) * 4),
    x0 = Math.max(c[0], -dx),
    x1 = Math.min(c[2], w - dx)
  if (x1 <= x0) return out
  for (let y = Math.max(c[1], -dy); y < Math.min(c[3], h - dy); y++) {
    const s = ((y + dy) * w + x0 + dx) * 4
    out.set(px.subarray(s, s + (x1 - x0) * 4), ((y - c[1]) * cw + x0 - c[0]) * 4)
  }
  return out
}

/** Find a clean place nearby that a small spot can be healed from: dx, dy away. Looks for the same texture as right around the spot, without edges or other spots. */
export function spotSource(px: Bytes, w: number, h: number, mask: Bytes, seed = 1): [number, number] {
  const b = boxOf(mask, w, h, 8)
  if (!b) return [0, 0]
  const size = Math.max(b[2] - b[0], b[3] - b[1]),
    band = Math.max(3, Math.round(size * 0.4)),
    c = widen(b, band, w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1],
    d = nearest(i => mask[(Math.floor(i / cw) + c[1]) * w + (i % cw) + c[0]] >= 8, cw, ch, false).d2,
    R = rng(seed)
  const ring: number[] = [],
    inn: number[] = [],
    lim = band * band
  for (let y = 0, i = 0; y < ch; y++)
    for (let x = 0; x < cw; x++, i++) {
      if (!d[i]) inn.push(x + c[0], y + c[1])
      else if (d[i] > 2 && d[i] <= lim && px[((y + c[1]) * w + x + c[0]) * 4 + 3]) ring.push(x + c[0], y + c[1])
    }
  const pickSome = (a: number[], n: number) => {
    const m = a.length / 2
    if (m <= n) return a
    const o: number[] = []
    for (let i = 0; i < n; i++) {
      const j = Math.floor(((i + (R() % 1000) / 1000) * m) / n)
      o.push(a[j * 2], a[j * 2 + 1])
    }
    return o
  }
  const A = pickSome(ring, 180),
    B = pickSome(inn, 140),
    na = A.length / 2,
    nb = B.length / 2
  if (!na) return [size + 2, 0]
  const mean = [0, 0, 0]
  for (let j = 0; j < na; j++) {
    const p = (A[j * 2 + 1] * w + A[j * 2]) * 4
    for (let s = 0; s < 3; s++) mean[s] += px[p + s] / na
  }
  let vr = 0,
    fine = 0
  for (let j = 0; j < na; j++) {
    const x = A[j * 2],
      y = A[j * 2 + 1],
      p = (y * w + x) * 4,
      r = x + 1 < w ? p + 4 : p,
      t = y + 1 < h ? p + w * 4 : p
    for (let s = 0; s < 3; s++) {
      const e = px[p + s] - mean[s]
      vr += (e * e) / na
      if (!mask[r >> 2] && !mask[t >> 2]) fine += ((px[p + s] - px[r + s]) ** 2 + (px[p + s] - px[t + s]) ** 2) / na
    }
  }
  const cost = (dx: number, dy: number, stop: number) => {
    let r = 0,
      g = 0,
      bl = 0,
      r2 = 0,
      near = 0
    if (b[0] + dx < 0 || b[1] + dy < 0 || b[2] + dx > w || b[3] + dy > h) return Infinity
    for (let j = 0; j < nb; j++) {
      const q = (B[j * 2 + 1] + dy) * w + B[j * 2] + dx
      if (mask[q] >= 8 || !px[q * 4 + 3]) return Infinity
    }
    let n = 0
    for (let j = 0; j < na; j++) {
      const x = A[j * 2] + dx,
        y = A[j * 2 + 1] + dy
      if (x < 0 || y < 0 || x >= w || y >= h) continue
      const q = (y * w + x) * 4
      if (mask[q >> 2] >= 8) continue
      const p = (A[j * 2 + 1] * w + A[j * 2]) * 4,
        a = px[p] - px[q],
        e = px[p + 1] - px[q + 1],
        f = px[p + 2] - px[q + 2]
      r += a
      g += e
      bl += f
      r2 += a * a + e * e + f * f
      n++
    }
    if (n < na * 0.5) return Infinity
    r /= n
    g /= n
    bl /= n
    const off = r * r + g * g + bl * bl
    near = Math.max(0, r2 / n - off) + off * 0.12
    if (near > stop) return near
    // inside: as lively as the ring, and nothing that sticks out
    let f2 = 0,
      out = 0
    const mr = mean[0] - r,
      mg = mean[1] - g,
      mb = mean[2] - bl
    for (let j = 0; j < nb; j++) {
      const x = B[j * 2] + dx,
        y = B[j * 2 + 1] + dy,
        q = (y * w + x) * 4,
        rt = x + 1 < w ? q + 4 : q,
        t = y + 1 < h ? q + w * 4 : q,
        e = (px[q] - mr) ** 2 + (px[q + 1] - mg) ** 2 + (px[q + 2] - mb) ** 2
      out += e / nb
      for (let s = 0; s < 3; s++) f2 += ((px[q + s] - px[rt + s]) ** 2 + (px[q + s] - px[t + s]) ** 2) / nb
    }
    const lively = Math.sqrt(f2) - Math.sqrt(fine)
    return near + lively * lively * 1.5 + Math.max(0, out - vr * 1.3) * 1.2 + (Math.hypot(dx, dy) / size) * (2 + vr * 0.02)
  }
  const top: [number, number, number][] = [],
    add = (dx: number, dy: number) => {
      const e = cost(dx, dy, top.length < 8 ? Infinity : top[top.length - 1][0])
      if (e === Infinity || top.some(t => t[1] === dx && t[2] === dy)) return
      top.push([e, dx, dy])
      top.sort((p, q) => p[0] - q[0])
      if (top.length > 8) top.pop()
    }
  const r0 = Math.max(6, size * 1.08),
    r1 = Math.max(24, size * 5)
  for (let k = 0; k < 11; k++) {
    const r = r0 * (r1 / r0) ** (k / 10),
      n = 24
    for (let a = 0; a < n; a++) {
      const t = ((a + (k & 1) / 2) / n) * Math.PI * 2
      add(Math.round(Math.cos(t) * r), Math.round(Math.sin(t) * r))
    }
  }
  for (let k = 0; k < 120; k++) {
    const r = r0 + ((r1 - r0) * (R() % 997)) / 997,
      t = (R() % 6283) / 1000
    add(Math.round(Math.cos(t) * r), Math.round(Math.sin(t) * r))
  }
  if (!top.length) for (let k = 0; k < 400; k++) add((R() % w) - b[0], (R() % h) - b[1])
  for (let s = Math.max(1, Math.round(size / 10)); s >= 1; s = s === 1 ? 0 : s >> 1)
    for (const [, x, y] of top.slice(0, 5)) for (let v = -s; v <= s; v += s) for (let u = -s; u <= s; u += s) if (u || v) add(x + u, y + v)
  return top.length ? [top[0][1], top[0][2]] : [Math.round(size * 1.2) * (b[2] + size * 1.2 < w ? 1 : -1), 0]
}
/** The one-click spot repair: finds a source and heals with it. */
export function healSpot(px: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, seed = 1, o?: HealOpts): Uint8ClampedArray {
  const [dx, dy] = spotSource(px, w, h, mask, seed)
  return healFrom(px, w, h, mask, dx, dy, o)
}

/** Take the red out of a pupil near a click. The dark gets neutral, the catch light stays. `size` goes from 0 to 2 (1 is normal), `darken` from 0 to 1. */
export function redEye(
  px: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  radius?: number,
  o: { size?: number; darken?: number } = {},
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(px),
    R = Math.round(radius ?? Math.max(12, Math.min(w, h) * 0.06)),
    size = clamp(o.size ?? 1, 0, 2),
    dark = o.darken ?? 0.5,
    c: Box = widen([Math.floor(x), Math.floor(y), Math.floor(x) + 1, Math.floor(y) + 1], R * 2, w, h),
    cw = c[2] - c[0],
    ch = c[3] - c[1]
  if (cw < 1 || ch < 1) return out
  const red = new Float32Array(cw * ch)
  for (let v = 0, i = 0; v < ch; v++)
    for (let u = 0; u < cw; u++, i++) {
      const p = ((v + c[1]) * w + u + c[0]) * 4,
        r = px[p],
        m = Math.max(px[p + 1], px[p + 2]),
        l = Math.min(px[p + 1], px[p + 2])
      red[i] = r < 40 ? 0 : (Math.max(0, r - m) / r) * Math.min(1, (r - l) / 60)
    }
  // start at the reddest spot close to the click
  let best = -1,
    at = -1
  const cx = x - c[0],
    cy = y - c[1]
  for (let v = 1; v < ch - 1; v++)
    for (let u = 1; u < cw - 1; u++) {
      const i = v * cw + u,
        d = Math.hypot(u + 0.5 - cx, v + 0.5 - cy)
      if (d > R) continue
      const s = ((red[i] + red[i - 1] + red[i + 1] + red[i - cw] + red[i + cw]) / 5) * (1 - (0.5 * d) / R)
      if (s > best) {
        best = s
        at = i
      }
    }
  if (at < 0 || best < 0.18) return out
  // skin around the eye is a little red too: the cut lies between it and the pupil
  const top = red[at],
    skin: number[] = []
  for (let i = 0; i < red.length; i += 3) {
    const d = Math.hypot((i % cw) - (at % cw), Math.floor(i / cw) - Math.floor(at / cw))
    if (d > R * 0.8) skin.push(red[i])
  }
  skin.sort((a, b) => a - b)
  const base = Math.min(top * 0.7, skin.length ? skin[Math.floor(skin.length * 0.6)] : 0),
    lim = base + (top - base) * (0.62 - size * 0.25)
  const m = new Float32Array(cw * ch),
    stack = [at]
  m[at] = 1
  let n = 0,
    sx = 0,
    sy = 0
  while (stack.length) {
    const i = stack.pop()!,
      u = i % cw,
      v = (i - u) / cw
    n++
    sx += u
    sy += v
    if (Math.hypot(u - (at % cw), v - Math.floor(at / cw)) > R * 1.4) continue
    if (u && !m[i - 1] && red[i - 1] >= lim) {
      m[i - 1] = 1
      stack.push(i - 1)
    }
    if (u < cw - 1 && !m[i + 1] && red[i + 1] >= lim) {
      m[i + 1] = 1
      stack.push(i + 1)
    }
    if (v && !m[i - cw] && red[i - cw] >= lim) {
      m[i - cw] = 1
      stack.push(i - cw)
    }
    if (v < ch - 1 && !m[i + cw] && red[i + cw] >= lim) {
      m[i + cw] = 1
      stack.push(i + cw)
    }
  }
  if (n < 3) return out
  // a pupil is round: anything that runs far out from its middle is skin or lid. Holes inside belong to it.
  sx /= n
  sy /= n
  const rr = Math.sqrt(n / Math.PI) * 1.35 + 1
  for (let v = 0, i = 0; v < ch; v++)
    for (let u = 0; u < cw; u++, i++) {
      const d = Math.hypot(u - sx, v - sy)
      if (d > rr) m[i] = 0
      else if (d < rr * 0.6) m[i] = 1
    }
  const f = new Float32Array(m)
  for (let v = 1; v < ch - 1; v++)
    for (let u = 1; u < cw - 1; u++) {
      const i = v * cw + u
      let s = 0,
        k = 0
      for (let q = -1; q <= 1; q++)
        for (let t = -1; t <= 1; t++) {
          const g = (2 - Math.abs(q)) * (2 - Math.abs(t))
          s += m[i + q * cw + t] * g
          k += g
        }
      f[i] = Math.max(m[i], (s / k) * (red[i] > lim * 0.5 ? 1.4 : 0.8))
    }
  for (let v = 0, i = 0; v < ch; v++)
    for (let u = 0; u < cw; u++, i++) {
      const a = Math.min(1, f[i])
      if (!a) continue
      const p = ((v + c[1]) * w + u + c[0]) * 4,
        g = px[p + 1],
        b = px[p + 2],
        l = (g + b) / 2,
        glint = clamp((Math.min(g, b) - 110) / 90) * clamp(1.6 - red[i] * 3),
        k = 1 - (0.25 + dark * 0.6) * (1 - glint),
        t = Math.min(l, 255) * k
      for (let s = 0; s < 3; s++) {
        const was = px[p + s],
          n = t + (s ? (was - l) * 0.15 * k : 0)
        out[p + s] = was + (n - was) * (1 - glint) * a
      }
    }
  return out
}
