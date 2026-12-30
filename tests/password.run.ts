// Adding a password to an account that came from Google, signing in with it, changing it, forgetting it. And Plus as a present.
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
const toast = (d: any, t: string, ms = 9000) =>
    d.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(t)}))`, ms),
  gone = (d: any) => d.until(`!document.querySelector('.ac-form')`)
const row = (d: any, t: string) => d.page.locator('.ac-list button', { hasText: t })
try {
  const b = await L.device('Kai', { phone: true }),
    id = await b.signIn('Kai'),
    has = async (pw: string) =>
      (await sql(`select encrypted_password = extensions.crypt($2, encrypted_password) y from auth.users where id = $1`, [id, pw]))[0].y ===
      true
  ok('a new account is told about passwords', await toast(b, 'You can also add a password'))
  await b.shot('pw-offer-m')
  await b.page.tap('.toast button:has-text("Add one")')
  await b.page.waitForSelector('.ac-form')
  ok('one tap opens it', (await b.page.textContent('.ac-form'))!.includes('Add a password'))
  ok('it doesn’t ask for a password you don’t have', (await b.page.locator('.ac-form input[type=password]').count()) === 1)
  await b.page.fill('.ac-form input[type=password]', 'short')
  ok('a short one can’t be saved', await b.page.isDisabled('.ac-form .pri'))
  await b.page.fill('.ac-form input[type=password]', 'purple-otter-77')
  await b.page.tap('.ac-see .x')
  ok('it can be shown while typing', (await b.page.locator('.ac-see input[type=text]').count()) === 1)
  await b.shot('pw-add-m')
  await b.page.tap('.ac-form .pri')
  ok('it saves', (await toast(b, 'You can now sign in with kai@test.invalid')) && (await gone(b)) && (await has('purple-otter-77')))
  ok(
    'the button now says change',
    await b.until(`[...document.querySelectorAll('.ac-list button')].some(x => x.textContent.includes('Change your password'))`),
  )
  // ---- sign out, and in again with it ----
  await row(b, 'Sign out').tap()
  await b.until(`!document.querySelector('.ac')`)
  await b.page.evaluate(`import('/src/cloud/Cloud.tsx').then(m => m.openSignIn())`)
  await b.page.waitForSelector('.c-ways')
  await b.shot('pw-in0-m')
  await b.page.tap('.c-alt')
  await b.page.fill('.c-pw [type=email]', 'Kai@test.invalid'.toLowerCase())
  await b.page.fill('.c-pw [type=password]', 'nope-nope-nope')
  await b.page.tap('.c-pw .pri')
  ok('a wrong password is explained', await b.until(`document.querySelector('.c-pw .ac-err')?.textContent.includes('don’t match')`))
  await b.shot('pw-in-m')
  await b.page.fill('.c-pw [type=password]', 'purple-otter-77')
  await b.page.tap('.c-pw .pri')
  ok(
    'the right one signs in to the same account',
    (await b.until(`!document.querySelector('.c-pw')`)) && (await b.use('cloud/supa.ts', m => m.me()?.id)) === id,
  )
  ok('and nobody is asked twice', !(await toast(b, 'also add a password', 1200)))
  // ---- change it: the current one is needed ----
  await b.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  await row(b, 'Change your password').tap()
  await b.page.waitForSelector('.ac-form')
  await b.until(`document.querySelectorAll('.ac-form input[type=password]').length === 2`)
  ok('changing asks for the current one', (await b.page.locator('.ac-form input[type=password]').count()) === 2)
  await b.page.fill('.ac-form input[autocomplete=current-password]', 'guess-guess')
  await b.page.fill('.ac-form input[autocomplete=new-password]', 'green-badger-42')
  await b.page.tap('.ac-form .pri')
  ok(
    'a wrong current one changes nothing',
    (await b.until(`document.querySelector('.ac-form .ac-err')?.textContent.includes('not your current')`)) &&
      (await has('purple-otter-77')),
  )
  await b.shot('pw-change-m')
  await b.page.fill('.ac-form input[autocomplete=current-password]', 'purple-otter-77')
  await b.page.tap('.ac-form .pri')
  ok('the right one does', (await toast(b, 'Your password is changed')) && (await has('green-badger-42')))
  ok('and you stay signed in', (await b.use('cloud/supa.ts', m => m.me()?.id)) === id)
  // ---- forgotten: coming in through Google again is enough ----
  await row(b, 'Sign out').tap()
  await b.until(`!document.querySelector('.ac')`)
  await b.signIn('Kai')
  await b.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  await row(b, 'Change your password').tap()
  await b.page.waitForSelector('.ac-form')
  await b.page.waitForTimeout(400)
  ok('after Google a forgotten one can be replaced', (await b.page.locator('.ac-form input[type=password]').count()) === 1)
  await b.page.fill('.ac-form input[autocomplete=new-password]', 'silver-heron-19')
  await b.page.tap('.ac-form .pri')
  ok('and is', (await gone(b)) && (await has('silver-heron-19')))
  // ---- Plus as a present ----
  await sql('select private.give_plus($1)', [id])
  await sql('select private.give_plus($1)', [id])
  ok('a present adds today’s credits, once', (await sql('select daily from public.credits where person = $1', [id]))[0].daily === 100)
  await b.page.keyboard.press('Escape')
  await b.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  ok(
    'it shows in the app, with nothing to pay or cancel',
    await b.until(
      `document.querySelector('.ac-plus b')?.textContent === 'On' && document.querySelector('.ac-plus p').textContent.includes('for free') && !document.querySelector('.ac-plus button')`,
    ),
  )
  await b.page.locator('.ac-plus').scrollIntoViewIfNeeded()
  await b.shot('plus-gift-m')
  await sql(`update public.credits set day = day - 1, daily = 3 where person = $1`, [id])
  await L.back.asPerson(id, c => c.query('select * from public.my_credits()'))
  ok('and tomorrow is 100 again', (await sql('select daily from public.credits where person = $1', [id]))[0].daily === 100)
  for (const [n, q] of [
    ['give themselves a present', `update public.plus set gift = true`],
    ['call the giver', `select private.give_plus(auth.uid())`],
  ] as const) {
    const r = await L.back
      .asPerson(id, c => c.query(q), false)
      .then(
        r => (r.rowCount ? 'allowed' : 'nothing'),
        () => 'refused',
      )
    ok('can’t ' + n, r === 'refused', r)
  }
  const other = (await L.back.person('Eve')).user.id,
    sees = (await L.back.asPerson(other, c => c.query('select public.my_profile() p'))).rows[0].p
  ok('a profile only ever shows your own address', sees.email === 'eve@test.invalid' && sees.password === false)
  await row(b, 'Delete my account').tap()
  await b.page.tap('.ac-card.bad .pri')
  ok('an account with a present can still be deleted', await toast(b, 'Your account is deleted', 20000))
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  for (const [i, c] of L.browser.contexts().entries())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${i}.png` }).catch(() => {})
}
await L.close()
process.exit(end() ? 1 : 0)
