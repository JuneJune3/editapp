import { call } from './api'
/** The background side: takes a name and arguments, sends back the result. Big arrays are handed over instead of copied. */
const me = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(m: any, t?: Transferable[]): void }
const buffers = (v: any, out: Set<ArrayBuffer> = new Set(), deep = 0) => {
  if (ArrayBuffer.isView(v)) {
    if (v.buffer instanceof ArrayBuffer) out.add(v.buffer)
  } else if (v && typeof v === 'object' && deep < 3) {
    if (Array.isArray(v) && (v.length > 200 || typeof v[0] === 'number')) return out
    for (const x of Object.values(v)) buffers(x, out, deep + 1)
  }
  return out
}
me.onmessage = async e => {
  const { id, name, args } = e.data
  try {
    const out = await call(name, args)
    me.postMessage({ id, out }, [...buffers(out)])
  } catch (x) {
    const err = x instanceof Error ? x : new Error(String(x))
    me.postMessage({ id, err: err.message, stack: err.stack })
  }
}
me.postMessage({ up: true })
