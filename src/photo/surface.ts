/**
 * Pixels in tiles that never change once made. Painting makes new tiles for the parts it touched and shares the rest,
 * so every step in the history is a whole picture that costs only what changed.
 * Colors aren't multiplied by alpha. A tile that isn't there is empty: clear for pictures, `def` for masks.
 */
export const T = 256
export const key = (x: number, y: number) => x + ',' + y
export class Surface {
  /** ch: 4 for red, green, blue, alpha; 1 for masks */
  constructor(
    readonly ch: 1 | 4,
    readonly tiles: ReadonlyMap<string, Uint8Array> = new Map(),
    readonly def = 0,
  ) {}
  private box_?: [number, number, number, number] | null
  /** Tiles that exist: x0, y0, x1, y1 in tile steps, or null when there are none. */
  get span() {
    let r: [number, number, number, number] | null = null
    for (const k of this.tiles.keys()) {
      const i = k.indexOf(','),
        x = +k.slice(0, i),
        y = +k.slice(i + 1)
      if (!r) r = [x, y, x + 1, y + 1]
      else {
        if (x < r[0]) r[0] = x
        if (y < r[1]) r[1] = y
        if (x >= r[2]) r[2] = x + 1
        if (y >= r[3]) r[3] = y + 1
      }
    }
    return r
  }
  /** The smallest box around everything that shows (x0, y0, x1, y1 in the layer's own pixels), or null when it's empty. */
  get box(): [number, number, number, number] | null {
    if (this.box_ !== undefined) return this.box_
    let X0 = 1e9,
      Y0 = 1e9,
      X1 = -1e9,
      Y1 = -1e9
    const c = this.ch,
      o = c - 1
    for (const [k, d] of this.tiles) {
      const i = k.indexOf(','),
        tx = +k.slice(0, i) * T,
        ty = +k.slice(i + 1) * T
      if (tx >= X0 && ty >= Y0 && tx + T <= X1 && ty + T <= Y1) continue
      for (let y = 0; y < T; y++) {
        let a = -1,
          b = -1
        for (let x = 0, p = y * T * c + o; x < T; x++, p += c)
          if (d[p] !== (c === 1 ? this.def : 0)) {
            if (a < 0) a = x
            b = x
          }
        if (a >= 0) {
          if (tx + a < X0) X0 = tx + a
          if (tx + b + 1 > X1) X1 = tx + b + 1
          if (ty + y < Y0) Y0 = ty + y
          if (ty + y + 1 > Y1) Y1 = ty + y + 1
        }
      }
    }
    return (this.box_ = X1 > X0 ? [X0, Y0, X1, Y1] : null)
  }
  /** Copy out a rectangle. */
  read(x0: number, y0: number, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
    const c = this.ch,
      out = new Uint8ClampedArray(w * h * c)
    if (this.def) out.fill(this.def)
    for (let ty = Math.floor(y0 / T); ty * T < y0 + h; ty++)
      for (let tx = Math.floor(x0 / T); tx * T < x0 + w; tx++) {
        const d = this.tiles.get(key(tx, ty))
        if (!d) continue
        const ax = Math.max(x0, tx * T),
          bx = Math.min(x0 + w, tx * T + T),
          ay = Math.max(y0, ty * T),
          by = Math.min(y0 + h, ty * T + T)
        for (let y = ay; y < by; y++) {
          const s = ((y - ty * T) * T + ax - tx * T) * c
          out.set(d.subarray(s, s + (bx - ax) * c), ((y - y0) * w + ax - x0) * c)
        }
      }
    return out
  }
  /** A new surface with a rectangle written over this one. Tiles that end up empty are dropped. */
  write(x0: number, y0: number, w: number, h: number, px: Uint8Array | Uint8ClampedArray): Surface {
    const c = this.ch,
      m = new Map(this.tiles)
    for (let ty = Math.floor(y0 / T); ty * T < y0 + h; ty++)
      for (let tx = Math.floor(x0 / T); tx * T < x0 + w; tx++) {
        const k = key(tx, ty),
          old = m.get(k),
          d = old ? old.slice() : new Uint8Array(T * T * c)
        if (!old && this.def) d.fill(this.def)
        const ax = Math.max(x0, tx * T),
          bx = Math.min(x0 + w, tx * T + T),
          ay = Math.max(y0, ty * T),
          by = Math.min(y0 + h, ty * T + T)
        for (let y = ay; y < by; y++) {
          const s = ((y - y0) * w + ax - x0) * c
          d.set(px.subarray(s, s + (bx - ax) * c), ((y - ty * T) * T + ax - tx * T) * c)
        }
        if (blank(d, c, this.def)) m.delete(k)
        else m.set(k, d)
      }
    return new Surface(c, m, this.def)
  }
  get bytes() {
    let n = 0
    for (const t of this.tiles.values()) n += t.length
    return n
  }
  static from(px: Uint8Array | Uint8ClampedArray, w: number, h: number, ch: 1 | 4 = 4, x = 0, y = 0, def = 0) {
    return new Surface(ch, new Map(), def).write(x, y, w, h, px)
  }
}
function blank(d: Uint8Array, c: number, def: number) {
  if (c === 1) {
    for (let i = 0; i < d.length; i++) if (d[i] !== def) return false
    return true
  }
  for (let i = 3; i < d.length; i += 4) if (d[i]) return false
  return true
}
