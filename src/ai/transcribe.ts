import type { Asset } from '../core/types'
import { extractWav } from './wav'
import { callAI, refreshCredits } from './builtin'
import { getData, setData } from '../ui/platform'
import { hearHere } from './local/speech'
import { onDevice } from './local/use'
import { sungOnly } from './song'
import { cutOut, holes, type Seg } from './words'

export type { Seg }
export type OnStage = (text: string) => void

function toBase64(b: Blob): Promise<string> {
  return new Promise((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1] ?? '')
    r.onerror = () => no(r.error)
    r.readAsDataURL(b)
  })
}

/** Transcript lines with their times, the form the AI reads when choosing moments. */
export const transcriptLines = (segs: Seg[]) => segs.map(s => `[${s.start.toFixed(1)}] ${s.text}`).join('\n')

interface Kept {
  segs: Seg[]
  heard: [number, number][]
}
/** What's said in a file. It's kept on this device, so nothing is listened to twice and credits are spent once. */
export async function transcribeAsset(
  a: Asset,
  on: OnStage,
  range: [number, number] = [0, a.dur],
  song?: { name: string },
): Promise<Seg[]> {
  // singing is listened to in another way, and another name can change what's heard
  const slot = song ? `sung-${a.id}-${song.name.toLowerCase()}` : 'script-' + a.id,
    kept = await getData<Kept>(slot, { segs: [], heard: [] })
  let { segs, heard } = kept
  for (const h of holes(heard, range)) {
    const got = (song ? sungOnly(await listen(a, on, h, song), song.name) : await listen(a, on, h)).filter(s => s.text)
    segs = [...segs.filter(s => s.end <= h[0] + 0.05 || s.start >= h[1] - 0.05), ...got].sort((x, y) => x.start - y.start)
    heard = [...heard, h]
    await setData(slot, { segs, heard } satisfies Kept)
  }
  return cutOut(segs, range)
}
/** What's already known, without asking the AI. */
export const knownScript = async (a: Asset): Promise<Seg[] | null> => {
  const k = await getData<Kept | null>('script-' + a.id, null)
  return k && !holes(k.heard, [0, a.dur]).length ? k.segs : null
}
// The AI takes about a minute of sound at a time.
async function listen(a: Asset, on: OnStage, [from, to]: [number, number], song?: { name: string }): Promise<Seg[]> {
  if (onDevice()) return hearHere(a, on, [from, to])
  const out: Seg[] = [],
    step = 60,
    n = Math.max(1, Math.ceil((to - from) / step))
  for (let i = 0; i < n; i++) {
    const s = from + i * step,
      e = Math.min(to, s + step)
    on(n > 1 ? `Listening… part ${i + 1} of ${n}` : 'Listening…')
    const w = await extractWav(a, s, e)
    if (w.seconds < 0.4) continue
    const off = Math.floor(s) // extractWav starts on a whole second
    const r = await callAI<{ segments: Seg[] }>('/transcribe' + (song ? `?${new URLSearchParams({ song: '1', name: song.name })}` : ''), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'x-seconds': String(Math.ceil(w.seconds)) },
      body: await toBase64(w.wav),
    })
    for (const g of r.segments ?? [])
      out.push({
        start: g.start + off,
        end: g.end + off,
        text: g.text,
        words: g.words?.map(x => ({ start: x.start + off, end: x.end + off, word: x.word })),
      })
  }
  void refreshCredits()
  return out
}
