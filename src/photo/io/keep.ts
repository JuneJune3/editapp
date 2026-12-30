import { desktop, getData, idb, setData } from '../../ui/platform'
import * as lib from '../../ui/library'
import type { Doc } from '../types'
import { Surface } from '../surface'
import { gradLut } from '../paint'
import { own } from '../patterns'
import { ownTips } from '../paintops'
import { usePhoto, open, ps, pset, watch, fail, type Open } from '../store'
import { picture } from '../engine'

/** Photos are kept on the device as you work: the layers as text, and every tile of pixels squeezed on its own, so saving only writes what changed. */
const ids = new WeakMap<Uint8Array | Uint8ClampedArray, string>()
let n = 0
const zip = async (b: Uint8Array | Uint8ClampedArray, d: 'deflate-raw' = 'deflate-raw') =>
  new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream(d))).arrayBuffer())
const unzip = async (b: Uint8Array | ArrayBuffer | Blob) =>
  new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
type Bins = Map<string, Uint8Array | Uint8ClampedArray>
/** A document as plain data plus the binary parts it points to. */
function pack(v: any, bins: Bins): any {
  const bin = (a: Uint8Array | Uint8ClampedArray) => {
    let i = ids.get(a)
    if (!i) ids.set(a, (i = Date.now().toString(36) + (n++).toString(36)))
    bins.set(i, a)
    return i
  }
  if (v instanceof Surface) return { $s: v.ch, d: v.def, t: [...v.tiles].map(([k, a]) => [k, bin(a)]) }
  if (v instanceof Uint8Array || v instanceof Uint8ClampedArray) return { $b: bin(v), c: v instanceof Uint8ClampedArray || undefined }
  if (Array.isArray(v)) return v.map(x => pack(x, bins))
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .filter(([, x]) => x !== undefined)
        .map(([k, x]) => [k, pack(x, bins)]),
    )
  return v
}
async function unpack(v: any, get: (id: string) => Promise<Uint8Array>): Promise<any> {
  const all = new Map<string, Promise<Uint8Array>>(),
    g = (i: string) => {
      let p = all.get(i)
      if (!p)
        all.set(
          i,
          (p = get(i).then(a => {
            ids.set(a, i)
            return a
          })),
        )
      return p
    }
  const f = async (v: any): Promise<any> => {
    if (Array.isArray(v)) return Promise.all(v.map(f))
    if (v && typeof v === 'object') {
      if ('$s' in v)
        return new Surface(
          v.$s,
          new Map(await Promise.all((v.t as [string, string][]).map(async ([k, i]) => [k, await g(i)] as [string, Uint8Array]))),
          v.d,
        )
      if ('$b' in v) {
        const a = await g(v.$b)
        return v.c ? new Uint8ClampedArray(a.buffer) : a
      }
      return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await f(x)])))
    }
    return v
  }
  return f(v)
}
const stored = new Map<string, Set<string>>(),
  pre = (id: string) => `ph-${id}-`
async function had(id: string) {
  let s = stored.get(id)
  if (!s) {
    s = new Set(
      (await idb<IDBValidKey[]>('media', 'readonly', k => k.getAllKeys(IDBKeyRange.bound(pre(id), pre(id) + '\uffff')))).map(k =>
        String(k).slice(pre(id).length),
      ),
    )
    stored.set(id, s)
  }
  return s
}
const plain = (d: Doc): Doc => ({ ...d, quick: undefined })
export async function save(o: Open) {
  const d = o.doc,
    bins: Bins = new Map(),
    j = pack(plain(d), bins),
    s = await had(d.id)
  for (const [i, a] of bins)
    if (!s.has(i)) {
      const z = await zip(a)
      await idb('media', 'readwrite', k => k.put(z, pre(d.id) + i))
      s.add(i)
    }
  await idb('kv', 'readwrite', k => k.put(JSON.stringify({ v: 1, doc: j }), 'photo-' + d.id))
  for (const i of [...s])
    if (!bins.has(i)) {
      await idb('media', 'readwrite', k => k.delete(pre(d.id) + i))
      s.delete(i)
    }
  let thumb: string | undefined
  try {
    const c = picture(d, 320),
      t = document.createElement('canvas')
    t.width = c.width
    t.height = c.height
    const x = t.getContext('2d')!
    x.fillStyle = '#e9eaee'
    x.fillRect(0, 0, t.width, t.height)
    x.drawImage(c, 0, 0)
    thumb = t.toDataURL('image/jpeg', 0.72)
  } catch {
    /* no picture this time */
  }
  await lib.note({ id: d.id, name: d.name, at: Date.now(), dur: 0, w: d.w, h: d.h, thumb, photo: true })
  pset(q => ({ docs: q.docs.map(x => (x.id === o.id && x.doc === o.doc ? { ...x, saved: o.doc } : x)) }))
}
let timer: ReturnType<typeof setTimeout> | undefined,
  busy: Promise<void> = Promise.resolve()
export const flush = () => {
  clearTimeout(timer)
  return (busy = busy.then(async () => {
    for (const o of ps().docs) if (!o.of && o.saved !== o.doc && o.hist[o.at]?.doc === o.doc) await save(o).catch(fail)
  }))
}
export function autosave() {
  watch.saved = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (ps().mode || ps().busy) return watch.saved()
      void flush()
    }, 2500)
  }
  const h = () => {
    if (document.hidden) void flush()
  }
  document.addEventListener('visibilitychange', h)
  addEventListener('pagehide', h)
  return () => {
    watch.saved = () => {}
    document.removeEventListener('visibilitychange', h)
    removeEventListener('pagehide', h)
  }
}
export async function load(id: string): Promise<Doc> {
  const s = await idb<string | undefined>('kv', 'readonly', k => k.get('photo-' + id))
  if (!s) throw new Error('That photo can’t be opened.')
  await had(id)
  return unpack(JSON.parse(s).doc, async i => {
    const b = await idb<Uint8Array | undefined>('media', 'readonly', k => k.get(pre(id) + i))
    if (!b) throw new Error('Part of that photo is missing.')
    return unzip(b)
  })
}
export async function forget(id: string) {
  await idb('kv', 'readwrite', k => k.delete('photo-' + id))
  for (const i of await had(id)) await idb('media', 'readwrite', k => k.delete(pre(id) + i))
  stored.delete(id)
}
export async function twin(id: string, to: string, name: string) {
  const d = await load(id)
  await save({ id: to, doc: { ...d, id: to, name }, hist: [], at: 0, view: null, saved: null, src: 0 })
}
export async function rename(id: string, name: string) {
  const s = await idb<string | undefined>('kv', 'readonly', k => k.get('photo-' + id))
  if (!s) return
  const j = JSON.parse(s)
  j.doc.name = name
  await idb('kv', 'readwrite', k => k.put(JSON.stringify(j), 'photo-' + id))
}
// ---- a file of its own ----
const MAGIC = 'EDITPHOTO1'
export async function toFile(d: Doc): Promise<Blob> {
  const bins: Bins = new Map(),
    j = pack(plain(d), bins),
    parts: Uint8Array[] = [],
    at: Record<string, [number, number]> = {}
  let p = 0
  for (const [i, a] of bins) {
    const z = await zip(a)
    at[i] = [p, z.length]
    p += z.length
    parts.push(z)
  }
  const h = new TextEncoder().encode(JSON.stringify({ doc: j, at })),
    len = new Uint8Array(4)
  new DataView(len.buffer).setUint32(0, h.length)
  return new Blob([MAGIC, len, h, ...(parts as BlobPart[])], { type: 'application/octet-stream' })
}
export async function fromFile(b: Blob): Promise<Doc | null> {
  const a = new Uint8Array(await b.arrayBuffer()),
    m = MAGIC.length
  if (new TextDecoder().decode(a.subarray(0, m)) !== MAGIC) return null
  const L = new DataView(a.buffer).getUint32(m),
    { doc, at } = JSON.parse(new TextDecoder().decode(a.subarray(m + 4, m + 4 + L))),
    o = m + 4 + L
  return unpack(doc, i => unzip(a.slice(o + at[i][0], o + at[i][0] + at[i][1])))
}
// ---- things the person made: brushes, patterns, colors, how the tools are set ----
const b64 = (a: Uint8Array | Uint8ClampedArray) => {
    let s = ''
    for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192))
    return btoa(s)
  },
  un64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
export async function saveOwn() {
  const s = ps()
  await setData('photo-own', {
    brushes: s.ownBrushes,
    tips: await Promise.all([...ownTips.values()].map(async t => ({ ...t, a: b64(await zip(t.a)) }))),
    pats: await Promise.all(own.list.map(async p => ({ ...p, px: b64(await zip(p.px)) }))),
    swatches: s.swatches,
    styles: mine.styles,
    grads: mine.grads,
    actions: mine.actions,
    looks: mine.looks,
  })
}
export const mine: { styles: any[]; grads: any[]; actions: any[]; looks: any[] } = { styles: [], grads: [], actions: [], looks: [] }
export async function loadOwn() {
  const o = await getData<any>('photo-own', null),
    u = await getData<any>('photo-tools', null)
  try {
    if (o) {
      for (const t of o.tips ?? []) ownTips.set(t.id, { ...t, a: await unzip(un64(t.a)) })
      own.list = await Promise.all(
        (o.pats ?? []).map(async (p: any) => ({ ...p, px: new Uint8ClampedArray((await unzip(un64(p.px))).buffer) })),
      )
      Object.assign(mine, { styles: o.styles ?? [], grads: o.grads ?? [], actions: o.actions ?? [], looks: o.looks ?? [] })
    }
  } catch (e) {
    console.warn(e)
  }
  pset(s => ({
    ownBrushes: o?.brushes ?? [],
    swatches: o?.swatches?.length ? o.swatches : s.swatches,
    ...(u
      ? {
          fg: u.fg ?? s.fg,
          bg: u.bg ?? s.bg,
          opt: { ...s.opt, ...u.opt },
          brush: { ...s.brush, ...u.brush },
          panels: { ...s.panels, ...u.panels },
          show: { ...s.show, ...u.show, screen: 0 },
          face: u.face ?? {},
        }
      : {}),
  }))
}
let ut: ReturnType<typeof setTimeout> | undefined
/** Remember how the tools and panels are set. */
export const rememberTools = () =>
  usePhoto.subscribe((s, p) => {
    if (
      s.opt === p.opt &&
      s.brush === p.brush &&
      s.panels === p.panels &&
      s.show === p.show &&
      s.fg === p.fg &&
      s.bg === p.bg &&
      s.face === p.face
    )
      return
    clearTimeout(ut)
    ut = setTimeout(() => {
      const s = ps(),
        o = Object.fromEntries(Object.entries(s.opt).filter(([k]) => !/^(sym\.|clone\.setting|source\.)/.test(k)))
      void setData('photo-tools', { fg: s.fg, bg: s.bg, opt: o, brush: s.brush, panels: s.panels, show: s.show, face: s.face })
    }, 1200)
  })
export { desktop, gradLut, open }
