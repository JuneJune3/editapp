// The free week of Plus: no card, once per mailbox, and it ends by itself.
import { createHash } from 'crypto'
import { gzipSync } from 'zlib'
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
const body = gzipSync(
  JSON.stringify({ v: 1, lib: '', fx: { 'x-shatter': { s: [{ f: 'void main(){ o=vec4(0.,1.,0.,1.); }' }] } }, text: {} }),
).toString('base64')
await sql('insert into private.plus_pack (fmt, body, sha) values (1, $1, $2)', [body, createHash('sha256').update(body).digest('hex')])
const as = (id: string | null, q: string, v: unknown[] = []) =>
    L.back
      .asPerson(id, x => x.query(q, v))
      .then(
        r => r.rows[0],
        e => 'no: ' + e.message,
      ),
  start = (id: string | null) => as(id, 'select public.start_trial() as t')
const on = (d: any) => d.use('plus/pack.ts', (m: any) => m.usePlusState.getState().s) as Promise<string>
try {
  // ---- the rules, on the server ----
  const one = await L.back.person('One', 'Some.One+a@gmail.com'),
    two = await L.back.person('Two', 'someone@googlemail.com'),
    three = await L.back.person('Three'),
    id = (p: any) => p.user.id as string
  ok('not without an account', /Sign in|permission/.test(String(await start(null))), await start(null))
  ok('everyone may see how long it is', (await as(null, 'select public.trial_offer() as o')).o.days === 7)
  const r = await start(id(one))
  ok('it starts, for seven days', Math.abs((+new Date(r.t) - Date.now()) / 864e5 - 7) < 0.01, r)
  ok('a second time is refused', /already/.test(String(await start(id(one)))))
  ok('the same mailbox written another way is refused', /already had/.test(String(await start(id(two)))), await start(id(two)))
  const pack = await as(id(one), 'select public.plus_pack(1) as p')
  ok(
    'the effects arrive, and only for as long as the trial',
    !!pack.p.body && Math.abs(+new Date(pack.p.until) - +new Date(r.t)) < 1000,
    pack.p?.until ?? pack,
  )
  await sql(`update private.config set v = 'yes' where k = 'plus_on'`)
  await sql(`insert into private.config (k, v) values ('plus_on', 'yes') on conflict (k) do nothing`)
  ok('30 AI credits a day on trial, once Plus is for sale', (await as(id(one), 'select * from public.my_credits()')).per_day === 30)
  await sql(`update public.plus set trial = now() - interval '1 minute' where person = $1`, [id(one)])
  ok('it ends by itself', /part of EditApp Plus/.test(String(await as(id(one), 'select public.plus_pack(1)'))))
  ok('and the daily credits with it', (await as(id(one), 'select * from public.my_credits()')).per_day === 0)
  ok('and can’t be started again', /already had/.test(String(await start(id(one)))))
  ok(
    'nobody can write themselves a longer one',
    /^no: /.test(
      String(await as(id(one), `update public.plus set trial = now() + interval '1 year' where person = auth.uid() returning 1`)),
    ),
  )
  ok('or read who had one', /^no: /.test(String(await as(id(one), 'select * from private.trials'))))
  await sql('update public.plus set status = $2 where person = $1', [id(one), 'none'])
  await as(id(one), 'select public.delete_me()')
  const again = await L.back.person('One again', 'someone@gmail.com')
  ok('deleting the account doesn’t start a new week', /already had/.test(String(await start(id(again)))))
  // paying during the trial brings the full amount
  const secret = (await sql(`select v from private.config where k = 'worker_secret'`))[0].v
  await start(id(three))
  await as(null, 'select public.pay_customer($1, $2, $3)', [secret, id(three), 'cus_3'])
  await as(null, `select public.pay_sync($1, 'cus_3', 'sub_3', 'active', now() + interval '30 days', false, 'month')`, [secret])
  const c3 = await as(id(three), 'select * from public.my_credits()')
  ok('buying it during the trial gives the full credits right away', c3.daily === 100 && c3.per_day === 100, c3)
  await sql(`update private.config set v = 'no' where k = 'plus_on'`)
  // ---- in the app ----
  const a = await L.device('Kai', { phone: true }),
    b = await L.device('Mia')
  await b.page.evaluate(`import('/src/plus/gate.ts').then(m => m.askPlus({ what: 'effect', name: 'Shatter', img: 'x-shatter' }))`)
  await b.page.waitForSelector('.plus-foot .go')
  await b.until(`/free for 7 days/.test(document.querySelector('.plus-foot .go')?.textContent)`)
  await b.shot('trial-out')
  ok('signed out: it says to sign in for it', /Sign in to try it free/.test((await b.page.textContent('.plus-foot .go'))!))
  await b.page.keyboard.press('Escape')
  const kid = await a.signIn('Kai')
  await a.page.evaluate(`import('/src/plus/gate.ts').then(m => m.askPlus({ what: 'effect', name: 'Shatter', img: 'x-shatter' }))`)
  await a.until(`/Try Plus free/.test(document.querySelector('.plus-foot .go')?.textContent)`)
  await a.page.waitForTimeout(400)
  await a.shot('trial-sheet-m')
  ok('it says there’s no card', /No card needed/.test((await a.page.textContent('.plus-foot'))!))
  await a.page.tap('.plus-foot .go')
  ok('one tap and the effects are there', (await a.until(`!document.querySelector('.plus-sheet')`)) && (await on(a)) === 'on', await on(a))
  await a.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  await a.page.waitForSelector('.ac-plus')
  await a.page.locator('.ac-plus').scrollIntoViewIfNeeded()
  await a.shot('trial-account-m')
  ok('the account says until when', /free until/.test((await a.page.textContent('.ac-plus'))!))
  await a.page.keyboard.press('Escape')
  await sql(`update public.plus set trial = now() - interval '1 second' where person = $1`, [kid])
  await a.use('account/plus.ts', (m: any) => m.loadPlus())
  ok(
    'when it’s over the effects lock again',
    await a.until(`import('/src/plus/pack.ts').then(m => m.usePlusState.getState().s === 'no')`),
    await on(a),
  )
  await a.page.evaluate(`import('/src/plus/gate.ts').then(m => m.askPlus({ what: 'effect', name: 'Shatter', img: 'x-shatter' }))`)
  await a.until(`/trial is over/.test(document.querySelector('.plus-sheet')?.textContent)`)
  await a.shot('trial-over-m')
  ok('and it says why', /free trial is over/.test((await a.page.textContent('.plus-sheet'))!))
} catch (e) {
  ok('ran to the end', false, (e as Error).stack)
}
await L.close()
process.exit(end() ? 1 : 0)
