import { me, supa } from '../cloud/supa'
import { online, plain } from '../cloud/net'
import type { Taken } from '../studio/extract'

/** Sounds people share, and the beats that come with EditApp. What may be shared and who sees it is decided on the server. */
export type Kind = 'song' | 'beat' | 'effect' | 'voice'
export const KINDS: [Kind, string][] = [
  ['song', 'Songs'],
  ['beat', 'Beats'],
  ['effect', 'Sound effects'],
  ['voice', 'Voices'],
]
export interface Sound {
  id: string
  person: string
  by: string
  username: string
  name: string
  kind: Kind
  tags: string[]
  dur: number
  peaks: number[]
  uses: number
  made_at: string
  hidden: boolean
  flag: 'words' | 'link' | 'before' | 'reported' | 'down' | null
  file: string
}
export const MAX_SEC = 240
const ours = (id: string) => id.startsWith('b-')
const rpc = async <T>(f: string, a: object): Promise<T> => {
  const { data, error } = await supa().rpc(f, a)
  if (error)
    throw /PGRST202|could not find the function/i.test(`${error.code} ${error.message}`)
      ? new Error('Sounds from other people aren’t open yet.')
      : plain(error)
  return data as T
}

export async function builtIn(): Promise<Sound[]> {
  const { GROOVES, grooveRow } = await import('../studio/song')
  return Object.entries(GROOVES).map(([n, g]) => ({
    id: 'b-' + n.toLowerCase().replace(/[^a-z]+/g, '-'),
    person: '',
    by: 'EditApp',
    username: '',
    name: `${n} beat`,
    kind: 'beat' as const,
    tags: ['drums', `${g.bpm} bpm`],
    dur: (32 * 60) / g.bpm,
    peaks: Array.from({ length: 60 }, (_, i) =>
      Math.round(18 + 80 * Math.max(...Object.keys(g.rows).map(k => grooveRow(n, k)[i % 16] ?? 0))),
    ),
    uses: 0,
    made_at: '',
    hidden: false,
    flag: null,
    file: '',
  }))
}
export const find = (o: { q?: string; kind?: string; sort?: 'top' | 'new'; mine?: boolean; skip?: number }) =>
  rpc<Sound[]>('find_sounds', { q: o.q ?? '', kinds: o.kind ?? '', sort: o.sort ?? 'top', mine: !!o.mine, skip: o.skip ?? 0 })
const made = new Map<string, Blob>()
/** The sound itself. Taking one to use counts as a use. */
export async function fileOf(id: string, using = false, row?: Sound): Promise<{ blob: Blob; name: string }> {
  if (ours(id)) {
    const b = (await builtIn()).find(x => x.id === id)
    if (!b) throw new Error('That sound isn’t there any more.')
    let f = made.get(id)
    if (!f) {
      const [{ GROOVES }, { newBeat }, { render }, { wav }] = await Promise.all([
          import('../studio/song'),
          import('../studio/store'),
          import('../studio/engine'),
          import('../studio/extract'),
        ]),
        n = Object.keys(GROOVES).find(n => `${n} beat` === b.name)!,
        s = newBeat(n),
        p = s.pats[0]
      s.clips = Array.from({ length: 8 }, (_, i) => ({
        id: 'k' + i,
        track: s.tracks[0].id,
        kind: 'pat' as const,
        ref: p.id,
        at: (i * p.len) / 4,
        len: p.len / 4,
        off: 0,
        gain: 0,
        in: 0,
        out: 0,
        speed: 1,
        tone: 'auto' as const,
        semi: 0,
        rev: false,
        ins: 'master',
      }))
      f = wav(await render(s, { tail: 0 }))
      made.set(id, f)
    }
    return { blob: f, name: b.name + '.wav' }
  }
  if (!online()) throw new Error('You’re offline. Sounds from other people need a connection.')
  const s = using || !row ? await rpc<Sound>('use_sound', { s: id }) : row,
    r = await fetch(s.file).catch(() => null)
  if (!r?.ok) throw new Error('That sound couldn’t be loaded. Try again.')
  return { blob: await r.blob(), name: s.name + '.m4a' }
}
/** Loudness in 60 steps, for the little picture. */
export function bars(b: AudioBuffer, n = 60): number[] {
  const d = b.getChannelData(0),
    w = Math.max(1, Math.floor(d.length / n)),
    o = Array.from({ length: n }, (_, i) => {
      let s = 0
      for (let k = i * w; k < (i + 1) * w; k += 7) s += d[k] ** 2
      return Math.sqrt(s / (w / 7))
    }),
    m = Math.max(1e-6, ...o)
  return o.map(v => Math.round(8 + (92 * v) / m))
}
export interface Sharing {
  name: string
  kind: Kind
  tags: string[]
  mine: boolean
}
export async function share(t: Pick<Taken, 'sound'>, o: Sharing, on: (s: string) => void): Promise<Sound> {
  const u = me()
  if (!u) throw new Error('Sign in first.')
  if (!o.mine) throw new Error('Only share sounds you made or have permission to share.')
  if (t.sound.duration > MAX_SEC + 0.5) throw new Error('Sounds can be up to 4 minutes. Cut it in the audio studio first.')
  on('Getting it ready…')
  const { encode } = await import('../studio/encode'),
    f = await encode(t.sound, 'm4a', 128000),
    id = crypto.randomUUID(),
    at = `${u.id}/${id}.m4a`,
    st = supa().storage.from('sounds')
  on('Uploading…')
  const { error } = await st.upload(at, f, { contentType: 'audio/mp4', upsert: false })
  if (error)
    throw /row-level|policy|unauthor/i.test(error.message)
      ? new Error('You’ve shared a lot today. Try again tomorrow.')
      : /bucket/i.test(error.message)
        ? new Error('Sharing sounds isn’t open yet.')
        : plain(error)
  try {
    return await rpc<Sound>('share_sound', {
      id,
      name: o.name,
      kind: o.kind,
      tags: o.tags,
      dur: t.sound.duration,
      peaks: bars(t.sound),
      mine: o.mine,
    })
  } catch (e) {
    void st.remove([at]).catch(() => {})
    throw e
  }
}
export async function drop(s: Sound) {
  await rpc('drop_sound', { s: s.id })
  await wipe(s)
}
/** The file goes too, so a sound that's been taken down can't be played from an old link. */
export const wipe = (s: Pick<Sound, 'id' | 'person'>) =>
  supa()
    .storage.from('sounds')
    .remove([`${s.person}/${s.id}.m4a`])
    .catch(() => {})
