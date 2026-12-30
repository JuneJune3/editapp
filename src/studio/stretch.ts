/**
 * Makes sound longer or shorter without changing its pitch.
 * The sound is cut into overlapping pieces and each piece is laid down further apart (or closer) than it was picked up. Every tone's
 * wave is turned so it carries on smoothly from the piece before; tones around a peak turn together, which keeps the sound solid.
 * Left and right turn by the same amount, so nothing wanders between the ears, and sharp hits start fresh so drums stay sharp.
 */
const N = 4096,
  H = N / 4,
  LOG = 12
const cos = new Float32Array(N / 2),
  sin = new Float32Array(N / 2),
  rev = new Uint16Array(N),
  win = new Float32Array(N)
for (let i = 0; i < N / 2; i++) {
  cos[i] = Math.cos((2 * Math.PI * i) / N)
  sin[i] = Math.sin((2 * Math.PI * i) / N)
}
for (let i = 0; i < N; i++) {
  let r = 0
  for (let b = 0; b < LOG; b++) r |= ((i >> b) & 1) << (LOG - 1 - b)
  rev[i] = r
  win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)
}
function fft(re: Float32Array, im: Float32Array) {
  for (let i = 0; i < N; i++) {
    const j = rev[i]
    if (j > i) {
      let t = re[i]
      re[i] = re[j]
      re[j] = t
      t = im[i]
      im[i] = im[j]
      im[j] = t
    }
  }
  for (let s = 2; s <= N; s <<= 1) {
    const h = s >> 1,
      q = N / s
    for (let i = 0; i < N; i += s)
      for (let k = 0, w = 0; k < h; k++, w += q) {
        const a = i + k,
          b = a + h,
          c = cos[w],
          d = sin[w],
          x = re[b] * c + im[b] * d,
          y = im[b] * c - re[b] * d
        re[b] = re[a] - x
        im[b] = im[a] - y
        re[a] += x
        im[a] += y
      }
  }
}
/** `k` is how many times longer it gets. */
export function stretch(
  L: Float32Array,
  R: Float32Array,
  k: number,
  tell?: (at: number) => void,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const len = L.length,
    out = Math.max(1, Math.round(len * k)),
    oL = new Float32Array(out + N * 2),
    oR = new Float32Array(out + N * 2),
    B = N / 2 + 1
  const re = new Float32Array(N),
    im = new Float32Array(N),
    bre = new Float32Array(N),
    bim = new Float32Array(N),
    mr = new Float32Array(B),
    mi = new Float32Array(B),
    br = new Float32Array(B),
    bi = new Float32Array(B),
    yr = new Float32Array(B),
    yi = new Float32Array(B),
    mag = new Float32Array(B),
    old = new Float32Array(B),
    cr = new Float32Array(B),
    ci = new Float32Array(B),
    peaks = new Int32Array(B)
  const take = (at: number, a: Float32Array, b: Float32Array) => {
    for (let i = 0; i < N; i++) {
      const j = at + i,
        w = win[i]
      if (j < 0 || j >= len) {
        a[i] = 0
        b[i] = 0
      } else {
        a[i] = L[j] * w
        b[i] = R[j] * w
      }
    }
    fft(a, b)
  }
  /** Left and right share one transform; their sum is what the turning is measured on. */
  const middle = (a: Float32Array, b: Float32Array, x: Float32Array, y: Float32Array) => {
    for (let f = 0; f < B; f++) {
      const g = (N - f) & (N - 1),
        lr = (a[f] + a[g]) / 2,
        li = (b[f] - b[g]) / 2,
        rr = (b[f] + b[g]) / 2,
        ri = (a[g] - a[f]) / 2
      x[f] = lr + rr
      y[f] = li + ri
      if (Math.abs(x[f]) + Math.abs(y[f]) < 0.02 * (Math.abs(lr) + Math.abs(li))) {
        x[f] = lr
        y[f] = li
      }
    }
  }
  const frames = Math.ceil((out + N) / H)
  let flux = 0,
    since = 9
  for (let m = 0; m < frames; m++) {
    const src = Math.round((m * H) / k) - N / 2
    take(src, re, im)
    middle(re, im, mr, mi)
    let up = 0,
      sum = 1e-9
    for (let f = 0; f < B; f++) {
      mag[f] = Math.hypot(mr[f], mi[f])
      if (f > 20) {
        const d = mag[f] - old[f]
        if (d > 0) up += d
        sum += mag[f]
      }
      old[f] = mag[f]
    }
    const jump = up / sum,
      hit = m === 0 || (since > 3 && jump > 0.42 && jump > flux * 1.7 && sum > 4)
    flux += (jump - flux) * 0.2
    since = hit ? 0 : since + 1
    if (hit) {
      cr.fill(1)
      ci.fill(0)
    } else {
      take(src - H, bre, bim)
      middle(bre, bim, br, bi)
      let n = 0
      for (let f = 2; f < B - 2; f++)
        if (mag[f] > mag[f - 1] && mag[f] >= mag[f + 1] && mag[f] > mag[f - 2] && mag[f] >= mag[f + 2]) peaks[n++] = f
      if (!n) {
        cr.fill(1)
        ci.fill(0)
      } else
        for (let p = 0, lo = 0; p < n; p++) {
          const f = peaks[p],
            hi =
              p === n - 1
                ? B
                : (() => {
                    let v = Infinity,
                      w = f
                    for (let g = f; g <= peaks[p + 1]; g++)
                      if (mag[g] < v) {
                        v = mag[g]
                        w = g
                      }
                    return w + 1
                  })()
          let x = yr[f] * br[f] + yi[f] * bi[f],
            y = yi[f] * br[f] - yr[f] * bi[f]
          const q = Math.hypot(x, y)
          if (q < 1e-12) {
            x = 1
            y = 0
          } else {
            x /= q
            y /= q
          }
          for (let g = lo; g < hi; g++) {
            cr[g] = x
            ci[g] = y
          }
          lo = hi
        }
    }
    for (let f = 0; f < B; f++) {
      const x = cr[f],
        y = ci[f]
      yr[f] = mr[f] * x - mi[f] * y
      yi[f] = mr[f] * y + mi[f] * x
    }
    // turn both channels: bin f by c, bin -f by its mirror image
    for (let f = 0; f < B; f++) {
      const g = (N - f) & (N - 1),
        x = cr[f],
        y = f === 0 || f === N / 2 ? 0 : ci[f],
        a = re[f],
        b = im[f]
      if (g === f) {
        re[f] = a * x
        im[f] = b * x
      } else {
        const c = re[g],
          d = im[g]
        re[f] = a * x - b * y
        im[f] = a * y + b * x
        re[g] = c * x + d * y
        im[g] = d * x - c * y
      }
    }
    // back to sound: the same transform with the two halves swapped
    fft(im, re)
    const o = m * H - N / 2
    for (let i = 0; i < N; i++) {
      const j = o + i
      if (j >= 0 && j < out) {
        const w = (win[i] * (2 / 3)) / N
        oL[j] += re[i] * w
        oR[j] += im[i] * w
      }
    }
    if (tell && m % 400 === 399) tell(m / frames)
  }
  return [oL.slice(0, out), oR.slice(0, out)]
}
