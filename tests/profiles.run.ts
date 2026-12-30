// Several profiles under one sign-in, and Google and Discord on the same account.
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
const phone = process.argv.includes('phone')
const as = (id: string | null, q: string, v: unknown[] = []) => L.back.asPerson(id, c => c.query(q, v)).then(r => r.rows)
const no = async (n: string, id: string | null, q: string, v: unknown[], why: RegExp) => {
  const m = await as(id, q, v).then(
    () => 'it worked',
    e => e.message as string,
  )
  ok(n, why.test(m), m)
}
const template = async (creator: string, name: string) => {
  const id = crypto.randomUUID()
  await sql(`insert into storage.objects (bucket_id, name) values ('templates', $1)`, [`${creator}/${id}.mp4`])
  await as(creator, `insert into public.templates (id, creator, name, doc, w, h, dur) values ($1, $2, $3, '{"comps":{}}', 9, 16, 3)`, [
    id,
    creator,
    name,
  ])
  return id
}
const page = async (h: string) => (await as(null, 'select public.creator_page($1) p', [h]))[0].p
try {
  const d = await L.device('Kai', { phone }),
    id = await d.signIn('Kai'),
    mia = (await L.back.person('Mia')).user.id,
    p = d.page
  const old = await template(id, 'First edit')
  await p.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  const card = p.locator('.ac-card', { hasText: 'Use another name' }),
    toast = (t: string) => d.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(t)}))`)
  await card.waitFor()
  ok('with one profile there’s no list, just the offer', (await card.locator('li').count()) === 0)
  await card.locator('button:has-text("New profile")').click()
  await card.locator('input').nth(0).fill('Night Clips')
  await card.locator('input').nth(1).fill('mia')
  await card.locator('.pri').click()
  ok('someone else’s username can’t be taken', await d.until(`document.querySelector('.ac-err')?.textContent.includes('taken')`))
  await card.locator('input').nth(1).fill('nightclips')
  await card.locator('.pri').click()
  ok('a second profile is made and used', await toast('You’re now Night Clips'))
  ok(
    'the page shows both, and which one is on',
    (await d.until(`document.querySelectorAll('.ac-pros li.on').length === 1`)) &&
      (await card.locator('li').count()) === 2 &&
      (await card.locator('li.on').textContent())!.includes('Night Clips'),
  )
  ok('your name changes everywhere', (await d.use('cloud/supa.ts', m => m.me().name)) === 'Night Clips')
  await d.shot('pro-list' + (phone ? '-m' : ''))
  const fresh = await template(id, 'Night edit')
  ok(
    'a new template carries the new profile',
    (await sql('select creator_name n from public.templates where id = $1', [fresh]))[0].n === 'Night Clips',
  )
  const a = await page('kai'),
    b = await page('@nightclips'),
    c = await page('t:' + old),
    e = await page('t:' + fresh)
  ok(
    'each profile’s page has only its own templates',
    a.templates.map((t: any) => t.id).join() === old && b.templates.map((t: any) => t.id).join() === fresh,
    [a, b],
  )
  ok('a template opens the page of the profile that made it', c.username === 'kai' && c.name === 'Kai' && e.username === 'nightclips', [
    c,
    e,
  ])
  ok('no page for a username nobody has', (await page('nobodyhere')) === null)
  // ---- changing a profile, and switching ----
  await p.locator('.ac-who button:has-text("Edit")').click()
  await p.locator('form.ac-form textarea').fill('Clips at night')
  await p.locator('form.ac-form .pri').click()
  await d.until(`!document.querySelector('form.ac-form')`)
  await card.locator('li', { hasText: 'Kai' }).locator('button:has-text("Use")').click()
  ok(
    'switching back',
    (await toast('You’re now Kai')) && (await d.until(`document.querySelector('.ac-who h3').textContent.includes('Kai')`)),
  )
  ok('the line about you belongs to its profile', !(await p.locator('.ac-who').textContent())!.includes('Clips at night'))
  const rows = await sql('select name, username, bio from public.profiles where person = $1 order by made_at', [id])
  ok('both are kept as they were', rows[0].username === 'kai' && rows[1].bio === 'Clips at night', rows)
  // ---- what the server doesn't allow ----
  const [one, two] = (await sql('select id from public.profiles where person = $1 order by made_at', [id])).map(r => r.id)
  await no('someone else can’t use your profile', mia, 'select public.use_profile($1)', [two], /isn’t there/)
  await no('or delete it', mia, 'select public.drop_profile($1)', [two], /isn’t there/)
  await no('or read the list of profiles', mia, 'select * from public.profiles', [], /permission denied/)
  await no('signed out can’t make one', null, `select public.add_profile('x', 'xyzxyz')`, [], /permission denied/)
  await no(
    'a put-away username isn’t free',
    mia,
    `update public.people set username = 'nightclips' where id = $1`,
    [mia],
    /people_username/,
  )
  await no(
    'not even for its own other profile',
    id,
    `update public.people set username = 'nightclips' where id = $1`,
    [id],
    /people_username/,
  )
  await no(
    'the profile in use can’t be set by hand',
    id,
    'update public.people set face = $2 where id = $1',
    [id, two],
    /permission denied/,
  )
  await no('the one in use can’t be deleted', id, 'select public.drop_profile($1)', [one], /Switch to another/)
  await no('reserved names stay reserved', id, `select public.add_profile('Boss', 'editapp')`, [], /people_username_ok/)
  await as(id, `select public.add_profile('Three', 'three33')`)
  await as(id, `select public.add_profile('Four', 'four44')`)
  await as(id, `select public.add_profile('Five', 'five55')`)
  await no('five is the most', id, `select public.add_profile('Six', 'six666')`, [], /up to 5/)
  const newer = (await L.back.person('Night Clips', 'other@test.invalid')).user.id
  ok(
    'a new person never gets a put-away username',
    (await sql('select username u from public.people where id = $1', [newer]))[0].u !== 'nightclips',
  )
  // ---- a creator's badge stays with the profile that applied ----
  await as(id, 'select public.use_profile($1)', [one])
  await as(id, `insert into public.creators (person, name) values ($1, 'Kai Studio')`, [id])
  await sql(`update public.creators set status = 'approved' where person = $1`, [id])
  await as(id, 'select public.use_profile($1)', [two])
  const third = await template(id, 'Another')
  ok(
    'the other profile isn’t given away by it',
    (await page('nightclips')).creator === false &&
      (await page('kai')).creator === true &&
      (await sql('select creator_name n from public.templates where id = $1', [third]))[0].n === 'Night Clips',
  )
  await as(mia, 'select public.use_template($1)', [third])
  await as(mia, 'select public.use_template($1)', [old])
  const top = (await as(null, 'select public.top_creators() t'))[0].t
  ok(
    'the ranking lists them apart',
    top.length === 2 &&
      top
        .map((t: any) => t.username)
        .sort()
        .join() === 'kai,nightclips',
    top,
  )
  // ---- deleting one ----
  await as(id, 'select public.use_profile($1)', [one])
  await d.use('account/profile.ts', m => Promise.all([m.loadProfile(), m.loadMine()]))
  await card.locator('[aria-label="Delete Night Clips"]').click()
  ok('deleting asks first', (await card.locator('.ac-sure').textContent())!.includes('templates move'))
  await card.locator('.ac-sure .bad').click()
  ok(
    'and then it’s gone',
    (await toast('Profile deleted')) && (await sql('select 1 from public.profiles where id = $1', [two])).length === 0,
  )
  ok('its templates stay, under the one in use', (await page('kai')).templates.length === 3)
  ok(
    'and the username is free again',
    (await as(mia, `update public.people set username = 'nightclips' where id = $1 returning 1`, [mia])).length === 1,
  )

  // ---- Google and Discord ----
  const both = p.locator('.ac-card', { hasText: 'Ways to sign in' }),
    dis = both.locator('li', { hasText: 'Discord' })
  ok(
    'Google is there, Discord can be connected',
    (await both.locator('li', { hasText: 'Google' }).textContent())!.includes('kai@test.invalid') &&
      (await dis.locator('button:has-text("Connect")').count()) === 1,
  )
  ok('the only way in can’t be taken away', (await both.locator('button:has-text("Disconnect")').count()) === 0)
  L.back.linking.on = false
  await dis.locator('button').click()
  ok('it says so when connecting isn’t open yet', await toast('isn’t open yet'))
  L.back.linking.on = true
  L.back.linking.taken = true
  const again = async () => {
    await p.waitForLoadState()
    await d.until(`!!document.querySelector('.home, .m-home') && !!window.ea`)
  }
  await Promise.all([p.waitForNavigation(), dis.locator('button').click()])
  await again()
  ok('a Discord that’s taken is explained', await toast('another EditApp account'))
  ok('and the address is tidied', !p.url().includes('error'), p.url())
  L.back.linking.taken = false
  const open = async () => {
    await d.until(`import('/src/cloud/supa.ts').then(m => !!m.me())`)
    await p.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
    await both.waitFor()
  }
  await open()
  await Promise.all([p.waitForNavigation(), dis.locator('button').click()])
  await again()
  await open()
  ok(
    'Discord is connected, on the same account',
    (await d.until(
      `document.querySelectorAll('.ac-mark').length === 2 && [...document.querySelectorAll('.ac-pros button')].filter(b => b.textContent === 'Disconnect').length === 2`,
    )) && (await d.use('cloud/supa.ts', m => m.me().id)) === id,
  )
  await both.scrollIntoViewIfNeeded()
  await d.shot('ways' + (phone ? '-m' : ''))
  await dis.locator('button').click()
  ok(
    'and it can be disconnected',
    (await toast('Discord is disconnected')) &&
      (await d.until(`[...document.querySelectorAll('.ac-pros button')].some(b => b.textContent === 'Connect')`)),
  )
  ok('no errors on screen', L.errors.length === 0, L.errors)
} catch (e) {
  ok('ran to the end', false, (e as Error).stack)
} finally {
  const bad = end()
  await L.close()
  process.exit(bad ? 1 : 0)
}
