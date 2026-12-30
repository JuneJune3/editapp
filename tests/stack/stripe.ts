/** A small stand-in for Stripe and for our worker, so paying can be tested end to end without money or keys. */
import { createHmac } from 'crypto'
import { createServer } from 'http'
// @ts-expect-error the worker is plain JavaScript
import worker from '../../worker/ai.js'

export async function shopfront(o: { supa: string; secret: string }) {
  let n = 0
  const id = (p: string) => `${p}_test${String(++n).padStart(14, '0')}`,
    now = () => Math.floor(Date.now() / 1000),
    month = 30 * 86400
  const db = {
      customers: new Map<string, any>(),
      subs: new Map<string, any>(),
      sessions: new Map<string, any>(),
      intents: new Map<string, any>(),
      prices: new Map<string, any>(),
      products: new Map<string, any>(),
      hooks: [] as any[],
      coupons: new Map<string, any>(),
    },
    calls: string[] = []
  let declines = false
  /** b[a][c]=1 → { b: { a: { c: '1' } } } */
  const parse = (q: string) => {
    const out: any = {}
    for (const [k, v] of new URLSearchParams(q)) {
      const path = k.replace(/\]/g, '').split('[')
      let at = out
      path.forEach((p, i) => {
        if (i === path.length - 1) at[p] = v
        else at = at[p] ??= {}
      })
    }
    return out
  }
  // only the fields Stripe documents for these calls, so a typo fails here like it would there
  const KNOWN: Record<string, string[]> = {
    customers: ['email', 'invoice_settings'],
    products: ['name', 'description'],
    prices: ['product', 'currency', 'unit_amount', 'recurring', 'active'],
    webhook_endpoints: ['url', 'enabled_events', 'api_version', 'description'],
    'checkout/sessions': [
      'mode',
      'ui_mode',
      'customer',
      'line_items',
      'return_url',
      'integration_identifier',
      'discounts',
      'metadata',
      'payment_intent_data',
    ],
    coupons: ['name', 'percent_off', 'duration'],
    setup_intents: ['customer', 'usage'],
    subscriptions: ['cancel_at_period_end', 'default_payment_method', 'discounts'],
    invoices: ['payment_method'],
  }
  const api = createServer((q, r) => {
    let b = ''
    q.on('data', d => (b += d))
    q.on('end', () => {
      const u = new URL(q.url!, 'http://x'),
        [, , a, i, c] = u.pathname.split('/'),
        kind = a === 'checkout' ? 'checkout/sessions' : a,
        key = a === 'checkout' ? c : i,
        x = parse(b)
      const send = (o: any, s = 200) => {
          r.writeHead(s, { 'content-type': 'application/json' })
          r.end(JSON.stringify(o))
        },
        no = (message: string, s = 400) => send({ error: { type: 'invalid_request_error', message } }, s)
      calls.push(`${q.method} ${u.pathname}`)
      if (q.headers.authorization !== 'Bearer rk_test_local') return no('Invalid API Key', 401)
      if (!q.headers['stripe-version']) return no('no version')
      if (q.method === 'POST') {
        const odd = Object.keys(x).find(k => !KNOWN[kind]?.includes(k))
        if (odd) return no(`Received unknown parameter: ${odd}`)
      }
      if (kind === 'account') return send({ charges_enabled: true })
      if (kind === 'products') {
        const p = { id: id('prod'), ...x }
        db.products.set(p.id, p)
        return send(p)
      }
      if (kind === 'prices') {
        if (key) {
          Object.assign(db.prices.get(key), x)
          return send(db.prices.get(key))
        }
        if (!db.products.has(x.product)) return no('No such product')
        const p = { id: id('price'), ...x, unit_amount: +x.unit_amount }
        db.prices.set(p.id, p)
        return send(p)
      }
      if (kind === 'coupons') {
        const p = { id: id('cpn'), ...x }
        db.coupons.set(p.id, p)
        return send(p)
      }
      if (kind === 'webhook_endpoints') {
        const h = { id: id('we'), secret: 'whsec_local', ...x, enabled_events: Object.values(x.enabled_events) }
        db.hooks.push(h)
        return send(h)
      }
      if (kind === 'customers') {
        if (key) {
          Object.assign(db.customers.get(key), x)
          return send(db.customers.get(key))
        }
        const v = { id: id('cus'), ...x }
        db.customers.set(v.id, v)
        return send(v)
      }
      if (kind === 'subscriptions') {
        if (q.method === 'GET')
          return send({ data: [...db.subs.values()].filter(s => s.customer === u.searchParams.get('customer')).reverse() })
        const s = db.subs.get(key)
        if (!s) return no('No such subscription', 404)
        if (q.method === 'DELETE') {
          s.status = 'canceled'
          return send(s)
        }
        if ('cancel_at_period_end' in x) s.cancel_at_period_end = x.cancel_at_period_end === 'true'
        if (x.default_payment_method) s.default_payment_method = x.default_payment_method
        if ('discounts' in x) {
          if (x.discounts && !db.coupons.has(x.discounts[0]?.coupon)) return no('No such coupon')
          s.discounts = x.discounts ? [id('di')] : []
        }
        return send(s)
      }
      if (kind === 'checkout/sessions') {
        if (q.method === 'GET') return db.sessions.has(key) ? send(db.sessions.get(key)) : no('No such session', 404)
        if (!db.customers.has(x.customer)) return no('No such customer')
        const item = x.line_items?.[0],
          data = item?.price_data
        if (x.mode === 'payment' ? !(+data?.unit_amount > 0 && data.currency && data.product_data?.name) : !db.prices.has(item?.price))
          return no('No such price')
        if (x.discounts && !db.coupons.has(x.discounts[0]?.coupon)) return no('No such coupon')
        const s = {
          amount_subtotal: x.mode === 'payment' ? +data.unit_amount : db.prices.get(item.price).unit_amount,
          metadata: x.metadata ?? {},
          payment_intent: null as string | null,
          off: x.discounts ? +db.coupons.get(x.discounts[0].coupon).percent_off : 0,
          id: 'cs_test_' + id('x').slice(2),
          status: 'open',
          payment_status: 'unpaid',
          mode: x.mode,
          customer: x.customer,
          price: item.price,
          back: x.return_url,
          client_secret: '',
        }
        s.client_secret = s.id + '_secret_abc'
        db.sessions.set(s.id, s)
        return send(s)
      }
      if (kind === 'setup_intents') {
        if (q.method === 'GET') return send(db.intents.get(key))
        const s = {
          id: 'seti_test' + String(++n).padStart(14, '0'),
          status: 'requires_payment_method',
          customer: x.customer,
          client_secret: '',
        }
        s.client_secret = s.id + '_secret_abc'
        db.intents.set(s.id, s)
        return send(s)
      }
      if (kind === 'invoices') {
        if (declines) return no('Your card was declined.', 402)
        for (const s of db.subs.values()) if (s.latest_invoice === key) s.status = 'active'
        return send({ id: key, status: 'paid' })
      }
      no('no such thing ' + u.pathname, 404)
    })
  })
  await new Promise<void>(r => api.listen(0, r))
  const STRIPE_API = `http://127.0.0.1:${(api.address() as any).port}`
  const env: any = { SUPA_URL: o.supa, WORKER_SECRET: o.secret, STRIPE_API, STRIPE_KEY: 'rk_test_local' }
  const call = (url: string, init?: RequestInit) => worker.fetch(new Request(url, init), env) as Promise<Response>,
    HOME = 'https://editapp-ai.junejuneeditz.workers.dev'
  /** Tell the worker something happened, signed like Stripe signs it. */
  const event = async (type: string, object: any, how: { sig?: string; at?: number } = {}) => {
    const raw = JSON.stringify({ id: id('evt'), type, data: { object } }),
      t = how.at ?? now(),
      sig = how.sig ?? createHmac('sha256', 'whsec_local').update(`${t}.${raw}`).digest('hex')
    return call(`${HOME}/stripe`, { method: 'POST', headers: { 'Stripe-Signature': `t=${t},v1=${sig}` }, body: raw })
  }
  const bought = (session: string) => {
    const s = db.sessions.get(session)
    if (s.mode === 'payment') {
      s.status = 'complete'
      s.payment_status = 'paid'
      s.payment_intent = id('pi')
      return s
    }
    const v = {
      discounts: s.off ? [id('di')] : [],
      id: id('sub'),
      customer: s.customer,
      status: 'active',
      cancel_at_period_end: false,
      latest_invoice: id('in'),
      items: {
        data: [
          {
            price: { id: s.price, unit_amount: s.amount_subtotal, recurring: db.prices.get(s.price)?.recurring },
            current_period_end:
              now() + (({ week: 7, year: 365 } as Record<string, number>)[db.prices.get(s.price)?.recurring?.interval] ?? 30) * 86400,
          },
        ],
      },
    }
    db.subs.set(v.id, v)
    s.status = 'complete'
    s.payment_status = 'paid'
    return v
  }
  return {
    db,
    calls,
    env,
    call,
    event,
    bought,
    HOME,
    month,
    now,
    decline: (v: boolean) => {
      declines = v
    },
    close: () =>
      new Promise(r => {
        api.closeAllConnections()
        api.close(r)
      }),
  }
}

/** What js.stripe.com would give the page, cut down to what the page uses. The card box is a plain button here. */
export const STRIPE_JS = `window.Stripe = pk => { if (!/^pk_test_/.test(pk)) throw new Error('bad key'); window.pk = pk
  const box = () => ({ mount: at => { document.querySelector(at).textContent = 'Card box' } })
  const go = u => { location.href = u }
  return {
    initCheckoutElementsSdk: ({ clientSecret }) => { let on = () => {}; const s = { canConfirm: true, total: { total: { amount: window.due || '$5.50' } } }; return { on: (_, f) => { on = f }, createPaymentElement: box, loadActions: async () => ({ type: 'success', actions: { getSession: () => s, confirm: async () => { if (window.declined) return { type: 'error', error: { message: 'Your card was declined.' } }; const id = clientSecret.split('_secret_')[0]; await fetch('https://api.stripe.com/pay/' + id, { method: 'POST' }); go('/plus/?done=' + id); return { type: 'success' } } } }) } },
    elements: () => ({ create: box }),
    confirmSetup: async ({ confirmParams }) => { await fetch('https://api.stripe.com/card/' + window.seti, { method: 'POST' }); go(confirmParams.return_url + '?setup_intent=' + window.seti + '&redirect_status=succeeded'); return {} } } }`
