import type { AIKey } from './key'
import type { Asset } from '../core/types'
import { extractWav, type ClipAudio } from './wav'
import { transcribeAsset, transcriptLines, type Seg } from './transcribe'
import { callAI, refreshCredits } from './builtin'
import { ASK } from '../../worker/prompts.js'
import { own } from './ask'
import { chunkCaptions } from './captions'
import { cutOut } from './words'

export { sanitizeForTest, type FindOpts, type Highlight, type OnStage } from './pick'
import { sanitize, type FindOpts, type Highlight, type OnStage } from './pick'

const brief = (o: FindOpts) =>
  `You are a short-form video editor. From this ${'${dur}'} audio, choose up to ${o.count} standalone moments that would make great vertical clips (TikTok / YouTube Shorts / Reels).` +
  ` Each should be ${o.minSec}-${o.maxSec} seconds, start and end on a natural sentence, and hook the viewer fast.` +
  (o.want ? ` The person is looking for: ${o.want}.` : '') +
  ` Give start and end in seconds from the very beginning. Give a punchy title (no hashtags) and a one-line reason. Give a score from 1 to 99 for how likely a stranger is to keep watching; be strict and spread the scores out. Give a ready-to-post social caption with 2-4 relevant hashtags. Also give caption lines: short on-screen text with t = seconds from that clip's own start.`

// ---- Gemini -------------------------------------------------------------
const G = 'https://generativelanguage.googleapis.com'
const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      start: { type: 'number' }, end: { type: 'number' }, title: { type: 'string' }, reason: { type: 'string' }, caption: { type: 'string' }, score: { type: 'number' },
      captions: { type: 'array', items: { type: 'object', properties: { t: { type: 'number' }, text: { type: 'string' } }, required: ['t', 'text'] } },
    },
    required: ['start', 'end', 'title'],
  },
}

async function gjson(res: Response) {
  const j = await res.json().catch(() => null)
  if (!res.ok) throw new Error(j?.error?.message || `Gemini error ${res.status}`)
  return j
}

async function geminiFind(k: AIKey, audio: ClipAudio, dur: number, o: FindOpts, on: OnStage): Promise<Highlight[]> {
  const bytes = audio.bytes, big = bytes > 18 << 20
  let part: any
  if (big) {
    on('Uploading audio to Gemini…')
    const buf = new Uint8Array(await audio.wav.arrayBuffer())
    const startRes = await fetch(`${G}/upload/v1beta/files?key=${k.key}`, {
      method: 'POST',
      headers: { 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start', 'X-Goog-Upload-Header-Content-Length': String(buf.length), 'X-Goog-Upload-Header-Content-Type': 'audio/wav', 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: { display_name: 'clip-audio' } }),
    })
    if (!startRes.ok) throw new Error((await startRes.json().catch(() => null))?.error?.message || `Upload start failed (${startRes.status})`)
    const url = startRes.headers.get('x-goog-upload-url')
    if (!url) throw new Error('Gemini did not return an upload URL.')
    const up = await gjson(await fetch(url, { method: 'POST', headers: { 'X-Goog-Upload-Command': 'upload, finalize', 'X-Goog-Upload-Offset': '0' }, body: buf }))
    let file = up.file
    for (let i = 0; i < 30 && file?.state === 'PROCESSING'; i++) { await new Promise(r => setTimeout(r, 1000)); file = (await gjson(await fetch(`${G}/v1beta/${file.name}?key=${k.key}`, {}))) }
    if (!file?.uri) throw new Error('The audio could not be read by Gemini.')
    part = { file_data: { mime_type: 'audio/wav', file_uri: file.uri } }
  } else {
    on('Sending audio to Gemini…')
    const b64 = await toBase64(audio.wav)
    part = { inline_data: { mime_type: 'audio/wav', data: b64 } }
  }
  on('Finding the best moments…')
  const prompt = brief(o).replace('${dur}', `${Math.round(dur)}s`)
  const j = await gjson(await fetch(`${G}/v1beta/models/${encodeURIComponent(k.model)}:generateContent?key=${k.key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [part, { text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature: 0.4 } }),
  }))
  const text = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') ?? '[]'
  return sanitize(parseArray(text), dur, o)
}

// ---- OpenAI -------------------------------------------------------------
const OA = 'https://api.openai.com/v1'

/** OpenAI picks moments from a transcript we already made. */
async function openaiPick(k: AIKey, segs: Seg[], dur: number, o: FindOpts): Promise<Highlight[]> {
  return sanitize(ASK.clips.read(await own(k, ASK.clips, { transcript: transcriptLines(segs), count: o.count, minSec: o.minSec, maxSec: o.maxSec, want: o.want, dur })), dur, o)
}
/** The built-in AI picks moments from a transcript. */
async function builtinPick(segs: Seg[], dur: number, o: FindOpts): Promise<Highlight[]> {
  const r = await callAI<{ clips: any[] }>('/highlights', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ transcript: transcriptLines(segs), count: o.count, minSec: o.minSec, maxSec: o.maxSec, want: o.want, dur }) })
  void refreshCredits()
  return sanitize(r.clips ?? [], dur, o)
}
/** On-screen caption lines for a clip, from the transcript, with the time of every word. */
export function captionsFor(h: Highlight, segs: Seg[]): NonNullable<Highlight['captions']> {
  return chunkCaptions(cutOut(segs, [h.start, h.end]), 3).map(c => ({ t: Math.max(0, c.t0 - h.start), end: Math.min(h.end, c.t1) - h.start, text: c.text, words: c.words?.map(([p, q]) => [Math.max(0, p - h.start), Math.max(0, q - h.start)] as [number, number]) }))
}

// ---- shared -------------------------------------------------------------
export async function findHighlights(k: AIKey, a: Asset, o: FindOpts, on: OnStage): Promise<Highlight[]> {
  if (k.provider !== 'builtin' && !k.key) throw new Error('Add your AI key first.')
  let hs: Highlight[]
  if (k.provider === 'gemini') {
    on('Reading the audio…')
    const audio = await extractWav(a)
    if (audio.seconds < 1) throw new Error('This video has no sound to work from.')
    hs = await geminiFind(k, audio, a.dur, o, on)
  } else {
    const segs = await transcribeAsset(k, a, on)
    if (!segs.length) throw new Error('No speech was found in this video.')
    on('Finding the best moments…')
    hs = k.provider === 'builtin' ? await builtinPick(segs, a.dur, o) : await openaiPick(k, segs, a.dur, o)
    for (const h of hs) h.captions = captionsFor(h, segs)
  }
  if (!hs.length) throw new Error('The AI didn’t find any clear moments. Try a video with more talking, or raise the clip count.')
  return hs
}

/** A tiny call that just checks the key works. */
export async function testKey(k: AIKey): Promise<void> {
  if (k.provider === 'builtin') { await refreshCredits(); return }
  if (!k.key) throw new Error('Enter a key.')
  if (k.provider === 'gemini') { await gjson(await fetch(`${G}/v1beta/models?key=${k.key}&pageSize=1`, {})) }
  else { const r = await fetch(`${OA}/models?limit=1`, { headers: { Authorization: `Bearer ${k.key}` } }); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message || `Key check failed (${r.status})`) }
}

function parseArray(text: string): any[] {
  try {
    const j = JSON.parse(text.replace(/^```json?|```$/g, '').trim())
    return Array.isArray(j) ? j : Array.isArray(j?.clips) ? j.clips : Array.isArray(j?.highlights) ? j.highlights : []
  } catch { return [] }
}
function toBase64(b: Blob): Promise<string> {
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b) })
}
