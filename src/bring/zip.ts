/** Small ZIP reader and writer: enough for project packages, with nothing extra to download. Files over 4 GB aren't supported. */
export interface Entry {
  name: string
  size: number
  blob(): Promise<Blob>
}

const TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()
function crc32(b: Uint8Array, c = 0) {
  c = ~c
  for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8)
  return ~c >>> 0
}

/** What's inside a ZIP. Nothing is unpacked until it's asked for. */
export async function unzip(z: Blob): Promise<Entry[]> {
  const bad = () => new Error('That package is damaged and can’t be opened.')
  const tail = new DataView(await z.slice(Math.max(0, z.size - 66000)).arrayBuffer())
  let e = tail.byteLength - 22
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--
  if (e < 0) throw bad()
  const n = tail.getUint16(e + 10, true),
    len = tail.getUint32(e + 12, true),
    at = tail.getUint32(e + 16, true)
  if (at + len > z.size || n > 20000) throw bad()
  const d = new DataView(await z.slice(at, at + len).arrayBuffer()),
    out: Entry[] = []
  for (let i = 0, p = 0; i < n; i++) {
    if (p + 46 > d.byteLength || d.getUint32(p, true) !== 0x02014b50) throw bad()
    const flags = d.getUint16(p + 8, true),
      how = d.getUint16(p + 10, true),
      packed = d.getUint32(p + 20, true),
      size = d.getUint32(p + 24, true),
      nl = d.getUint16(p + 28, true),
      xl = d.getUint16(p + 30, true),
      cl = d.getUint16(p + 32, true),
      off = d.getUint32(p + 42, true)
    const name = new TextDecoder().decode(new Uint8Array(d.buffer, p + 46, nl)).replace(/\\/g, '/')
    p += 46 + nl + xl + cl
    if (name.endsWith('/')) continue
    out.push({
      name,
      size,
      blob: async () => {
        if (flags & 1) throw new Error('That package is locked with a password.')
        if (how !== 0 && how !== 8) throw new Error('That package was made in a way EditApp can’t read.')
        const h = new DataView(await z.slice(off, off + 30).arrayBuffer())
        if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw bad()
        const from = off + 30 + h.getUint16(26, true) + h.getUint16(28, true),
          raw = z.slice(from, from + packed)
        if (!how) return raw
        // stop when more comes out than was promised, so a trick file can't fill the memory
        let seen = 0
        const guard = new TransformStream<Uint8Array, Uint8Array>({
          transform(c, k) {
            seen += c.length
            if (seen > size + 1024) k.error(bad())
            else k.enqueue(c)
          },
        })
        return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(guard)).blob()
      },
    })
  }
  return out
}

/** Something to pack that isn't in memory, like a file on the computer. */
export interface Far {
  size: number
  read(from: number, to: number): Promise<Uint8Array>
}
/** Writes a ZIP piece by piece. Files go in as they are: pictures and videos don't get smaller by packing them again. */
export class Zip {
  private at = 0
  private list: { name: Uint8Array<ArrayBuffer>; crc: number; size: number; at: number }[] = []
  constructor(private put: (b: Uint8Array<ArrayBuffer>) => Promise<unknown> | unknown) {}
  private async w(b: Uint8Array<ArrayBuffer>) {
    await this.put(b)
    this.at += b.length
  }
  private head(sig: number, f: { name: Uint8Array; crc: number; size: number; at: number }, dir: boolean) {
    const b = new Uint8Array((dir ? 46 : 30) + f.name.length),
      d = new DataView(b.buffer)
    d.setUint32(0, sig, true)
    let p = 4
    if (dir) {
      d.setUint16(p, 20, true)
      p += 2
    }
    d.setUint16(p, 20, true)
    d.setUint16(p + 2, 0x800, true)
    d.setUint16(p + 6, 0, true)
    d.setUint16(p + 8, 0x5b21, true)
    d.setUint32(p + 10, f.crc, true)
    d.setUint32(p + 14, f.size, true)
    d.setUint32(p + 18, f.size, true)
    d.setUint16(p + 22, f.name.length, true)
    if (dir) d.setUint32(42, f.at, true)
    b.set(f.name, dir ? 46 : 30)
    return b
  }
  async add(name: string, data: Blob | Uint8Array<ArrayBuffer> | Far, on?: (bytes: number) => void) {
    const S = 4 << 20,
      size = data instanceof Uint8Array ? data.length : data.size,
      part = async (i: number) =>
        'read' in data
          ? data.read(i, Math.min(size, i + S))
          : data instanceof Blob
            ? new Uint8Array(await data.slice(i, i + S).arrayBuffer())
            : data.subarray(i, i + S)
    if (this.at + size > 0xfff00000) throw new Error('That’s over 4 GB, which is too big for one package.')
    let crc = 0
    for (let i = 0; i < size; i += S) crc = crc32(await part(i), crc)
    const f = { name: new TextEncoder().encode(name), crc, size, at: this.at }
    await this.w(this.head(0x04034b50, f, false))
    for (let i = 0; i < size; i += S) {
      const b = await part(i)
      await this.w(b as Uint8Array<ArrayBuffer>)
      on?.(b.length)
    }
    this.list.push(f)
  }
  async end() {
    const at = this.at
    for (const f of this.list) await this.w(this.head(0x02014b50, f, true))
    const b = new Uint8Array(22),
      d = new DataView(b.buffer)
    d.setUint32(0, 0x06054b50, true)
    d.setUint16(8, this.list.length, true)
    d.setUint16(10, this.list.length, true)
    d.setUint32(12, this.at - at, true)
    d.setUint32(16, at, true)
    await this.w(b)
  }
}
