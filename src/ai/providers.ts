import type { AIKey } from './key'
import type { ClipAudio } from './wav'

/** One moment the AI thinks would make a good short. Times are seconds into the source video. */
export interface Highlight {
  start: number
  end: number
  title: string
  reason?: string
  /** A ready-to-post social caption with a few hashtags. */
  caption?: string
  /** Caption lines, t in seconds from the clip's own start. */
  captions?: { t: number; text: string }[]
}

export interface FindOpts { count: number; minSec: number; maxSec: number; want: string }
export type OnStage = (text: string) => void

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

/** Exposed for the offline test. */
export const sanitizeForTest = (raw: any[], dur: number, o: FindOpts) => sanitize(raw, dur, o)
function sanitize(raw: any[], dur: number, o: FindOpts): Highlight[] {
  const out: Highlight[] = []
  for (const h of raw ?? []) {
    let s = Number(h.start), e = Number(h.end)
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue
    s = clamp(s, 0, dur); e = clamp(e, 0, dur)
    if (e - s < 1) continue
    // keep lengths sane even if the model ignores the ask
    if (e - s > o.maxSec * 1.5) e = s + o.maxSec
    const caps = Array.isArray(h.captions) ? h.captions
      .map((c: any) => ({ t: clamp(Number(c.t) || 0, 0, e - s), text: String(c.text || '').trim() }))
      .filter((c: any) => c.text).sort((a: any, b: any) => a.t - b.t) : undefined
    out.push({ start: s, end: e, title: String(h.title || 'Clip').trim().slice(0, 100), reason: h.reason ? String(h.reason).slice(0, 200) : undefined, caption: h.caption ? String(h.caption).slice(0, 300) : undefined, captions: caps })
  }
  return out.sort((a, b) => a.start - b.start).slice(0, o.count)
}

const brief = (o: FindOpts) =>
  `You are a short-form video editor. From this ${'${dur}'} audio, choose up to ${o.count} standalone moments that would make great vertical clips (TikTok / YouTube Shorts / Reels).` +
  ` Each should be ${o.minSec}-${o.maxSec} seconds, start and end on a natural sentence, and hook the viewer fast.` +
  (o.want ? ` The person is looking for: ${o.want}.` : '') +
  ` Give start and end in seconds from the very beginning. Give a punchy title (no hashtags) and a one-line reason. Give a ready-to-post social caption with 2-4 relevant hashtags. Also give caption lines: short on-screen text with t = seconds from that clip's own start.`

// ---- Gemini -------------------------------------------------------------
const G = 'https://generativelanguage.googleapis.com'
const schema = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      start: { type: 'number' }, end: { type: 'number' }, title: { type: 'string' }, reason: { type: 'string' }, caption: { type: 'string' },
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

async function openaiFind(k: AIKey, audio: ClipAudio, dur: number, o: FindOpts, on: OnStage): Promise<Highlight[]> {
  if (audio.bytes > 25 << 20) throw new Error('OpenAI’s transcription takes files up to 25 MB — about 13 minutes. For a longer video, use a Gemini key instead.')
  on('Transcribing with Whisper…')
  const fd = new FormData()
  fd.append('file', audio.wav, 'audio.wav'); fd.append('model', 'whisper-1'); fd.append('response_format', 'verbose_json'); fd.append('timestamp_granularities[]', 'segment')
  const tr = await fetch(`${OA}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${k.key}` }, body: fd })
  const tj = await tr.json().catch(() => null)
  if (!tr.ok) throw new Error(tj?.error?.message || `Transcription failed (${tr.status})`)
  const segs: { start: number; end: number; text: string }[] = tj.segments ?? []
  const transcript = segs.map(s => `[${s.start.toFixed(1)}] ${s.text.trim()}`).join('\n') || tj.text || ''
  if (!transcript.trim()) throw new Error('No speech was found in this video.')
  on('Finding the best moments…')
  const prompt = brief(o).replace('${dur}', `${Math.round(dur)}s`) +
    `\n\nReturn JSON: {"clips":[{"start":number,"end":number,"title":string,"reason":string,"caption":string}]}. Transcript with [seconds] timestamps:\n` + transcript.slice(0, 48000)
  const cr = await fetch(`${OA}/chat/completions`, {
    method: 'POST', headers: { Authorization: `Bearer ${k.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: k.model, temperature: 0.4, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
  })
  const cj = await cr.json().catch(() => null)
  if (!cr.ok) throw new Error(cj?.error?.message || `The model failed (${cr.status})`)
  const parsed = parseArray(cj?.choices?.[0]?.message?.content ?? '[]')
  const hs = sanitize(parsed, dur, o)
  // captions come from the transcript we already have
  for (const h of hs) h.captions = segs.filter(s => s.start >= h.start - 0.3 && s.start < h.end).map(s => ({ t: Math.max(0, s.start - h.start), text: s.text.trim() })).filter(c => c.text)
  return hs
}

// ---- shared -------------------------------------------------------------
export async function findHighlights(k: AIKey, audio: ClipAudio, dur: number, o: FindOpts, on: OnStage): Promise<Highlight[]> {
  if (!k.key) throw new Error('Add your AI key first.')
  const hs = k.provider === 'gemini' ? await geminiFind(k, audio, dur, o, on) : await openaiFind(k, audio, dur, o, on)
  if (!hs.length) throw new Error('The AI didn’t find any clear moments. Try a video with more talking, or raise the clip count.')
  return hs
}

/** A tiny call that just checks the key works. */
export async function testKey(k: AIKey): Promise<void> {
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
