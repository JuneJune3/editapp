// EditApp Plus from end to end: the owner turns it on, someone pays on our page, it renews, fails, is fixed, cancelled, refunded, and ends with the account.
import { readFileSync } from 'fs'
import { join } from 'path'
import { checker, lab } from './stack/lab'
import { shopfront, STRIPE_JS } from './stack/stripe'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
const secret = (await sql(`select v from private.config where k = 'worker_secret'`))[0].v,
  S = await shopfront({ supa: L.back.url, secret })
const CSP = /\/plus\/\*\n[^\n]*\n\s*Content-Security-Policy: (.+)/.exec(readFileSync('site/_headers', 'utf8'))![1]
const TYPES: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png' }
/** The internet, as far as these devices can tell. */
const net = async (d: any) => {
  await d.cx.route(S.HOME + '/**', async (r: any) => {
    const q = r.request()
    if (q.method() === 'OPTIONS')
      return r.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-allow-methods': '*',
        },
      })
    const a = await S.call(q.url(), {
      method: q.method(),
      headers: q.headers(),
      body: q.method() === 'GET' ? undefined : (q.postData() ?? ''),
    })
    await r.fulfill({ status: a.status, headers: Object.fromEntries(a.headers), body: await a.text() })
  })
  await d.cx.route('https://editapp.pages.dev/**', async (r: any) => {
    const p = new URL(r.request().url()).pathname
    if (p.startsWith('/app')) return r.fulfill({ body: 'the app' })
    const f = join('site', p.endsWith('/') ? p + 'index.html' : p)
    await r.fulfill({
      body: readFileSync(f),
      headers: {
        'content-type': TYPES[f.split('.').pop()!] ?? 'text/plain',
        ...(p.startsWith('/plus') ? { 'content-security-policy': CSP } : {}),
      },
    })
  })
  await d.cx.route('https://js.stripe.com/**', (r: any) => r.fulfill({ contentType: 'text/javascript', body: STRIPE_JS }))
  await d.cx.route('https://api.stripe.com/**', async (r: any) => {
    const [, what, id] = new URL(r.request().url()).pathname.split('/')
    if (what === 'pay') S.bought(id)
    else Object.assign(S.db.intents.get(id), { status: 'succeeded', payment_method: 'pm_new' })
    await r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
  })
}
const plan = async (id: string) => (await sql('select * from public.plus where person = $1', [id]))[0],
  credits = async (id: string) => (await sql('select daily from public.credits where person = $1', [id]))[0]?.daily
const you = async (d: any) => {
  await d.page.keyboard.press('Escape')
  await d.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  await d.page.waitForSelector('.ac-ways')
  await d.page.waitForTimeout(500)
}
const sync = async (id: string) =>
  S.event('customer.subscription.updated', [...S.db.subs.values()].find(s => s.customer === id) ?? { customer: id })
try {
  await sql(`update private.config set v = '0' where k = 'plus_trial_days'`) /* the free trial has a test of its own */
  const a = await L.device('June'),
    b = await L.device('Kai', { phone: true })
  await net(a)
  await net(b)
  const aid = await a.signIn('June Lee', 'junejuneeditz@gmail.com'),
    bid = await b.signIn('Kai')
  await you(b)
  ok('nobody sees Plus before it’s for sale', !(await b.page.locator('.ac-plus').count()))
  const early = await b.use('account/plus.ts', m =>
    m.getPlus().then(
      () => 'opened',
      (e: Error) => e.message,
    ),
  )
  ok('or can buy it', /isn’t for sale/.test(early), early)
  // ---- the owner turns it on ----
  await a.page.evaluate(`import('/src/community/Inbox.tsx').then(m => m.openInbox())`)
  await a.page.click('.tp-tabs button:has-text("Payments")')
  await a.page.waitForSelector('.ch-two')
  await a.page.fill('.ch-f input >> nth=0', 'sk_live_oops')
  await a.page.click('.pay-plus .pri')
  ok(
    'a secret key is refused in the app',
    await a.until(`document.querySelector('.ac-err')?.textContent.includes('Never paste the secret')`),
  )
  await a.page.fill('.ch-f input >> nth=0', 'pk_test_1234567890')
  await a.page.fill('.pay-plus label:has-text("Price a month") input', '5.50')
  await a.shot('plus-owner')
  await a.page.click('.pay-plus .pri')
  ok(
    'the owner puts Plus on sale',
    await a.until(
      `document.querySelector('.pay-plus .c-note')?.textContent.includes('For sale: $2.99 a week, $5.50 a month, $49.99 a year.')`,
    ),
  )
  ok(
    'Stripe gets a product, three prices and our address',
    S.db.products.size === 1 &&
      [...S.db.prices.values()].map(p => `${p.recurring.interval} ${p.unit_amount}`).join() === 'week 299,month 550,year 4999' &&
      S.db.hooks[0].url === S.HOME + '/stripe' &&
      S.db.hooks[0].enabled_events.length === 10,
  )
  ok('it says when it’s only a test', (await a.page.textContent('.pay-plus .c-note'))!.includes('no real money'))
  const kai = await b.use('account/plus.ts', m =>
    m.shop({ on: false }).then(
      () => 'let in',
      (e: Error) => e.message,
    ),
  )
  ok('nobody else can change that', /Only the app owner/.test(kai), kai)
  await a.page.keyboard.press('Escape')
  // ---- someone buys it ----
  await you(b)
  await b.page.waitForSelector('.ac-plus')
  await b.page.locator('.ac-plus').scrollIntoViewIfNeeded()
  await b.shot('plus-offer-m')
  const [p] = await Promise.all([b.cx.waitForEvent('page'), b.page.tap('.ac-plus .pri')])
  const seen: string[] = []
  p.on('console', m => {
    if (m.type() === 'error') seen.push(m.text())
  })
  p.on('pageerror', e => seen.push(e.message))
  await p.waitForSelector('#form:not([hidden])')
  await p.waitForTimeout(300)
  await p.screenshot({ path: '/tmp/shots/plus-pay-m.png', fullPage: true })
  const txt = (await p.textContent('main'))!
  ok('our own page asks for the card', p.url().startsWith('https://editapp.pages.dev/plus/') && /\$5\.50 a month/.test(txt))
  ok(
    'and says who, how much, how often and how to stop',
    /kai@test\.invalid/.test(txt) &&
      /every month until you cancel/.test(txt) &&
      /Cancel any time/.test(txt) &&
      /100 every day/.test(txt) &&
      /Stripe/.test(txt),
    txt,
  )
  await p.evaluate('window.declined = true')
  await p.click('#pay')
  await p.waitForSelector('.wrong:not(:empty)')
  ok(
    'a declined card says so and lets you try again',
    (await p.textContent('.wrong')) === 'Your card was declined.' && (await p.isEnabled('#pay')),
  )
  await p.evaluate('window.declined = false')
  await p.click('#pay')
  await p.waitForSelector('h1:text-is("You have EditApp Plus")')
  await p.waitForTimeout(200)
  await p.screenshot({ path: '/tmp/shots/plus-done-m.png' })
  ok('paying turns it on', (await plan(bid)).status === 'active' && !(await plan(bid)).ending)
  ok('the page leaves nothing in its address', p.url() === 'https://editapp.pages.dev/plus/', p.url())
  ok('the payment page runs under its own strict rules', !seen.length, seen)
  ok('today’s credits go up right away', (await credits(bid)) === 100, await credits(bid))
  await sync([...S.db.customers.keys()][0])
  ok('hearing it again changes nothing', (await credits(bid)) === 100, await credits(bid))
  await p.close()
  await you(b)
  ok('the app shows it', await b.until(`document.querySelector('.ac-plus b')?.textContent === 'On'`))
  await b.page.locator('.ac-plus').scrollIntoViewIfNeeded()
  await b.shot('plus-on-m')
  const cus = [...S.db.customers.keys()][0],
    sub = [...S.db.subs.values()][0]
  const twice = await b.use('account/plus.ts', m => m.usePlus.getState().plan.status)
  ok('and offers no second plan', twice === 'active' && !(await b.page.locator('.ac-plus >> text=Get Plus').count()))
  // ---- changing your mind ----
  await b.page.tap('.ac-plus button:has-text("Cancel Plus")')
  await b.page.waitForSelector('.ac-sure')
  await b.shot('plus-sure-m')
  await b.page.tap('.ac-sure .pri')
  ok('cancelling is two taps, in the app', await b.until(`document.querySelector('.ac-plus p')?.textContent.startsWith('Cancelled')`))
  ok('you keep the month you paid for', (await plan(bid)).status === 'active' && (await plan(bid)).ending && sub.cancel_at_period_end)
  await b.page.tap('.ac-plus button:has-text("Keep Plus")')
  ok(
    'and can change your mind',
    (await b.until(`document.querySelector('.ac-plus p')?.textContent.includes('Renews')`)) && !sub.cancel_at_period_end,
  )
  // ---- the months go by ----
  sub.items.data[0].current_period_end += S.month
  await S.event('invoice.paid', { customer: cus })
  ok('a renewal moves the date', new Date((await plan(bid)).until).getTime() / 1000 === sub.items.data[0].current_period_end)
  const forged = await S.event('invoice.paid', { customer: cus }, { sig: 'a'.repeat(64) }),
    old = await S.event('invoice.paid', { customer: cus }, { at: S.now() - 900 })
  ok('messages that aren’t from Stripe are ignored', forged.status === 400 && old.status === 400)
  sub.status = 'past_due'
  await S.event('invoice.payment_failed', { customer: cus })
  ok('a failed payment pauses it', (await plan(bid)).status === 'late')
  await sql(`update public.credits set day = day - 1 where person = $1`, [bid])
  await L.back.asPerson(bid, c => c.query('select * from public.my_credits()'))
  ok('and tomorrow there are no daily credits, because the AI comes with Plus', (await credits(bid)) === 0, await credits(bid))
  await you(b)
  await b.page.waitForSelector('.ac-plus button:has-text("Update card")')
  await b.page.locator('.ac-plus').scrollIntoViewIfNeeded()
  await b.shot('plus-late-m')
  const [c] = await Promise.all([b.cx.waitForEvent('page'), b.page.tap('.ac-plus button:has-text("Update card")')])
  await c.waitForSelector('#form:not([hidden])')
  await c.screenshot({ path: '/tmp/shots/plus-card-m.png' })
  await c.evaluate(`window.seti = ${JSON.stringify([...S.db.intents.keys()].pop())}`)
  await c.click('#pay')
  await c.waitForSelector('h1:text-is("Your new card works")')
  ok(
    'a new card brings it back',
    (await plan(bid)).status === 'active' &&
      sub.default_payment_method === 'pm_new' &&
      S.db.customers.get(cus).invoice_settings.default_payment_method === 'pm_new',
  )
  await c.close()
  ok(
    'taking it off sale keeps it for those who have it',
    (await a.use('account/plus.ts', m => m.shop({ on: false }).then((s: any) => !s.on))) && (await plan(bid)).status === 'active',
  )
  await a.use('account/plus.ts', m => m.shop({ on: true, pk: 'pk_test_1234567890', cents: 700, week: 299, credits: 100 }))
  ok(
    'a new price is a new price, the old one is closed, the rest stay',
    S.db.prices.size === 4 &&
      [...S.db.prices.values()].map(p => p.active ?? 'true').join() === 'true,false,true,true' &&
      S.db.hooks.length === 1,
  )
  // ---- money back ----
  await S.event('charge.refunded', { customer: cus, refunded: false })
  ok('a partial refund keeps it', (await plan(bid)).status === 'active')
  await S.event('charge.refunded', { customer: cus, refunded: true })
  ok('a full refund ends it, and stops the charges', (await plan(bid)).status === 'ended' && sub.status === 'canceled')
  // ---- what people can't do ----
  const no = async (n: string, id: string | null, q: string, v: unknown[] = []) => {
    const r = await L.back
      .asPerson(id, x => x.query(q, v), false)
      .then(
        r => (r.rowCount ? 'allowed' : 'nothing'),
        () => 'refused',
      )
    ok('can’t ' + n, r !== 'allowed', r)
  }
  await no(
    'give themselves Plus',
    bid,
    `insert into public.plus (person, status, until) values ($1, 'active', now() + interval '9 years') on conflict (person) do update set status = 'active'`,
    [bid],
  )
  await no('see someone else’s plan', aid, 'select * from public.plus where person = $1', [bid])
  await no('write a plan without the worker’s secret', bid, `select public.pay_sync('guess', $1, 's', 'active', now(), false)`, [cus])
  await no('read the settings', null, `select public.pay_config(null)`)
  await no('make a pass for someone else', aid, `select public.pay_pass('guess', $1)`, [bid])
  await no('see the customers', bid, 'select * from private.payers')
  const stale = await S.call(S.HOME + '/plus/open', { method: 'POST', body: JSON.stringify({ pass: 'f'.repeat(48) }) })
  ok('a made-up pass opens nothing', stale.status === 400 && /expired/.test(await stale.text()))
  const anon = await S.call(S.HOME + '/plus/start', { method: 'POST', body: '{}' })
  ok('and neither does no account', anon.status === 401)
  // ---- leaving while subscribed ----
  const pass = (await L.back.asPerson(null, x => x.query('select public.pay_pass($1, $2) t', [secret, bid]))).rows[0].t
  const open = await (await S.call(S.HOME + '/plus/open', { method: 'POST', body: JSON.stringify({ pass }) })).json()
  const again = S.bought(open.secret.split('_secret_')[0])
  await sync(cus)
  ok('Plus can be bought again', (await plan(bid)).status === 'active' && again.customer === cus)
  const direct = await L.back
    .asPerson(bid, x => x.query('select public.delete_me()'))
    .then(
      () => 'deleted',
      e => e.message,
    )
  ok('an account can’t vanish while it’s being charged', /still running/.test(direct), direct)
  await you(b)
  await b.page.tap('.ac-list .bad')
  await b.page.tap('.ac-card.bad .pri')
  ok(
    'deleting the account cancels Plus first',
    (await b.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes('Your account is deleted'))`, 20000)) &&
      again.status === 'canceled',
  )
  ok('and leaves nothing behind', !(await plan(bid)) && !(await sql('select 1 from private.payers')).length)
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  for (const [i, c] of L.browser.contexts().entries())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${i}.png` }).catch(() => {})
}
await S.close()
await L.close()
process.exit(end() ? 1 : 0)
