// Supporting EditApp, from end to end: the owner turns tips on, someone gives, gets their thank-yous and the Plus discount, and it all goes back with a refund.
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
    S.bought(new URL(r.request().url()).pathname.split('/')[2])
    await r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: '{}' })
  })
}
const you = async (d: any) => {
  await d.page.keyboard.press('Escape')
  await d.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  await d.page.waitForSelector('.ac-ways')
  await d.page.waitForTimeout(500)
}
const row = async (id: string) => (await sql('select supporter, thanks from public.people where id = $1', [id]))[0],
  earned = async (id: string) => (await sql('select earned from public.credits where person = $1', [id]))[0]?.earned ?? 0
const own = (id: string, q: string, v: unknown[] = []) => L.back.asPerson(id, x => x.query(q, v)).then(r => r.rows)
const sessions = () => [...S.db.sessions.values()],
  subs = () => [...S.db.subs.values()]
try {
  await sql(`update private.config set v = '0' where k = 'plus_trial_days'`) /* the free trial has a test of its own */
  const a = await L.device('June'),
    b = await L.device('Kai', { phone: true })
  await net(a)
  await net(b)
  const aid = await a.signIn('June Lee', 'junejuneeditz@gmail.com'),
    bid = await b.signIn('Kai'),
    cid = (await L.back.person('Mia')).user.id as string
  await you(b)
  ok('nobody hears about tips before they’re on', !(await b.page.locator('.su-card').count()))
  const early = await b.use('account/plus.ts', m =>
    m.getPlus({ tip: 500 }).then(
      () => 'opened',
      (e: Error) => e.message,
    ),
  )
  ok('or can give one', /Tips are off/.test(early), early)
  // ---- the owner turns them on, without selling Plus ----
  await a.page.evaluate(`import('/src/community/Inbox.tsx').then(m => m.openInbox())`)
  await a.page.click('.tp-tabs button:has-text("Payments")')
  await a.page.waitForSelector('.pay-tips')
  await a.page.fill('.ch-f input >> nth=0', 'pk_test_1234567890')
  await a.page.click('.pay-tips .pri')
  ok('the owner turns tips on', await a.until(`document.querySelector('.pay-tips .c-note')?.textContent.startsWith('On.')`))
  await a.shot('tips-owner')
  ok(
    'Plus stays off, and Stripe gets the discount and our address',
    (await own(bid, 'select * from public.plus_offer()'))[0].sale === false &&
      [...S.db.coupons.values()][0].percent_off === '20' &&
      S.db.hooks.length === 1 &&
      !S.db.products.size,
  )
  await a.page.keyboard.press('Escape')
  // ---- someone gives a little ----
  const c0 = await earned(bid)
  await you(b)
  await b.page.waitForSelector('.su-card')
  await b.page.locator('.su-card').scrollIntoViewIfNeeded()
  await b.shot('tips-card-m')
  await b.page.tap('.su-card .pri')
  await b.page.waitForSelector('.su-pick')
  await b.page.waitForTimeout(300)
  await b.shot('tips-sheet-m')
  await b.page.tap('.su-pick button:has-text("Other")')
  await b.page.fill('.c-sheet .ch-f input', '1')
  ok('too little isn’t taken', await b.page.isDisabled('.c-sheet footer .pri'))
  await b.page.tap('.su-pick button:has-text("$3")')
  ok(
    'it says what $3 gets',
    /60 AI credits/.test((await b.page.textContent('.su-gets'))!) && /once you’ve given \$5/.test((await b.page.textContent('.su-gets'))!),
    await b.page.textContent('.su-gets'),
  )
  await b.cx.addInitScript('window.due = "$3.00"')
  const pay = async (shot = '') => {
    const [p] = await Promise.all([b.cx.waitForEvent('page'), b.page.tap('.c-sheet footer .pri')])
    const seen: string[] = []
    p.on('console', (m: any) => {
      if (m.type() === 'error') seen.push(m.text())
    })
    await p.waitForSelector('#form:not([hidden])')
    await p.waitForTimeout(300)
    if (shot) await p.screenshot({ path: `/tmp/shots/${shot}.png`, fullPage: true })
    const t = (await p.textContent('main'))!
    await p.click('#pay')
    await p.waitForSelector('h1:text-is("Thank you!")')
    const after = (await p.textContent('#text'))!
    if (shot) await p.screenshot({ path: `/tmp/shots/${shot}-done.png` })
    await p.close()
    return { t, after, seen }
  }
  const one = await pay('tips-pay-m')
  ok(
    'the page asks once, for a tip, on our own site',
    /One-time tip/.test(one.t) &&
      /Pay \$3\.00(?! a month)/.test(one.t) &&
      /not a subscription/.test(one.t) &&
      /not a charity donation/.test(one.t) &&
      /kai@test\.invalid/.test(one.t) &&
      /60 to keep/.test(one.t),
    one.t,
  )
  ok('it runs under its own strict rules', !one.seen.length, one.seen)
  ok('they get a heart and credits', !!(await row(bid)).supporter && (await earned(bid)) === c0 + 60, [await row(bid), await earned(bid)])
  ok('no discount yet', !/discount/.test(one.after), one.after)
  const s1 = sessions()[0]
  await S.event('checkout.session.completed', s1)
  await S.event('checkout.session.async_payment_succeeded', s1)
  ok(
    'hearing about it again changes nothing',
    (await earned(bid)) === c0 + 60 && (await sql('select count(*)::int n from private.tips'))[0].n === 1,
  )
  await b.page.bringToFront()
  await b.page.evaluate(`dispatchEvent(new Event('focus'))`)
  ok('the app says thank you by itself', await b.until(`document.querySelector('.su-thanks')?.textContent.includes('$3.00')`))
  await b.shot('tips-thanks-m')
  // ---- the thank-yous ----
  await b.page.tap('.su-dots [aria-label="Blue"]')
  ok('the app changes color', await b.until(`getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() === '#62adff'`))
  await b.shot('tips-blue-m')
  await b.page.tap('.su-say input')
  ok(
    'their name goes on the list when they say so',
    await b.until(`[...document.querySelectorAll('.su-list span')].some(x => x.textContent === 'Kai')`),
  )
  await b.page.reload()
  await b.page.waitForSelector('.m-home')
  ok('the color is kept', await b.until(`getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() === '#62adff'`))
  await b.shot('tips-home-blue-m')
  await sql(`insert into public.friends (a, b, status) values ($1, $2, 'friends')`, [aid, bid])
  await a.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount('friends'))`)
  ok('friends see the heart', await a.until(`!!document.querySelector('.fr-row .fan')`))
  await a.shot('tips-friend')
  // ---- enough for the discount ----
  await a.use('account/plus.ts', m => m.shop({ on: true, pk: 'pk_test_1234567890', cents: 550, credits: 100 }))
  await you(b)
  ok('Plus costs the same as for anyone', /\$5\.50a month/.test((await b.page.textContent('.ac-plus'))!))
  await b.page.tap('.su-card .c-b')
  await b.page.waitForSelector('.su-pick')
  await b.page.tap('.su-pick button:has-text("$3")')
  ok('it says this one unlocks the discount', /20% off EditApp Plus, every time/.test((await b.page.textContent('.su-gets'))!))
  const two = await pay()
  ok('$6 in all turns the discount on', /discount on EditApp Plus/.test(two.after), two.after)
  await you(b)
  ok(
    'and Plus shows the lower price',
    await b.until(`document.querySelector('.ac-plus .plus-plans')?.textContent.includes('$4.40')`),
    await b.page.textContent('.ac-plus'),
  )
  await b.page.locator('.ac-plus').scrollIntoViewIfNeeded()
  await b.shot('tips-plus-m')
  const [q] = await Promise.all([b.cx.waitForEvent('page'), b.page.tap('.ac-plus .pri')])
  await q.waitForSelector('#form:not([hidden])')
  ok(
    'the payment page says so too',
    /Supporter discount20% off, every month/.test((await q.textContent('.bill'))!),
    await q.textContent('.bill'),
  )
  await q.screenshot({ path: '/tmp/shots/tips-plus-pay-m.png', fullPage: true })
  await q.click('#pay')
  await q.waitForSelector('h1:text-is("You have EditApp Plus")')
  await q.close()
  ok('Stripe takes the 20% off', sessions().at(-1).off === 20 && subs()[0].discounts.length === 1)
  // ---- a refund, and what it must not touch ----
  const cus = [...S.db.customers.keys()][0]
  await S.event('charge.refunded', { customer: cus, refunded: true, payment_intent: sessions()[0].payment_intent })
  ok('a tip that goes back takes its credits', (await earned(bid)) === c0 + 60, await earned(bid))
  ok('and the discount, now that $3 is left', !subs()[0].discounts.length)
  ok(
    'but Plus keeps running',
    subs()[0].status === 'active' && (await sql('select status from public.plus where person = $1', [bid]))[0].status === 'active',
  )
  ok('and the heart stays for the tip that’s left', !!(await row(bid)).supporter)
  await S.event('checkout.session.completed', sessions()[0])
  ok('an old message can’t bring a refunded tip back', (await earned(bid)) === c0 + 60)
  await S.event('charge.dispute.created', { charge: 'ch_x', payment_intent: sessions()[1].payment_intent })
  await S.event('charge.dispute.created', { charge: 'ch_x', payment_intent: sessions()[1].payment_intent })
  ok(
    'when nothing is left, the thank-yous go',
    !(await row(bid)).supporter && (await row(bid)).thanks === 'no' && (await earned(bid)) === c0 && subs()[0].status === 'active',
    [await row(bid), await earned(bid)],
  )
  await you(b)
  ok(
    'and the app goes back to orange',
    await b.until(`getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() === '#ff6b45'`),
  )
  await S.event('charge.refunded', { customer: cus, refunded: true, payment_intent: 'pi_plus' })
  ok('a refund for Plus still ends Plus', subs()[0].status === 'canceled')
  // ---- giving while Plus is already running ----
  const direct = async (p: string, cents: unknown) => {
    const pass = (await L.back.asPerson(null, x => x.query('select public.pay_pass($1, $2) t', [secret, p]))).rows[0].t
    const r = await S.call(S.HOME + '/plus/open', { method: 'POST', body: JSON.stringify({ pass, ...(cents ? { tip: cents } : {}) }) })
    return { status: r.status, j: (await r.json()) as any }
  }
  const paid = async (o: any) => {
    const s = S.bought(o.j.secret.split('_secret_')[0])
    const r = await S.call(S.HOME + '/plus/done', {
      method: 'POST',
      body: JSON.stringify({ session: s.id ?? o.j.secret.split('_secret_')[0] }),
    })
    return r.json()
  }
  const plus = await direct(cid, 0)
  await S.call(S.HOME + '/plus/done', {
    method: 'POST',
    body: JSON.stringify({ session: (S.bought(plus.j.secret.split('_secret_')[0]), plus.j.secret.split('_secret_')[0]) }),
  })
  const mia = subs().at(-1)
  ok('someone without a tip pays full price', !mia.discounts.length && plus.j.off === 0)
  const st = await paid(await direct(cid, 2500))
  ok('a tip while Plus runs discounts the next month', (st as any).state === 'thanks' && mia.discounts.length === 1, st)
  for (const bad of [100, 5000001, 2.5, '500; drop', -500]) {
    const r = await direct(cid, bad)
    ok(`an amount of ${bad} is refused`, r.status === 400 || r.status === 409, r)
  }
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
  await no('give themselves a heart', bid, 'update public.people set supporter = now() where id = $1', [bid])
  await no('write a tip down', bid, `select * from public.pay_tip('guess', 'c', 's', 500, 'p')`)
  await no('take one back', bid, `select * from public.pay_untip('guess', 'p')`)
  await no('see who gave what', bid, 'select * from private.tips')
  ok('or hear how much came in', (await own(bid, 'select public.tips_seen() t'))[0].t === null)
  await no('open YouTube for everyone', bid, `select public.set_switch('youtube', true)`)
  await no('hide someone', bid, 'select public.hide_thanks($1)', [cid])
  await own(cid, 'select public.say_thanks(true)')
  ok(
    'the list is public',
    (await L.back.asPerson(null, x => x.query('select name from public.supporters()'))).rows.some(r => r.name === 'Mia'),
  )
  const nope = await own(bid, 'select public.say_thanks(true)').then(
    () => 'on it',
    e => e.message,
  )
  ok('but not without giving', /can’t be on the list/.test(nope), nope)
  await a.page.keyboard.press('Escape')
  await a.page.waitForTimeout(300)
  await a.page.evaluate(`import('/src/community/Inbox.tsx').then(m => m.openInbox())`)
  await a.page.click('.tp-tabs button:has-text("Payments")')
  await a.page.click('.pay-fans button')
  ok('the owner can take a name off', await a.until(`!document.querySelector('.pay-fans')`))
  const back = await own(cid, 'select public.say_thanks(true)').then(
    () => 'on it',
    e => e.message,
  )
  ok('and it stays off', /can’t be/.test(back), back)
  ok(
    'the owner sees what came in',
    /1 person has given \$25\.00/.test((await a.page.textContent('.pay-tips'))!),
    await a.page.textContent('.pay-tips'),
  )
  await sql('delete from auth.users where id = $1', [cid])
  ok('a deleted account leaves no tips behind', !(await sql('select 1 from private.tips where person = $1', [cid])).length)
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  console.log((e as Error).stack)
  for (const [i, c] of L.browser.contexts().entries())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${i}.png` }).catch(() => {})
}
await S.close()
await L.close()
process.exit(end() ? 1 : 0)
