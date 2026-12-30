import { stretch } from './stretch'

/** Heavy sound work, away from the page: opening files and changing their length. */
type Mod = {
  _as_open(n: number): number
  _as_name(i: number): number
  _as_length(): number
  _as_pick(i: number): number
  _as_next(): number
  _as_left(): number
  _as_right(): number
  UTF8ToString(p: number): string
  HEAPF32: Float32Array
  HEAPU8: Uint8Array
  readAt?: unknown
}
declare class FileReaderSync {
  readAsArrayBuffer(b: Blob): ArrayBuffer
}
const send = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t)

async function open(id: number, b: Blob, url: string, track: number) {
  const rd = new FileReaderSync(),
    W = 1 << 20
  let from = -1,
    have = new Uint8Array(0)
  const load = (await import(/* @vite-ignore */ url)).default as (o: object) => Promise<Mod>
  const M: Mod = await load({
    locateFile: (f: string) => new URL(f, url).href,
    print() {},
    printErr() {},
    readAt(to: number, at: number, n: number) {
      if (from < 0 || at < from || at + n > from + have.length) {
        from = at
        have = new Uint8Array(rd.readAsArrayBuffer(b.slice(at, at + Math.max(n, W))))
      }
      const s = have.subarray(at - from, at - from + n)
      M.HEAPU8.set(s, to)
      return s.length
    },
  } as object)
  const n = M._as_open(b.size)
  if (n < 0) throw new Error('unreadable')
  if (!n) throw new Error('silent')
  const names = Array.from({ length: n }, (_, i) => M.UTF8ToString(M._as_name(i))),
    len = M._as_length()
  if (M._as_pick(Math.min(track, n - 1)) < 0) throw new Error('codec')
  const parts: [Float32Array, Float32Array][] = []
  let total = 0,
    told = 0
  for (;;) {
    const k = M._as_next()
    if (k <= 0) break
    const l = M._as_left() >> 2,
      r = M._as_right() >> 2
    parts.push([M.HEAPF32.slice(l, l + k), M.HEAPF32.slice(r, r + k)])
    total += k
    if (total > 48000 * 60 * 90) throw new Error('long')
    if (len && total - told > 48000 * 20) {
      told = total
      send({ id, at: Math.min(1, total / 48000 / len) })
    }
  }
  if (!total) throw new Error('silent')
  const L = new Float32Array(total),
    R = new Float32Array(total)
  let o = 0
  for (const [l, r] of parts) {
    L.set(l, o)
    R.set(r, o)
    o += l.length
  }
  send({ id, ok: { L, R, names } }, [L.buffer, R.buffer])
}
self.onmessage = (e: MessageEvent) => {
  const { id, job } = e.data
  void (async () => {
    try {
      if (job === 'open') await open(id, e.data.blob, e.data.url, e.data.track)
      else {
        const [L, R] = stretch(e.data.L, e.data.R, e.data.k, at => send({ id, at }))
        send({ id, ok: { L, R } }, [L.buffer, R.buffer])
      }
    } catch (x) {
      send({ id, err: (x as Error).message || 'failed' })
    }
  })()
}
