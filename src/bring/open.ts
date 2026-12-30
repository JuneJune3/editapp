import type { Asset, Project } from '../core/types'
import { uid } from '../core/anim'
import { io, probe } from '../engine/media'
import { check } from '../ui/persist'
import { desktop, getData, idb, setData } from '../ui/platform'
import { set } from '../ui/store'
import { base, placeholder, type Plan, type Ref } from './common'
import { isDraft, readDraft } from './draft'
import { readScene } from './scene'
import { unzip, type Entry } from './zip'

/** Works out what someone picked, from a single project file to a whole folder. */
export interface Found {
  kind: 'own' | 'scene' | 'draft'
  name: string
  project?: Project
  plan?: Plan
  refs: Ref[]
  files: Map<string, Entry>
}
const key = (n: string) => {
  let s = base(n)
  try {
    s = decodeURIComponent(s)
  } catch {
    /* a plain % in a name */
  }
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/\.{2,}/g, '.')
}
const bare = (n: string) => key(n).replace(/\.[^.]+$/, '')
const MEDIA = /\.(mp4|mov|m4v|webm|mkv|avi|3gp|png|jpe?g|webp|gif|bmp|avif|heic|mp3|m4a|aac|wav|ogg|opus|flac)$/i

/** Every file that was picked, with packages opened up. */
export async function gather(list: File[], into = new Map<string, Entry>()): Promise<Map<string, Entry>> {
  for (const f of list) {
    const sig = new Uint8Array(await f.slice(0, 4).arrayBuffer()),
      zip = sig[0] === 0x50 && sig[1] === 0x4b && sig[2] === 3 && !MEDIA.test(f.name)
    if (zip) for (const e of await unzip(f)) into.set(e.name, e)
    else
      into.set((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, {
        name: f.name,
        size: f.size,
        blob: async () => f,
      })
  }
  return into
}
export async function recognise(files: Map<string, Entry>): Promise<Found> {
  const all = [...files],
    text = async (e: Entry) => {
      if (e.size > 300 << 20) throw new Error('That project file is too big to open.')
      return (await e.blob()).text()
    },
    json = async (e: Entry): Promise<any> => {
      try {
        return JSON.parse((await text(e)).replace(/^\uFEFF/, ''))
      } catch {
        return null
      }
    }
  const own = all.find(([n]) => n === 'project.json') ?? all.find(([n]) => /\.editapp$/i.test(n))
  if (own) {
    const j = await json(own[1])
    if (j?.format === 1) {
      const project = check(j)
      return { kind: 'own', name: project.name, project, refs: [], files }
    }
    if (all.length === 1) check(j)
  }
  for (const [n, e] of all)
    if (/\.xml$/i.test(n)) {
      const t = await text(e)
      if (/<scene[\s>]/.test(t)) {
        const plan = readScene(t, bare(n))
        return { kind: 'scene', name: plan.name, plan, refs: plan.refs, files }
      }
    }
  const js = all
    .filter(([n, e]) => /\.json$/i.test(n) && e.size < 300 << 20)
    .sort(
      ([a], [b]) => Number(/draft_(content|info)\.json$/i.test(b)) - Number(/draft_(content|info)\.json$/i.test(a)) || a.length - b.length,
    )
  let best: { j: any; n: string; k: number } | null = null,
    locked = false
  for (const [n, e] of js.slice(0, 40)) {
    const j = await json(e)
    if (isDraft(j)) {
      const k = j.tracks.reduce((m: number, t: any) => m + (t.segments?.length ?? 0), 0)
      if (!best || k > best.k) best = { j, n, k }
    } else if (!j && /draft_(content|info)\.json$/i.test(n)) locked = true
    else if (j?.format === 1 && j.comps) {
      const project = check(j)
      return { kind: 'own', name: project.name, project, refs: [], files }
    }
  }
  if (best) {
    const dir = best.n.split('/').slice(-2, -1)[0],
      meta = js.find(([n]) => /draft_meta_info\.json$/i.test(n)),
      title = meta && (await json(meta[1]))?.draft_name,
      plan = readDraft(best.j, String(title || (dir && !/^[0-9A-F-]{30,}$/i.test(dir) ? dir : '') || 'Imported edit'))
    return { kind: 'draft', name: plan.name, plan, refs: plan.refs, files }
  }
  if (locked)
    throw new Error(
      'That draft is scrambled by the app that made it, so nothing else can read it. Newer versions of that app do this. A draft from an older version, or an XML export, will open.',
    )
  throw new Error(
    'There’s no project EditApp can open in there. Pick a project file, a package, or a folder that has draft_content.json in it.',
  )
}
/** Which of the clips a project needs are among the files. */
export function matches(refs: Ref[], files: Map<string, Entry>): Map<string, Entry> {
  const by = new Map<string, Entry>(),
    loose = new Map<string, Entry>(),
    out = new Map<string, Entry>()
  for (const [n, e] of files)
    if (MEDIA.test(n)) {
      by.set(key(n), e)
      if (!loose.has(bare(n))) loose.set(bare(n), e)
    }
  for (const r of refs) {
    const e = by.get(key(r.name)) ?? by.get(key(r.key)) ?? loose.get(bare(r.name))
    if (e) out.set(r.key, e)
  }
  return out
}
const keep = (id: string, b: Blob) => idb('media', 'readwrite', s => s.put(b, id))
async function asset(id: string, name: string, e: Entry): Promise<Asset> {
  const b = await e.blob(),
    path = desktop && b instanceof File ? await desktop.pathFor(b) : '',
    typed = b instanceof File ? b : new File([b], name),
    a = await probe(id, name, path ? { path } : { blob: typed })
  if (!path) await keep(id, typed)
  return a
}

export interface Made {
  project: Project
  layers: number
  absent: string[]
  notes: string[]
}
/** Put the project together. Clips that weren't found stay as empty places that can be linked later. */
export async function make(f: Found): Promise<Made> {
  const absent: string[] = [],
    notes: string[] = [],
    assets: Record<string, Asset> = {}
  let project: Project
  if (f.project) {
    project = { ...f.project, id: uid('p'), assets }
    const packed = new Map([...f.files].filter(([n]) => n.startsWith('media/')).map(([n, e]) => [n.slice(6).replace(/\.[^.]*$/, ''), e])),
      loose = matches(
        Object.values(f.project.assets).map(a => ({ key: a.id, name: a.name, kind: a.kind, w: 0, h: 0, dur: 0, fps: 0 })),
        new Map([...f.files].filter(([n]) => !n.startsWith('media/'))),
      )
    let i = 0
    for (const a of Object.values(f.project.assets)) {
      set({ busy: `Bringing in clip ${++i} of ${Object.keys(f.project.assets).length}` })
      const e = packed.get(a.id) ?? loose.get(a.id)
      assets[a.id] = a
      if (e) {
        const b = await e.blob(),
          t = new File([b], a.name)
        await keep(a.id, t)
        io.blobs.set(a.id, t)
        assets[a.id] = { ...a, path: undefined, bytes: t.size }
      } else if (
        !io.blobs.has(a.id) &&
        !(
          desktop &&
          a.path &&
          (await desktop.size(a.path).then(
            () => true,
            () => false,
          ))
        ) &&
        !(await idb('media', 'readonly', s => s.getKey(a.id)))
      )
        absent.push(a.name)
    }
    for (const [n, e] of f.files)
      if (n.startsWith('fonts/')) {
        const name = n.slice(6)
        try {
          const b = new Uint8Array(await (await e.blob()).arrayBuffer()),
            face = new FontFace(name, b)
          await face.load()
          document.fonts.add(face)
          let s = ''
          for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
          await setData('font-' + name, btoa(s))
          await setData('fonts', [...new Set([...(await getData<string[]>('fonts', [])), name])])
          set(x => ({ fonts: [...new Set([...x.fonts, name])] }))
        } catch {
          notes.push(`the font ${name}`)
        }
      }
  } else {
    const plan = f.plan!,
      got = matches(plan.refs, f.files),
      map = new Map<string, Asset>()
    let i = 0
    for (const r of plan.refs) {
      set({ busy: `Bringing in clip ${++i} of ${plan.refs.length}` })
      const e = got.get(r.key)
      let a: Asset | null = null
      if (e)
        try {
          a = await asset(uid('a'), r.name, e)
        } catch {
          notes.push(`“${r.name}”, in a format that can’t be played here`)
        }
      else absent.push(r.name)
      map.set(r.key, a ?? placeholder(r))
    }
    set({ busy: 'Putting the edit together' })
    const { comps, missed } = await plan.build(map)
    for (const a of map.values()) assets[a.id] = a
    project = {
      format: 1,
      id: uid('p'),
      name: plan.name.slice(0, 80),
      assets,
      comps: Object.fromEntries(comps.map(c => [c.id, c])),
      order: comps.map(c => c.id),
    }
    for (const [k, n] of missed) notes.push(n > 1 && !/,/.test(k) ? `${k} (${n})` : k)
  }
  return { project, layers: Object.values(project.comps).reduce((n, c) => n + c.layers.length, 0), absent, notes }
}
