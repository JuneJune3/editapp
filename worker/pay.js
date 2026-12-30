/**
 * EditApp Plus, and one-time tips. People pay on our own page (editapp.pages.dev/plus/); the card box in it is
 * Stripe's, so card numbers never touch us. Stripe is the truth: whatever happens, we ask it and write that down.
 *   POST /plus/start    { tip? } signed in → { url }        opens the payment page, already knowing who you are
 *   POST /plus/open     { pass, every?, tip? } → { secret, pk, email, amount, mode, every }   every is week, month or year; tip is an amount in cents
 *   POST /plus/done     { session | card } → { state }      the page asks this after paying
 *   POST /plus/cancel, /plus/keep         stop when what's paid for runs out, or change your mind
 *   POST /plus/end                        stop right now (used when an account is deleted)
 *   GET|POST /plus/setup                  the app owner turns Plus or tips on: makes the product, prices, discount and webhook
 *   POST /stripe                          Stripe tells us something changed
 * Needs one encrypted Cloudflare setting, STRIPE_KEY: a restricted key, never in this file.
 */
const SITE = 'https://editapp.pages.dev',
  VERSION = '2026-09-30.endive'
const EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'charge.refunded',
  'charge.dispute.created',
]

/** The plans: how Stripe counts them, and where their price and Stripe's id for it are kept. */
const PLANS = {
  week: ['plus_week_cents', 'stripe_price_week'],
  month: ['plus_cents', 'stripe_price'],
  year: ['plus_year_cents', 'stripe_price_year'],
}
/** The smallest and largest tip, in cents. */
const TIP = [200, 50000]
const idOf = x => (typeof x === 'string' ? x : x?.id)

/** Stripe takes nested form fields: { a: { b: 1 }, c: [2] } → a[b]=1&c[0]=2 */
export const form = (o, at = '', out = new URLSearchParams()) => {
  for (const [k, v] of Object.entries(o)) {
    const n = at ? `${at}[${k}]` : k
    if (v === undefined || v === null) continue
    if (typeof v === 'object') form(v, n, out)
    else out.append(n, String(v))
  }
  return out
}
export const stripe = env => async (method, path, body, once) => {
  if (!env.STRIPE_KEY) throw new Error('Payments aren’t set up yet.')
  const q = body ? form(body) : null
  const r = await fetch(`${env.STRIPE_API || 'https://api.stripe.com'}/v1/${path}${q && method === 'GET' ? '?' + q : ''}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_KEY}`,
      'Stripe-Version': VERSION,
      ...(once ? { 'Idempotency-Key': once } : {}),
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: method === 'POST' ? (q ?? '') : undefined,
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    const e = new Error(j?.error?.message || `Stripe answered ${r.status}`)
    e.stripe = j?.error
    e.status = r.status
    throw e
  }
  return j
}

/** Stripe signs what it sends. Without a matching, recent signature we don't look at it. */
export async function signed(raw, header, secret, now = Date.now()) {
  const parts = String(header || '')
      .split(',')
      .map(x => x.split('=')),
    t = parts.find(p => p[0] === 't')?.[1],
    sigs = parts.filter(p => p[0] === 'v1').map(p => p[1])
  if (!secret || !t || !sigs.length || Math.abs(now / 1000 - Number(t)) > 300) return false
  const enc = new TextEncoder(),
    key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mine = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${raw}`)))]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
  return sigs.some(s => {
    if (s.length !== mine.length) return false
    let d = 0
    for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ mine.charCodeAt(i)
    return d === 0
  })
}

/** Our words for how Stripe says a plan stands. */
export const standing = s => {
  const ends = s.items?.data?.map(i => i.current_period_end).filter(Boolean) ?? [],
    paid = Math.max(0, ...ends, s.current_period_end || 0)
  const state =
    s.status === 'active' || s.status === 'trialing'
      ? 'active'
      : s.status === 'past_due' || s.status === 'unpaid'
        ? 'late'
        : s.status === 'incomplete'
          ? 'none'
          : 'ended'
  const per = s.items?.data?.[0]?.price?.recurring?.interval
  return {
    state,
    paid: paid ? new Date(paid * 1000).toISOString() : null,
    stops: state === 'active' && !!(s.cancel_at_period_end || s.cancel_at),
    per: per in PLANS ? per : null,
  }
}

export function pay({ env, rpc, json, fail, who }) {
  const S = stripe(env),
    db = (name, args) => rpc(name, { secret: env.WORKER_SECRET, ...args })
  const RUNNING = ['active', 'trialing', 'past_due', 'unpaid', 'incomplete']
  /** Ask Stripe about a customer and write down what it says. */
  async function sync(customer) {
    const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
    const best =
      data.find(s => ['active', 'trialing'].includes(s.status)) ??
      data.find(s => ['past_due', 'unpaid'].includes(s.status)) ??
      data.find(s => s.status === 'incomplete') ??
      data[0]
    if (!best) return 'none'
    const st = standing(best)
    await db('pay_sync', { c: customer, s: best.id, state: st.state, paid: st.paid, stops: st.stops, per: st.per })
    return st.state
  }
  const stopNow = async customer => {
    const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
    for (const s of data) if (RUNNING.includes(s.status)) await S('DELETE', `subscriptions/${s.id}`)
    return sync(customer)
  }
  /** The thank-you discount on a plan that's already running: on once someone gave enough, off if that went back. */
  async function thank(customer, total) {
    const c = await db('pay_config', {}),
      due = total >= Number(c.tips_from) && !!c.stripe_coupon
    const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
    for (const s of data)
      if (['active', 'trialing', 'past_due', 'unpaid'].includes(s.status)) {
        const has = !!s.discounts?.length
        if (has !== due) await S('POST', `subscriptions/${s.id}`, { discounts: due ? [{ coupon: c.stripe_coupon }] : '' })
      }
  }
  /** What a missed payment costs: this plan's own price, less the thank-you discount if it has one. */
  const owed = (s, c) =>
    Math.round((s.items?.data?.[0]?.price?.unit_amount ?? Number(c.plus_cents)) * (s.discounts?.length ? 1 - Number(c.tips_off) / 100 : 1))
  /** Write a paid tip down. Asked by the page and told by Stripe, so it has to be safe to do twice. */
  async function take(s, gentle) {
    if (s.metadata?.kind !== 'tip' || s.payment_status !== 'paid') return null
    const customer = idOf(s.customer),
      [t] = await db('pay_tip', { c: customer, s: s.id, amount: s.amount_subtotal, pi: idOf(s.payment_intent) })
    // the money is in either way: a discount that didn't stick is tried again when Stripe tells us
    if (t)
      await thank(customer, t.total).catch(e => {
        if (!gentle) throw e
      })
    return t ?? null
  }
  const owner = async me => {
    if (!(await rpc('is_admin', {}, me.token))) throw Object.assign(new Error('Only the app owner can do that.'), { code: 403 })
  }

  return async (req, url) => {
    const p = url.pathname,
      body = async () => (await req.json().catch(() => ({}))) ?? {}

    if (p === '/stripe' && req.method === 'POST') {
      const raw = await req.text(),
        { stripe_hook } = await db('pay_config', {})
      if (!(await signed(raw, req.headers.get('Stripe-Signature'), stripe_hook))) return fail('Bad signature', 400)
      const e = JSON.parse(raw),
        o = e.data?.object ?? {}
      const isTip = e.type.startsWith('checkout.session.') && o.mode === 'payment'
      if (isTip) {
        if (o.metadata?.kind === 'tip') await take(await S('GET', `checkout/sessions/${o.id}`))
        return json({ ok: true })
      }
      const wentBack = e.type === 'charge.dispute.created' || (e.type === 'charge.refunded' && o.refunded)
      // a tip that goes back takes its thank-yous with it, and leaves Plus alone
      if (wentBack && o.payment_intent) {
        const [t] = await db('pay_untip', { pi: idOf(o.payment_intent) })
        if (t) {
          await thank(t.customer, t.total)
          return json({ ok: true })
        }
      }
      let customer = idOf(o.customer)
      if (e.type === 'charge.dispute.created' && !customer && o.charge)
        customer = idOf((await S('GET', `charges/${idOf(o.charge)}`)).customer)
      if (!customer) return json({ ok: true, skipped: true })
      // money given back in full, or taken back by the bank: the plan stops
      if (wentBack) await stopNow(customer)
      else await sync(customer)
      return json({ ok: true })
    }

    if (p === '/plus/open' && req.method === 'POST') {
      const { pass, tip, every = 'month' } = await body(),
        [w] = await db('pay_enter', { pass: String(pass || '') }),
        c = await db('pay_config', {})
      const payer = async () => {
        if (w.customer) return w.customer
        const made = await S('POST', 'customers', { email: w.email }, `cus-${w.person}`)
        return db('pay_customer', { p: w.person, c: made.id })
      }
      const back = `${SITE}/plus/?done={CHECKOUT_SESSION_ID}`
      if (tip !== undefined) {
        if (c.tips_on !== 'yes') return fail('Tips are off right now. Thank you for wanting to help!', 409)
        const cents = Number(tip)
        if (!Number.isInteger(cents) || cents < TIP[0] || cents > TIP[1])
          return fail(`Pick an amount between $${TIP[0] / 100} and $${TIP[1] / 100}.`)
        const s = await S('POST', 'checkout/sessions', {
          mode: 'payment',
          ui_mode: 'elements',
          customer: await payer(),
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'usd',
                unit_amount: cents,
                product_data: { name: 'Support EditApp', description: 'A one-time tip, with thank-yous in the app' },
              },
            },
          ],
          metadata: { kind: 'tip' },
          payment_intent_data: { description: 'Support EditApp', metadata: { kind: 'tip' } },
          return_url: back,
          integration_identifier: 'editapp_tip_qhvwzkoe',
        })
        return json({
          mode: 'tip',
          secret: s.client_secret,
          pk: c.stripe_pk,
          email: w.email,
          amount: cents,
          credits: Math.floor((cents * Number(c.tips_credits)) / 100),
        })
      }
      if (!Object.hasOwn(PLANS, every)) return fail('That isn’t one of the plans.')
      const [centsAt, priceAt] = PLANS[every]
      if (c.plus_on !== 'yes' && w.plan !== 'late') return fail('EditApp Plus isn’t for sale right now.', 409)
      if (w.plan !== 'late' && !(Number(c[centsAt]) > 0 && c[priceAt]))
        return fail('That plan isn’t for sale right now. Pick another one in EditApp.', 409)
      const customer = await payer(),
        off = w.tipped >= Number(c.tips_from) && c.stripe_coupon ? Number(c.tips_off) : 0
      const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
      const have = data.find(s => ['active', 'trialing', 'past_due', 'unpaid'].includes(s.status))
      if (have && ['active', 'trialing'].includes(have.status)) {
        await sync(customer)
        return json({ mode: 'have', email: w.email })
      }
      // a card that stopped working is replaced here too, on the same page
      const s = have
        ? await S('POST', 'setup_intents', { customer, usage: 'off_session' })
        : await S('POST', 'checkout/sessions', {
            mode: 'subscription',
            ui_mode: 'elements',
            customer,
            line_items: [{ price: c[priceAt], quantity: 1 }],
            ...(off ? { discounts: [{ coupon: c.stripe_coupon }] } : {}),
            return_url: back,
            integration_identifier: 'editapp_plus_rmxdjyfb',
          })
      return json({
        mode: have ? 'card' : 'pay',
        secret: s.client_secret,
        pk: c.stripe_pk,
        email: w.email,
        amount: have ? owed(have, c) : Number(c[centsAt]),
        every: have ? (standing(have).per ?? 'month') : every,
        credits: Number(c.plus_credits),
        off: have ? 0 : off,
      })
    }

    if (p === '/plus/done' && req.method === 'POST') {
      const { session, card } = await body()
      if (card) {
        if (!/^seti_[A-Za-z0-9]{10,100}$/.test(card)) return fail('That isn’t a payment.', 400)
        const si = await S('GET', `setup_intents/${card}`)
        if (si.status !== 'succeeded') return json({ state: 'open' })
        const customer = typeof si.customer === 'string' ? si.customer : si.customer?.id
        await useCard(customer, si)
        return json({ state: await sync(customer), card: true })
      }
      if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(session || '')) return fail('That isn’t a payment.', 400)
      const s = await S('GET', `checkout/sessions/${session}`)
      if (s.status !== 'complete') return json({ state: s.status === 'expired' ? 'expired' : 'open' })
      if (s.mode === 'payment') {
        const t = await take(s, true)
        return json({ state: t ? 'thanks' : 'wait', ...(t ? { discount: t.total >= Number((await db('pay_config', {})).tips_from) } : {}) })
      }
      return json({ state: await sync(typeof s.customer === 'string' ? s.customer : s.customer?.id) })
    }

    const me = await who(req)
    if (!me) return fail('Sign in first.', 401)
    const mine = async () => {
      const [w] = await db('pay_who', { p: me.id })
      if (!w?.sub) throw new Error('You don’t have EditApp Plus.')
      return w
    }

    if (p === '/plus/start' && req.method === 'POST') {
      const { plus_on, tips_on } = await db('pay_config', {}),
        { tip } = await body()
      if (tip) {
        if (tips_on !== 'yes') return fail('Tips are off right now. Thank you for wanting to help!', 409)
      } else if (plus_on !== 'yes' && (await db('pay_who', { p: me.id }))[0]?.plan !== 'late')
        return fail('EditApp Plus isn’t for sale right now.', 409)
      return json({ url: `${SITE}/plus/#${await db('pay_pass', { p: me.id })}` })
    }
    if ((p === '/plus/cancel' || p === '/plus/keep') && req.method === 'POST') {
      const w = await mine()
      await S('POST', `subscriptions/${w.sub}`, { cancel_at_period_end: p === '/plus/cancel' })
      return json({ state: await sync(w.customer) })
    }
    if (p === '/plus/end' && req.method === 'POST') {
      const [w] = await db('pay_who', { p: me.id })
      return json({ state: w ? await stopNow(w.customer) : 'none' })
    }

    if (p === '/plus/setup') {
      await owner(me)
      const c = await db('pay_config', {}),
        tell = async () => {
          const n = await db('pay_config', {}),
            o = {
              key: !!env.STRIPE_KEY,
              on: n.plus_on === 'yes',
              cents: Number(n.plus_cents || 0),
              week: Number(n.plus_week_cents || 0),
              year: Number(n.plus_year_cents || 0),
              credits: Number(n.plus_credits || 30),
              tips: n.tips_on === 'yes',
              pk: n.stripe_pk || '',
              live: /_live_/.test(env.STRIPE_KEY || ''),
              ready: null,
            }
          // a restricted key may not be allowed to look; then we just don't say
          if (o.key)
            try {
              o.ready = !!(await S('GET', 'account')).charges_enabled
            } catch {}
          return json(o)
        }
      if (req.method === 'GET') return tell()
      const b = await body(),
        next = {}
      if (b.on === false || b.tips === false) {
        await db('pay_config', { change: b.on === false ? { plus_on: 'no' } : { tips_on: 'no' } })
        return tell()
      }
      const cents = Math.round(Number(b.cents)),
        credits = Math.round(Number(b.credits)),
        pk = String(b.pk || '').trim()
      const week = Math.round(Number(b.week) || 0),
        year = Math.round(Number(b.year) || 0)
      if (b.on && !(cents >= 100 && cents <= 10000)) return fail('The price a month has to be between $1 and $100.')
      if (b.on && week && !(week >= 100 && week < cents)) return fail('The price a week has to be at least $1, and less than a month.')
      if (b.on && year && !(year > cents && year <= cents * 12))
        return fail('The price a year has to be more than one month, and no more than twelve.')
      if (b.on && !(credits >= 31 && credits <= 1000)) return fail('Plus has to give between 31 and 1000 credits a day.')
      if (!/^pk_(live|test)_[A-Za-z0-9]{10,}$/.test(pk))
        return fail('That isn’t a publishable key. It starts with pk_. Never paste the secret one here.')
      if (/_live_/.test(pk) !== /_live_/.test(env.STRIPE_KEY || ''))
        return fail('One key is live and the other is a test key. They have to match.')
      if (b.on) {
        let product = c.stripe_product
        if (!product)
          next.stripe_product = product = (
            await S('POST', 'products', {
              name: 'EditApp Plus',
              description: 'Plus effects, transitions and animations, and AI credits every day.',
            })
          ).id
        for (const [interval, amount] of [
          ['week', week],
          ['month', cents],
          ['year', year],
        ]) {
          const [centsAt, priceAt] = PLANS[interval]
          next[centsAt] = String(amount)
          // a price can't be changed in Stripe: a new one is made, and people who already pay keep theirs
          if (amount && (!c[priceAt] || Number(c[centsAt]) !== amount)) {
            next[priceAt] = (await S('POST', 'prices', { product, currency: 'usd', unit_amount: amount, recurring: { interval } })).id
            if (c[priceAt]) await S('POST', `prices/${c[priceAt]}`, { active: false }).catch(() => {})
          }
        }
        Object.assign(next, { plus_credits: String(credits), plus_on: 'yes' })
      }
      if (b.tips) next.tips_on = 'yes'
      if (!c.stripe_coupon)
        next.stripe_coupon = (
          await S('POST', 'coupons', { name: 'Supporter discount', percent_off: Number(c.tips_off), duration: 'forever' })
        ).id
      if (!c.stripe_hook) {
        const h = await S('POST', 'webhook_endpoints', {
          url: `${url.origin}/stripe`,
          enabled_events: EVENTS,
          api_version: VERSION,
          description: 'EditApp',
        })
        next.stripe_hook = h.secret
        next.stripe_hook_id = h.id
      }
      await db('pay_config', { change: { ...next, stripe_pk: pk } })
      return tell()
    }
    return fail('Not found', 404)
  }

  /** Put a new card on the plan and try the missed payment again. */
  async function useCard(customer, si) {
    const pm = typeof si?.payment_method === 'string' ? si.payment_method : si?.payment_method?.id
    if (!pm) return
    await S('POST', `customers/${customer}`, { invoice_settings: { default_payment_method: pm } })
    const { data } = await S('GET', 'subscriptions', { customer, status: 'all', limit: 20 })
    for (const s of data)
      if (['active', 'trialing', 'past_due', 'unpaid'].includes(s.status)) {
        await S('POST', `subscriptions/${s.id}`, { default_payment_method: pm })
        const inv = typeof s.latest_invoice === 'string' ? s.latest_invoice : s.latest_invoice?.id
        if (inv && s.status !== 'active') await S('POST', `invoices/${inv}/pay`, { payment_method: pm }).catch(() => {})
      }
  }
}
