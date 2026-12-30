/** Runs the picture tools in the background, so the app never stands still. If the browser can't do that, they run on the page. */
interface Job {
  name: string
  args: any[]
  ok: (v: any) => void
  no: (e: Error) => void
}
const jobs = new Map<number, Job>()
let worker: Worker | null = null,
  alive = false,
  off = typeof Worker === 'undefined',
  count = 0
const here = async (j: Job) => {
  try {
    const { call } = await import('./api')
    j.ok(await call(j.name, j.args))
  } catch (e) {
    j.no(e instanceof Error ? e : new Error(String(e)))
  }
}

function start(): Worker | null {
  if (worker || off) return worker
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  } catch {
    off = true
    return null
  }
  worker.onmessage = e => {
    const d = e.data
    alive = true
    if (d.up) return
    const j = jobs.get(d.id)
    if (!j) return
    jobs.delete(d.id)
    if (d.err !== undefined) {
      const x = new Error(d.err)
      if (d.stack) x.stack = d.stack
      j.no(x)
    } else j.ok(d.out)
  }
  worker.onerror = e => {
    e.preventDefault?.()
    const left = [...jobs.values()]
    jobs.clear()
    worker?.terminate()
    worker = null
    // it never came up: do everything on the page from now on. It broke later: only what was running is lost, and the next call starts a new one.
    if (!alive) {
      off = true
      left.forEach(j => void here(j))
    } else {
      alive = false
      left.forEach(j => j.no(new Error(e.message || 'The picture tools stopped. Please try again.')))
    }
  }
  return worker
}
/** A view into a bigger array would be sent with everything around it, so it's cut out first. */
const slim = (v: any): any =>
  ArrayBuffer.isView(v) && v.byteLength !== v.buffer.byteLength
    ? (v as Uint8Array).slice()
    : Array.isArray(v) && v.length < 200 && ArrayBuffer.isView(v[0])
      ? v.map(slim)
      : v && Object.getPrototypeOf(v) === Object.prototype
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, slim(x)]))
        : v

/** Run one of the tools by name. What's passed in is copied and never changed. */
export function run<T = any>(name: string, ...args: any[]): Promise<T> {
  return new Promise<T>((ok, no) => {
    const j: Job = { name, args, ok, no },
      w = start()
    if (!w) return void here(j)
    const id = ++count
    jobs.set(id, j)
    try {
      w.postMessage({ id, name, args: args.map(slim) })
    } catch (e) {
      jobs.delete(id)
      no(e instanceof Error ? e : new Error(String(e)))
    }
  })
}
