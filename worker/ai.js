/**
 * EditApp's built-in AI. Runs on Cloudflare Workers AI's free tier, so nobody needs their own key.
 * Every request is from a signed-in person, and costs AI credits from their daily allowance:
 *   POST /transcribe   body: base64 WAV (16 kHz mono, up to ~1 minute), header x-seconds   → { text, segments }
 *   POST /highlights   body: JSON { transcript, count, minSec, maxSec, want, dur }          → { clips }
 *   GET  /credits                                                                          → { daily, earned, per_day }
 *   GET  /ice          helpers two devices need to find each other for a voice call (free) → { iceServers }
 *   /plus/*, /stripe   EditApp Plus, the monthly plan: see pay.js
 * Credits are spent through a database function that only accepts this worker's secret
 * (WORKER_SECRET, set as an encrypted Cloudflare setting, never in this file).
 */
import { pay } from './pay.js'

let SUPA = 'https://dkvcuzqrjramglugridj.supabase.co'
const ANON = 'sb_publishable_7ZzMmbkmlpEc9bes5-CpvA_6w9Zyl6d'
const STT = '@cf/openai/whisper-large-v3-turbo'
const LLM = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-seconds', 'Access-Control-Max-Age': '86400' }
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const fail = (msg, status = 400) => json({ error: msg }, status)

async function who(req) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!t) return null
  const r = await fetch(`${SUPA}/auth/v1/user`, { headers: { apikey: ANON, Authorization: `Bearer ${t}` } })
  if (!r.ok) return null
  const u = await r.json()
  return u?.id ? { id: u.id, token: t } : null
}
async function rpc(name, args, token = ANON) {
  const r = await fetch(`${SUPA}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
  const body = await r.json().catch(() => null)
  if (!r.ok) throw new Error(body?.message || `Database error ${r.status}`)
  return body
}
const spend = (env, id, cost) => rpc('ai_spend', { p: id, cost, secret: env.WORKER_SECRET })
const refund = (env, id, amount) => rpc('ai_refund', { p: id, amount, secret: env.WORKER_SECRET }).catch(() => {})

/** STUN tells a device its own public address. When a relay key is set (TURN_KEY, TURN_TOKEN) strict networks work too. */
const STUN = { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }
async function ice(env) {
  if (!env.TURN_KEY || !env.TURN_TOKEN) return [STUN]
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY}/credentials/generate-ice-servers`, { method: 'POST', headers: { Authorization: `Bearer ${env.TURN_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 14400 }) })
    const j = await r.json(); return [STUN, ...(Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : [])]
  } catch { return [STUN] }
}

const SYSTEM = 'You are a short-form video editor. You always answer with JSON only: {"clips":[{"start":number,"end":number,"title":string,"reason":string,"caption":string}]}. You always return at least one clip when the transcript has any speech.'
const clipSchema = {
  type: 'object',
  properties: {
    clips: {
      type: 'array',
      minItems: 1,
      items: { type: 'object', properties: { start: { type: 'number' }, end: { type: 'number' }, title: { type: 'string' }, reason: { type: 'string' }, caption: { type: 'string' } }, required: ['start', 'end', 'title', 'reason', 'caption'] },
    },
  },
  required: ['clips'],
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    const url = new URL(req.url)
    if (env.SUPA_URL) SUPA = env.SUPA_URL   // only tests set this
    if (url.pathname === '/stripe' || url.pathname.startsWith('/plus/')) {
      try { return await pay({ env, rpc, json, fail, who })(req, url) }
      // Stripe's own messages are for the owner, not for people paying; what our database says is readable
      catch (e) { if (e.stripe) console.error('stripe', e.status, e.stripe.type, e.stripe.code, e.message); return fail(e.stripe ? (url.pathname === '/plus/setup' ? `Stripe says: ${e.message}` : 'The payment service had a problem. Nothing was charged. Try again in a minute.') : e.message, e.code || (e.stripe ? 502 : 400)) }
    }
    if (url.pathname === '/' ) return json({ ok: true, service: 'EditApp AI' })
    const me = await who(req)
    if (!me) return fail('Sign in to use the built-in AI.', 401)

    if (url.pathname === '/credits' && req.method === 'GET') {
      try { const [c] = await rpc('my_credits', {}, me.token); return json(c) } catch (e) { return fail(e.message, 500) }
    }

    if (url.pathname === '/ice' && req.method === 'GET') return json({ iceServers: await ice(env) })

    if (url.pathname === '/transcribe' && req.method === 'POST') {
      const secs = Math.max(1, Math.min(120, Number(req.headers.get('x-seconds')) || 60))
      const audio = await req.text()
      if (audio.length < 100) return fail('No audio was sent.')
      if (audio.length > 6_000_000) return fail('Send the audio in pieces of about a minute.')
      const cost = Math.ceil(secs / 60)
      try { await spend(env, me.id, cost) } catch (e) { return fail(e.message, 402) }
      try {
        const r = await env.AI.run(STT, { audio, task: 'transcribe', vad_filter: true, condition_on_previous_text: false })
        const segments = (r.segments || []).map(s => ({ start: s.start, end: s.end, text: (s.text || '').trim(), words: (s.words || []).map(w => ({ start: w.start, end: w.end, word: (w.word || '').trim() })) }))
        return json({ text: r.text || '', segments })
      } catch (e) { await refund(env, me.id, cost); return fail('The AI couldn’t transcribe that piece. Your credits were given back.', 502) }
    }

    if (url.pathname === '/highlights' && req.method === 'POST') {
      const b = await req.json().catch(() => null)
      if (!b?.transcript) return fail('No transcript was sent.')
      const count = Math.max(1, Math.min(10, b.count | 0 || 5)), minSec = Math.max(5, b.minSec | 0 || 15), maxSec = Math.max(minSec + 5, b.maxSec | 0 || 45)
      try { await spend(env, me.id, 1) } catch (e) { return fail(e.message, 402) }
      const prompt = `Below is a transcript of a ${Math.round(b.dur || 0)} second video, each line starting with its time in seconds.
Choose up to ${count} standalone moments that would make great vertical clips (TikTok, YouTube Shorts, Reels). Each must be ${minSec}-${maxSec} seconds long (join several consecutive lines to reach that length), start and end on a natural sentence boundary, and hook the viewer in the first seconds.${b.want ? ` The person is looking for: ${String(b.want).slice(0, 200)}.` : ''}
For each give start and end (seconds from the very beginning, taken from the line times), a punchy title without hashtags, a one-line reason, and a ready-to-post caption with 2-4 relevant hashtags.

Transcript:
${String(b.transcript).slice(0, 60000)}`
      try {
        const r = await env.AI.run(LLM, { messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }], response_format: { type: 'json_schema', json_schema: clipSchema }, max_tokens: 2048, temperature: 0.4 })
        let out = r.response
        if (typeof out === 'string') { try { out = JSON.parse(out) } catch { out = { clips: [] } } }
        return json({ clips: Array.isArray(out?.clips) ? out.clips : [] })
      } catch (e) { await refund(env, me.id, 1); return fail('The AI couldn’t pick moments this time. Your credit was given back.', 502) }
    }

    return fail('Not found', 404)
  },
}
