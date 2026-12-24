import type { Asset } from '../core/types'
import type { AIKey } from './key'
import { extractWav } from './wav'
import { callAI, refreshCredits } from './builtin'
import { getData, setData } from '../ui/platform'
import { cutOut, holes, type Seg, type Word } from './words'

export type { Seg, Word }
export type OnStage = (text: string) => void

export function toBase64(b: Blob): Promise<string> {
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b) })
}

/** Transcript lines with their times, the form the AI reads when choosing moments. */
export const transcriptLines = (segs: Seg[]) => segs.map(s => `[${s.start.toFixed(1)}] ${s.text}`).join('\n')

interface Kept { segs: Seg[]; heard: [number, number][] }
/** What's said in a file. It's kept on this device, so nothing is listened to twice and credits are spent once. */
export async function transcribeAsset(k: AIKey, a: Asset, on: OnStage, range: [number, number] = [0, a.dur]): Promise<Seg[]> {
  const slot = 'script-' + a.id, kept = await getData<Kept>(slot, { segs: [], heard: [] }); let { segs, heard } = kept
  for (const h of holes(heard, range)) { const got = await listen(k, a, on, h); segs = [...segs.filter(s => s.end <= h[0] + .05 || s.start >= h[1] - .05), ...got].sort((x, y) => x.start - y.start); heard = [...heard, h]; await setData(slot, { segs, heard } satisfies Kept) }
  return cutOut(segs, range)
}
/** What's already known, without asking the AI. */
export const knownScript = async (a: Asset): Promise<Seg[] | null> => { const k = await getData<Kept | null>('script-' + a.id, null); return k && !holes(k.heard, [0, a.dur]).length ? k.segs : null }
async function listen(k: AIKey, a: Asset, on: OnStage, range: [number, number]): Promise<Seg[]> {
  const segs = k.provider === 'builtin' ? await builtin(a, on, range) : k.provider === 'openai' ? await openai(k, a, on, range) : await gemini(k, a, on, range)
  return segs.filter(s => s.text).sort((x, y) => x.start - y.start)
}

// The built-in AI takes about a minute of sound at a time.
async function builtin(a: Asset, on: OnStage, [from, to]: [number, number]): Promise<Seg[]> {
  const out: Seg[] = [], step = 60, n = Math.max(1, Math.ceil((to - from) / step))
  for (let i = 0; i < n; i++) {
    const s = from + i * step, e = Math.min(to, s + step)
    on(n > 1 ? `Listening… part ${i + 1} of ${n}` : 'Listening…')
    const w = await extractWav(a, s, e)
    if (w.seconds < 0.4) continue
    const off = Math.floor(s)   // extractWav starts on a whole second
    const r = await callAI<{ segments: Seg[] }>('/transcribe', { method: 'POST', headers: { 'Content-Type': 'text/plain', 'x-seconds': String(Math.ceil(w.seconds)) }, body: await toBase64(w.wav) })
    for (const g of r.segments ?? []) out.push({ start: g.start + off, end: g.end + off, text: g.text, words: g.words?.map(x => ({ start: x.start + off, end: x.end + off, word: x.word })) })
  }
  void refreshCredits()
  return out
}

// OpenAI's Whisper takes files up to 25 MB, so long videos go in 10-minute pieces.
async function openai(k: AIKey, a: Asset, on: OnStage, [from, to]: [number, number]): Promise<Seg[]> {
  const out: Seg[] = [], step = 600, n = Math.max(1, Math.ceil((to - from) / step))
  for (let i = 0; i < n; i++) {
    const s = from + i * step, e = Math.min(to, s + step)
    on(n > 1 ? `Transcribing… part ${i + 1} of ${n}` : 'Transcribing…')
    const w = await extractWav(a, s, e); if (w.seconds < 0.4) continue
    const off = Math.floor(s), fd = new FormData()
    fd.append('file', w.wav, 'audio.wav'); fd.append('model', 'whisper-1'); fd.append('response_format', 'verbose_json')
    fd.append('timestamp_granularities[]', 'segment'); fd.append('timestamp_granularities[]', 'word')
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${k.key}` }, body: fd })
    const j = await r.json().catch(() => null)
    if (!r.ok) throw new Error(j?.error?.message || `Transcription failed (${r.status})`)
    const words: Word[] = (j.words ?? []).map((x: any) => ({ start: x.start + off, end: x.end + off, word: String(x.word).trim() }))
    for (const g of j.segments ?? []) out.push({ start: g.start + off, end: g.end + off, text: String(g.text).trim(), words: words.filter(x => x.start >= g.start + off - 0.05 && x.start < g.end + off) })
  }
  return out
}

// Gemini listens to the whole thing and writes the transcript with times.
async function gemini(k: AIKey, a: Asset, on: OnStage, [from, to]: [number, number]): Promise<Seg[]> {
  on('Transcribing with Gemini…')
  const w = await extractWav(a, from, to), off = Math.floor(from)
  if (w.bytes > 18 << 20) throw new Error('This is too long for Gemini to caption in one go. Caption part of it, or use EditApp AI.')
  const schema = { type: 'array', items: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' }, text: { type: 'string' } }, required: ['start', 'end', 'text'] } }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(k.model)}:generateContent?key=${k.key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: 'audio/wav', data: await toBase64(w.wav) } }, { text: 'Transcribe this audio exactly. Return short phrases of 2 to 8 words, each with start and end in seconds from the beginning of the audio.' }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0 } }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.error?.message || `Gemini error ${r.status}`)
  let list: any[] = []
  try { list = JSON.parse(j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') ?? '[]') } catch { list = [] }
  return list.map(x => ({ start: Number(x.start) + off, end: Number(x.end) + off, text: String(x.text ?? '').trim() })).filter(x => Number.isFinite(x.start) && Number.isFinite(x.end))
}
