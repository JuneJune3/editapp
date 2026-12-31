/**
 * EditApp's built-in AI. Runs on Cloudflare Workers AI's free tier, so nobody needs an account anywhere else.
 * Every request is from a signed-in person, and costs AI credits, which come with EditApp Plus or are earned:
 *   POST /transcribe   body: base64 WAV (16 kHz mono, up to ~1 minute), header x-seconds   → { text, segments }
 *   POST /highlights   body: JSON { transcript, count, minSec, maxSec, want, dur }          → { clips }
 *   POST /write        body: JSON { kind: hook | moments | edit, … }                        → { out }   see prompts.js
 *   GET  /credits                                                                          → { daily, earned, per_day }
 *   GET  /ice          helpers two devices need to find each other for a voice call (free) → { iceServers }
 *   /plus/*, /stripe   EditApp Plus, by the week, month or year: see pay.js
 * Credits are spent through a database function that only accepts this worker's secret
 * (WORKER_SECRET, set as an encrypted Cloudflare setting, never in this file).
 */
import { pay } from './pay.js'
import { ASK, readJSON } from './prompts.js'

let SUPA = 'https://dkvcuzqrjramglugridj.supabase.co'
const ANON = 'sb_publishable_7ZzMmbkmlpEc9bes5-CpvA_6w9Zyl6d'
const STT = '@cf/openai/whisper-large-v3-turbo'
const LLM = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-seconds',
  'Access-Control-Max-Age': '86400',
}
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
  const r = await fetch(`${SUPA}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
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
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 14400 }),
    })
    const j = await r.json()
    return [STUN, ...(Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : [])]
  } catch {
    return [STUN]
  }
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    const url = new URL(req.url)
    if (env.SUPA_URL) SUPA = env.SUPA_URL // only tests set this
    if (url.pathname === '/stripe' || url.pathname.startsWith('/plus/')) {
      try {
        return await pay({ env, rpc, json, fail, who })(req, url)
      } catch (e) {
        // Stripe's own messages are for the owner, not for people paying; what our database says is readable
        if (e.stripe) console.error('stripe', e.status, e.stripe.type, e.stripe.code, e.message)
        return fail(
          e.stripe
            ? url.pathname === '/plus/setup'
              ? `Stripe says: ${e.message}`
              : 'The payment service had a problem. Nothing was charged. Try again in a minute.'
            : e.message,
          e.code || (e.stripe ? 502 : 400),
        )
      }
    }
    if (url.pathname === '/') return json({ ok: true, service: 'EditApp AI' })
    const me = await who(req)
    if (!me) return fail('Sign in to use the built-in AI.', 401)

    if (url.pathname === '/credits' && req.method === 'GET') {
      try {
        const [c] = await rpc('my_credits', {}, me.token)
        return json(c)
      } catch (e) {
        return fail(e.message, 500)
      }
    }

    if (url.pathname === '/ice' && req.method === 'GET') return json({ iceServers: await ice(env) })

    if (url.pathname === '/transcribe' && req.method === 'POST') {
      const secs = Math.max(1, Math.min(120, Number(req.headers.get('x-seconds')) || 60))
      const audio = await req.text()
      if (audio.length < 100) return fail('No audio was sent.')
      if (audio.length > 6_000_000) return fail('Send the audio in pieces of about a minute.')
      // what it costs goes by the sound itself, not by what the app says: 16 kHz, 16 bit, one channel
      const cost = Math.max(1, Math.ceil((Math.max(secs, (audio.length * 0.75) / 32000) - 1) / 60))
      try {
        await spend(env, me.id, cost)
      } catch (e) {
        return fail(e.message, 402)
      }
      try {
        // singing isn't cut out as noise, and the song's name helps with how its words are spelled
        const song = url.searchParams.get('song') === '1',
          name = (url.searchParams.get('name') || '')
            .replace(/[\p{C}\s]+/gu, ' ')
            .trim()
            .slice(0, 120),
          r = await env.AI.run(STT, {
            audio,
            task: 'transcribe',
            vad_filter: !song,
            condition_on_previous_text: false,
            ...(song && name ? { initial_prompt: `Song: ${name}` } : {}),
          })
        const segments = (r.segments || []).map(s => ({
          start: s.start,
          end: s.end,
          text: (s.text || '').trim(),
          words: (s.words || []).map(w => ({ start: w.start, end: w.end, word: (w.word || '').trim() })),
        }))
        return json({ text: r.text || '', segments })
      } catch (e) {
        await refund(env, me.id, cost)
        return fail('The AI couldn’t transcribe that piece. Your credits were given back.', 502)
      }
    }

    if ((url.pathname === '/highlights' || url.pathname === '/write') && req.method === 'POST') {
      const b = await req.json().catch(() => null),
        kind = url.pathname === '/highlights' ? 'clips' : b?.kind,
        q = Object.hasOwn(ASK, kind ?? '') ? ASK[kind] : null
      if (!q) return fail('That isn’t something the AI does.')
      if (!(kind === 'edit' ? b.ask : kind === 'hook' ? b.text : b.transcript))
        return fail(kind === 'edit' ? 'Say what you want first.' : 'No transcript was sent.')
      try {
        await spend(env, me.id, 1)
      } catch (e) {
        return fail(e.message, 402)
      }
      try {
        const r = await env.AI.run(LLM, {
          messages: [
            { role: 'system', content: q.system },
            { role: 'user', content: q.prompt(b) },
          ],
          response_format: { type: 'json_schema', json_schema: q.schema },
          max_tokens: 2048,
          temperature: kind === 'hook' ? 0.8 : 0.4,
        })
        const got = readJSON(r.response)
        if (!got) throw new Error('no answer')
        const out = q.read(got)
        return json(kind === 'clips' ? { clips: out } : { out })
      } catch (e) {
        await refund(env, me.id, 1)
        return fail('The AI couldn’t do that this time. Your credit was given back.', 502)
      }
    }

    return fail('Not found', 404)
  },
}
