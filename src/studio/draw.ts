import { HUES, songLen, type Clip, type Pat, type Song } from './song'
import { turn } from './slow'

/** Drawings shared by the timeline, the phone and the picture on the home screen. */
export function wave(x: CanvasRenderingContext2D, s: Song, c: Clip, w: number, h: number, color: string, from = 0, to = w) {
  const q = s.sounds[c.ref]
  if (!q?.peaks) return
  const p = q.peaks,
    n = p.length / 2,
    spb = 60 / s.bpm,
    pps = w / (c.len * spb),
    g = 10 ** (c.gain / 20),
    mid = h / 2
  x.fillStyle = color
  x.beginPath()
  const at = (px: number) => {
    const t = c.off + px / pps,
      src = c.rev ? c.out - t * c.speed : c.in + t * c.speed
    return src * 60
  }
  for (let i = Math.floor(from); i < to; i += 1) {
    let a = at(i),
      b = at(i + 1)
    if (a > b) [a, b] = [b, a]
    let lo = 0,
      hi = 0
    const e = Math.max(Math.floor(a) + 1, Math.ceil(b))
    for (let j = Math.max(0, Math.floor(a)); j < e && j < n; j++) {
      if (p[j * 2] < lo) lo = p[j * 2]
      if (p[j * 2 + 1] > hi) hi = p[j * 2 + 1]
    }
    const u = i / pps,
      f = Math.min(1, c.fadeIn ? u / c.fadeIn : 1, c.fadeOut ? Math.max(0, (c.len * spb - u) / c.fadeOut) : 1) * g,
      y0 = mid - Math.min(1, (hi / 127) * f) * (mid - 1),
      y1 = mid - Math.max(-1, (lo / 127) * f) * (mid - 1)
    x.rect(i, y0, 1, Math.max(1, y1 - y0))
  }
  x.fill()
}
/** Notes and hits of a pattern, squeezed into a box. */
export function dots(x: CanvasRenderingContext2D, s: Song, p: Pat, w: number, h: number, color: string, len = p.len / 4, off = 0) {
  const L = p.len / 4,
    px = w / len,
    rows = s.chans.filter(c => p.steps[c.id]?.some(Boolean)),
    ns = s.chans.flatMap(c => p.notes[c.id] ?? []),
    lo = Math.min(...ns.map(n => n.k)) - 1,
    hi = Math.max(...ns.map(n => n.k)) + 1,
    split = ns.length && rows.length ? h * 0.5 : 0
  x.fillStyle = color
  for (let z = -(off % L); z < len; z += L) {
    rows.forEach((c, i) => {
      const rh = (h - split) / rows.length
      p.steps[c.id].slice(0, p.len).forEach((v, k) => {
        if (v) {
          const X = (z + k / 4) * px
          if (X >= -1 && X < w) {
            x.globalAlpha = 0.45 + v * 0.55
            x.fillRect(X, split + i * rh + rh * 0.15, Math.max(1.5, px / 4 - 1.5), Math.max(1.5, rh * 0.7))
          }
        }
      })
    })
    x.globalAlpha = 1
    for (const n of ns)
      if (n.t < p.len) {
        const X = (z + n.t / 4) * px,
          H = split || h,
          rh = H / (hi - lo)
        if (X < w && X + (n.d / 4) * px > 0)
          x.fillRect(Math.max(0, X), (hi - n.k - 0.5) * rh, Math.max(1.5, Math.min(w - X, (n.d / 4) * px) - 1), Math.max(1.5, rh * 0.9))
      }
    if (z > 1e-6) {
      x.globalAlpha = 0.35
      x.fillRect(z * px - 0.5, 0, 1, h)
      x.globalAlpha = 1
    }
  }
}
/** The song as a small picture. */
export function cover(s: Song): string | undefined {
  const c = document.createElement('canvas')
  c.width = c.height = 240
  const x = c.getContext('2d')!,
    len = Math.max(4, songLen(s))
  x.fillStyle = '#17181c'
  x.fillRect(0, 0, 240, 240)
  if (s.clips.length) {
    const used = s.tracks.filter(t => s.clips.some(k => k.track === t.id)),
      H = Math.min(64, 200 / used.length)
    used.forEach((t, i) => {
      for (const k of s.clips)
        if (k.track === t.id) {
          const X = 20 + (k.at / len) * 200,
            w = Math.max(2, (k.len / len) * 200),
            hue = HUES[k.kind === 'pat' ? (s.pats.find(p => p.id === k.ref)?.c ?? 0) : i % HUES.length],
            y = 120 - (used.length * H) / 2 + i * H
          x.save()
          x.beginPath()
          x.roundRect(X, y + 2, w - 1, H - 4, 5)
          x.clip()
          x.fillStyle = hue + '40'
          x.fillRect(X, y, w, H)
          x.translate(X, y + 5)
          if (k.kind === 'sound') wave(x, s, k, w, H - 10, hue)
          else {
            const p = s.pats.find(p => p.id === k.ref)
            if (p) dots(x, s, p, w, H - 10, hue, k.len, k.off)
          }
          x.restore()
        }
    })
  } else {
    const p = s.pats[0]
    if (!p) return
    const rows = s.chans.slice(0, 7),
      H = 200 / Math.max(5, rows.length)
    rows.forEach((ch, i) => {
      for (let k = 0; k < 16; k++) {
        const v = p.steps[ch.id]?.[k] ?? 0
        x.fillStyle = v ? HUES[ch.c] : '#2b2f36'
        x.globalAlpha = v ? 0.4 + v * 0.6 : 0.8
        x.beginPath()
        x.roundRect(20 + k * 12.5, 20 + i * H, 10, H - 6, 2.5)
        x.fill()
      }
    })
  }
  return c.toDataURL('image/jpeg', 0.8)
}
/** What a speed means in words. */
export const speedNote = (speed: number, tone: Clip['tone'], semi: number) => {
  const t = turn(speed, tone, semi),
    s = Math.round(t.semis * 10) / 10
  return Math.abs(speed - 1) < 0.005 && !semi
    ? 'As recorded'
    : `${speed < 1 ? `${Math.round((1 - speed) * 100)}% slower` : speed > 1 ? `${Math.round((speed - 1) * 100)}% faster` : 'Same speed'}, ${Math.abs(s) < 0.1 ? 'same pitch' : `${Math.abs(s)} semitones ${s < 0 ? 'lower' : 'higher'}`}`
}
