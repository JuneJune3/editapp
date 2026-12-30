import { uid } from '../core/anim'
import * as lib from '../ui/library'
import { idb } from '../ui/platform'
import { set as appSet, toast } from '../ui/store'
import { unzip, Zip } from '../bring/zip'
import { blobs, pcm } from './engine'
import { peaksOf, reopen } from './extract'
import { secs, songLen, type Song } from './song'
import { openSong, ss, put, useStudio, type Pane } from './store'
import { cover } from './draw'

/** Songs are kept on the device as you work: the song as text, and every sound it uses once. */
const key = (id: string) => 'song-' + id,
  snd = (id: string) => 'snd-' + id,
  held = new Set<string>()
export async function saveSong(s: Song) {
  for (const id of Object.keys(s.sounds)) {
    const b = blobs.get(id)
    if (b && !held.has(id)) {
      await idb('media', 'readwrite', k => k.put(b, snd(id)))
      held.add(id)
    }
  }
  const old = await read(s.id).catch(() => null),
    plain = { ...s, sounds: Object.fromEntries(Object.entries(s.sounds).map(([k, x]) => [k, { ...x, peaks: undefined }])) }
  await idb('kv', 'readwrite', k => k.put(JSON.stringify(plain), key(s.id)))
  // sounds nobody uses any more go, unless undo could still bring them back
  if (old) {
    const past = new Set(ss().past.flatMap(p => Object.keys(p.s.sounds)))
    for (const id of Object.keys(old.sounds))
      if (!s.sounds[id] && !past.has(id)) {
        await idb('media', 'readwrite', k => k.delete(snd(id)))
        held.delete(id)
      }
  }
  await lib.note({ id: s.id, name: s.name, at: Date.now(), dur: secs(s, songLen(s)), w: 1, h: 1, song: true, thumb: cover(s) })
}
export async function read(id: string): Promise<Song> {
  const t = await idb<string | undefined>('kv', 'readonly', k => k.get(key(id)))
  if (!t) throw new Error('That song can’t be opened.')
  return JSON.parse(t)
}
export async function loadSong(id: string): Promise<Song> {
  const s = await read(id),
    gone: string[] = []
  for (const x of Object.values(s.sounds)) {
    let b = blobs.get(x.id)
    if (!b) {
      b = await idb<Blob | undefined>('media', 'readonly', k => k.get(snd(x.id)))
      if (b) {
        blobs.set(x.id, b)
        held.add(x.id)
      }
    }
    if (!b) {
      gone.push(x.name)
      continue
    }
    let a = pcm.get(x.id)
    if (!a) {
      a = await reopen(b)
      pcm.set(x.id, a)
    }
    x.peaks = peaksOf(a)
  }
  if (gone.length) toast(`Missing sounds: ${gone.join(', ')}.`, true)
  return s
}
export async function openKept(id: string, pane?: Pane) {
  appSet({ busy: 'Opening' })
  try {
    const s = await loadSong(id)
    openSong(s, pane ?? (s.clips.length ? 'song' : 'beat'), s)
  } finally {
    appSet({ busy: null })
  }
}
export async function forget(id: string) {
  const s = await read(id).catch(() => null)
  if (s)
    for (const x of Object.keys(s.sounds)) {
      await idb('media', 'readwrite', k => k.delete(snd(x)))
      held.delete(x)
    }
  await idb('kv', 'readwrite', k => k.delete(key(id)))
}
export async function twin(id: string, to: string, name: string) {
  const s = await loadSong(id),
    map = new Map<string, string>()
  for (const x of Object.keys(s.sounds)) {
    const n = uid('snd')
    map.set(x, n)
    const b = blobs.get(x)
    if (b) blobs.set(n, b)
    const a = pcm.get(x)
    if (a) pcm.set(n, a)
  }
  const q: Song = {
    ...s,
    id: to,
    name,
    from: undefined,
    sounds: Object.fromEntries(Object.values(s.sounds).map(x => [map.get(x.id)!, { ...x, id: map.get(x.id)! }])),
    clips: s.clips.map(c => (c.kind === 'sound' ? { ...c, ref: map.get(c.ref)! } : c)),
    chans: s.chans.map(c => (c.sound ? { ...c, sound: map.get(c.sound)! } : c)),
  }
  await saveSong(q)
}
export async function rename(id: string, name: string) {
  const s = await read(id)
  await idb('kv', 'readwrite', k => k.put(JSON.stringify({ ...s, name }), key(id)))
}

let timer: ReturnType<typeof setTimeout> | undefined,
  busy: Promise<void> = Promise.resolve()
export const flush = () => {
  clearTimeout(timer)
  return (busy = busy
    .then(async () => {
      const { song: s, saved } = ss()
      if (s && s !== saved) {
        await saveSong(s)
        put({ saved: s })
      }
    })
    .catch(e => toast((e as Error).message, true)))
}
export function autosave() {
  const off = useStudio.subscribe((s, p) => {
      if (s.song !== p.song && s.song && s.song !== s.saved) {
        clearTimeout(timer)
        timer = setTimeout(() => void flush(), 1800)
      }
    }),
    h = () => {
      if (document.hidden) void flush()
    }
  document.addEventListener('visibilitychange', h)
  addEventListener('pagehide', h)
  return () => {
    off()
    document.removeEventListener('visibilitychange', h)
    removeEventListener('pagehide', h)
  }
}

/** A song with its sounds in one file, to keep or move to another device. */
export async function toFile(s: Song): Promise<Blob> {
  const parts: Blob[] = [],
    z = new Zip(b => {
      parts.push(new Blob([b]))
    })
  await z.add(
    'song.json',
    new TextEncoder().encode(
      JSON.stringify({
        ...s,
        from: undefined,
        sounds: Object.fromEntries(Object.entries(s.sounds).map(([k, x]) => [k, { ...x, peaks: undefined }])),
      }),
    ),
  )
  for (const id of Object.keys(s.sounds)) {
    const b = blobs.get(id)
    if (b) await z.add('sounds/' + id, b)
  }
  await z.end()
  return new Blob(parts, { type: 'application/octet-stream' })
}
export async function fromFile(f: Blob): Promise<Song | null> {
  const l = await unzip(f).catch(() => []),
    j = l.find(e => e.name === 'song.json')
  if (!j) return null
  const s = JSON.parse(await (await j.blob()).text()) as Song
  if (s.v !== 1 || !Array.isArray(s.clips)) throw new Error('That song file is damaged.')
  const map = new Map<string, string>()
  for (const x of Object.values(s.sounds)) {
    const e = l.find(e => e.name === 'sounds/' + x.id),
      id = uid('snd')
    map.set(x.id, id)
    if (e) {
      const b = await e.blob(),
        a = await reopen(b)
      blobs.set(id, b)
      pcm.set(id, a)
      x.peaks = peaksOf(a)
    }
    x.id = id
  }
  return {
    ...s,
    id: uid('s'),
    sounds: Object.fromEntries(Object.values(s.sounds).map(x => [x.id, x])),
    clips: s.clips.map(c => (c.kind === 'sound' ? { ...c, ref: map.get(c.ref) ?? c.ref } : c)),
    chans: s.chans.map(c => (c.sound ? { ...c, sound: map.get(c.sound) ?? c.sound } : c)),
  }
}
