/**
 * EditApp Plus. People pay on our own page (editapp.pages.dev/plus/); the card box in it is Stripe's, so card
 * numbers never touch us. Stripe is the truth: whatever happens, we ask it how the plan stands and write that down.
 *   POST /plus/start    signed in         → { url }         opens the payment page, already knowing who you are
 *   POST /plus/open     { pass }          → { secret, pk, email, amount, mode }
 *   POST /plus/done     { session | card } → { state }      the page asks this after paying
 *   POST /plus/cancel, /plus/keep         stop at the end of the month, or change your mind
 *   POST /plus/end                        stop right now (used when an account is deleted)
 *   GET|POST /plus/setup                  the app owner turns selling on: makes the product, price and webhook
 *   POST /stripe                          Stripe tells us something changed
 * Needs one encrypted Cloudflare setting, STRIPE_KEY: a restricted key, never in this file.
 */
const SITE = 'https://editapp.pages.dev', VERSION = '2026-09-30.endive'
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed', 'charge.refunded', 'charge.dispute.created']

/** Stripe takes nested form fields: { a: { b: 1 }, c: [2] } → a[b]=1&c[0]=2 */
export const form = (o, at = '', out = new URLSearchParams()) => {
  for (const [k, v] of Object.entries(o)) { const n = at ? `${at}[${k}]` : k; if (v === undefined || v === null) continue; if (typeof v === 'object') form(v, n, out); else out.append(n, String(v)) }
  return out
}
export const stripe = env => async (method, path, body, once) => {
  if (!env.STRIPE_KEY) throw new Error('Payments aren’t set up yet.')
  const q = body ? form(body) : null
  const r = await fetch(`${env.STRIPE_API || 'https://api.stripe.com'}/v1/${path}${q && method === 'GET' ? '?' + q : ''}`, { method, headers: { Authorization: `Bearer ${env.STRIPE_KEY}`, 'Stripe-Version': VERSION, ...(once ? { 'Idempotency-Key': once } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: method === 'POST' ? q ?? '' : undefined })
  const j = await r.json().catch(() => null)
  if (!r.ok) { const e = new Error(j?.error?.message || `Stripe answered ${r.status}`); e.stripe = j?.error; e.status = r.status; throw e }
  return j
}

/** Stripe signs what it sends. Without a matching, recent signature we don't look at it. */
export async function signed(raw, header, secret, now = Date.now()) {
  const parts = String(header || '').split(',').map(x => x.split('=')), t = parts.find(p => p[0] === 't')?.[1], sigs = parts.filter(p => p[0] === 'v1').map(p => p[1])
  if (!secret || !t || !sigs.length || Math.abs(now / 1000 - Number(t)) > 300) return false
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mine = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${raw}`)))].map(b => b.toString(16).padStart(2, '0')).join('')
  return sigs.some(s => { if (s.length !== mine.length) return false; let d = 0; for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ mine.charCodeAt(i); return d === 0 })
}

/** Our words for how Stripe says a plan stands. */
export const standing = s => {
  const ends = s.items?.data?.map(i => i.current_period_end).filter(Boolean) ?? [], paid = Math.max(0, ...ends, s.current_period_end || 0)
  const state = s.status === 'active' || s.status === 'trialing' ? 'active' : s.status === 'past_due' || s.status === 'unpaid' ? 'late' : s.status === 'incomplete' ? 'none' : 'ended'
  return { state, paid: paid ? new Date(paid * 1000).toISOString() : null, stops: state === 'active' && !!(s.cancel_at_period_end || s.cancel_at) }
}

export function pay({ env, rpc, json, fail, who }) {
  const S = stripe(env), db = (name, args) => rpc(name, { secret: env.WORKER_SECRET, ...args })
  const RUNNING = ['active', 'trialing', 'past_due', 'unpaid', 'incomplete']
  /** Ask Stripe about a customer and write down what it says. */
  async function sync(customer) {
    const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
    const best = data.find(s => ['active', 'trialing'].includes(s.status)) ?? data.find(s => ['past_due', 'unpaid'].includes(s.status)) ?? data.find(s => s.status === 'incomplete') ?? data[0]
    if (!best) return 'none'
    const st = standing(best); await db('pay_sync', { c: customer, s: best.id, state: st.state, paid: st.paid, stops: st.stops }); return st.state
  }
  const stopNow = async customer => { const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 }); for (const s of data) if (RUNNING.includes(s.status)) await S('DELETE', `subscriptions/${s.id}`); return sync(customer) }
  const owner = async me => { if (!(await rpc('is_admin', {}, me.token))) throw Object.assign(new Error('Only the app owner can do that.'), { code: 403 }) }

  return async (req, url) => {
    const p = url.pathname, body = async () => await req.json().catch(() => ({})) ?? {}

    if (p === '/stripe' && req.method === 'POST') {
      const raw = await req.text(), { stripe_hook } = await db('pay_config', {})
      if (!(await signed(raw, req.headers.get('Stripe-Signature'), stripe_hook))) return fail('Bad signature', 400)
      const e = JSON.parse(raw), o = e.data?.object ?? {}
      let customer = typeof o.customer === 'string' ? o.customer : o.customer?.id
      if (e.type === 'charge.dispute.created' && !customer && o.charge) customer = (await S('GET', `charges/${typeof o.charge === 'string' ? o.charge : o.charge.id}`)).customer
      if (!customer) return json({ ok: true, skipped: true })
      // money given back in full, or taken back by the bank: the plan stops
      if (e.type === 'charge.dispute.created' || (e.type === 'charge.refunded' && o.refunded)) await stopNow(customer)
      else await sync(customer)
      return json({ ok: true })
    }

    if (p === '/plus/open' && req.method === 'POST') {
      const { pass } = await body(), [w] = await db('pay_enter', { pass: String(pass || '') }), c = await db('pay_config', {})
      if ((c.plus_on !== 'yes' && w.plan !== 'late') || !c.stripe_price) return fail('EditApp Plus isn’t for sale right now.', 409)
      let customer = w.customer
      if (!customer) { const made = await S('POST', 'customers', { email: w.email }, `cus-${w.person}`); customer = await db('pay_customer', { p: w.person, c: made.id }) }
      const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
      const have = data.find(s => ['active', 'trialing', 'past_due', 'unpaid'].includes(s.status))
      if (have && ['active', 'trialing'].includes(have.status)) { await sync(customer); return json({ mode: 'have', email: w.email }) }
      // a card that stopped working is replaced here too, on the same page
      const back = `${SITE}/plus/?done={CHECKOUT_SESSION_ID}`
      const s = have
        ? await S('POST', 'setup_intents', { customer, usage: 'off_session' })
        : await S('POST', 'checkout/sessions', { mode: 'subscription', ui_mode: 'elements', customer, line_items: [{ price: c.stripe_price, quantity: 1 }], return_url: back, integration_identifier: 'editapp_plus_rmxdjyfb' })
      return json({ mode: have ? 'card' : 'pay', secret: s.client_secret, pk: c.stripe_pk, email: w.email, amount: Number(c.plus_cents), credits: Number(c.plus_credits) })
    }

    if (p === '/plus/done' && req.method === 'POST') {
      const { session, card } = await body()
      if (card) {
        if (!/^seti_[A-Za-z0-9]{10,100}$/.test(card)) return fail('That isn’t a payment.', 400)
        const si = await S('GET', `setup_intents/${card}`); if (si.status !== 'succeeded') return json({ state: 'open' })
        const customer = typeof si.customer === 'string' ? si.customer : si.customer?.id; await useCard(customer, si); return json({ state: await sync(customer), card: true })
      }
      if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(session || '')) return fail('That isn’t a payment.', 400)
      const s = await S('GET', `checkout/sessions/${session}`); if (s.status !== 'complete') return json({ state: s.status === 'expired' ? 'expired' : 'open' })
      return json({ state: await sync(typeof s.customer === 'string' ? s.customer : s.customer?.id) })
    }

    const me = await who(req)
    if (!me) return fail('Sign in first.', 401)
    const mine = async () => { const [w] = await db('pay_who', { p: me.id }); if (!w?.sub) throw new Error('You don’t have EditApp Plus.'); return w }

    if (p === '/plus/start' && req.method === 'POST') { const { plus_on } = await db('pay_config', {}); if (plus_on !== 'yes' && (await db('pay_who', { p: me.id }))[0]?.plan !== 'late') return fail('EditApp Plus isn’t for sale right now.', 409); return json({ url: `${SITE}/plus/#${await db('pay_pass', { p: me.id })}` }) }
    if ((p === '/plus/cancel' || p === '/plus/keep') && req.method === 'POST') { const w = await mine(); await S('POST', `subscriptions/${w.sub}`, { cancel_at_period_end: p === '/plus/cancel' }); return json({ state: await sync(w.customer) }) }
    if (p === '/plus/end' && req.method === 'POST') { const [w] = await db('pay_who', { p: me.id }); return json({ state: w ? await stopNow(w.customer) : 'none' }) }

    if (p === '/plus/setup') {
      await owner(me)
      const c = await db('pay_config', {}), tell = async () => {
        const n = await db('pay_config', {}), o = { key: !!env.STRIPE_KEY, on: n.plus_on === 'yes', cents: Number(n.plus_cents || 0), credits: Number(n.plus_credits || 30), pk: n.stripe_pk || '', live: /_live_/.test(env.STRIPE_KEY || ''), ready: null }
        // a restricted key may not be allowed to look; then we just don't say
        if (o.key) try { o.ready = !!(await S('GET', 'account')).charges_enabled } catch {}
        return json(o)
      }
      if (req.method === 'GET') return tell()
      const b = await body(), next = {}
      if (b.on === false) { await db('pay_config', { change: { plus_on: 'no' } }); return tell() }
      const cents = Math.round(Number(b.cents)), credits = Math.round(Number(b.credits)), pk = String(b.pk || '').trim()
      if (!(cents >= 100 && cents <= 10000)) return fail('The price has to be between $1 and $100.')
      if (!(credits >= 31 && credits <= 1000)) return fail('Plus has to give between 31 and 1000 credits a day.')
      if (!/^pk_(live|test)_[A-Za-z0-9]{10,}$/.test(pk)) return fail('That isn’t a publishable key. It starts with pk_. Never paste the secret one here.')
      if (/_live_/.test(pk) !== /_live_/.test(env.STRIPE_KEY || '')) return fail('One key is live and the other is a test key. They have to match.')
      let product = c.stripe_product; if (!product) next.stripe_product = product = (await S('POST', 'products', { name: 'EditApp Plus', description: 'More AI credits every day, and it keeps EditApp free for everyone.' })).id
      if (!c.stripe_price || Number(c.plus_cents) !== cents) { const pr = await S('POST', 'prices', { product, currency: 'usd', unit_amount: cents, recurring: { interval: 'month' } }); next.stripe_price = pr.id; if (c.stripe_price) await S('POST', `prices/${c.stripe_price}`, { active: false }).catch(() => {}) }
      if (!c.stripe_hook) { const h = await S('POST', 'webhook_endpoints', { url: `${url.origin}/stripe`, enabled_events: EVENTS, api_version: VERSION, description: 'EditApp Plus' }); next.stripe_hook = h.secret; next.stripe_hook_id = h.id }
      await db('pay_config', { change: { ...next, stripe_pk: pk, plus_cents: String(cents), plus_credits: String(credits), plus_on: 'yes' } })
      return tell()
    }
    return fail('Not found', 404)
  }

  /** Put a new card on the plan and try the missed payment again. */
  async function useCard(customer, si) {
    const pm = typeof si?.payment_method === 'string' ? si.payment_method : si?.payment_method?.id; if (!pm) return
    await S('POST', `customers/${customer}`, { invoice_settings: { default_payment_method: pm } })
    const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
    for (const s of data) if (['active', 'trialing', 'past_due', 'unpaid'].includes(s.status)) {
      await S('POST', `subscriptions/${s.id}`, { default_payment_method: pm })
      const inv = typeof s.latest_invoice === 'string' ? s.latest_invoice : s.latest_invoice?.id
      if (inv && s.status !== 'active') await S('POST', `invoices/${inv}/pay`, { payment_method: pm }).catch(() => {})
    }
  }
}
