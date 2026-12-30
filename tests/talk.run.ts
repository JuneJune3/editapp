// Scrolling through templates, likes, comments and sharing: three people against a local copy of the backend.
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows as any[])
const as = (id: string | null, q: string, v: unknown[] = []) => L.back.asPerson(id, c => c.query(q, v)).then(r => r.rows as any[]),
  no = async (n: string, id: string | null, q: string, v: unknown[], want: RegExp) => {
    const e = await as(id, q, v).then(
      r => 'let in: ' + JSON.stringify(r).slice(0, 80),
      e => e.message as string,
    )
    ok(n, want.test(e), e)
  }
const toastHas = (d: any, t: string, ms = 9000) =>
    d.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(t)}))`, ms),
  title = (d: any) => d.page.textContent('.tv-on h2') as Promise<string>
const say = (id: string | null, t: string, b: string, r: string | null = null) =>
  as(id, 'select public.say_on_template($1, $2, $3) j', [t, b, r]).then(x => x[0].j)
try {
  const a = await L.device('June'),
    b = await L.device('Kai', { phone: true }),
    aid = await a.signIn('June Lee', 'junejuneeditz@gmail.com'),
    bid = await b.signIn('Kai'),
    mia = (await L.back.person('Mia')).user.id,
    zed = (await L.back.person('Zed')).user.id
  // ---- one of June's, put straight into the database ----
  const T = '11111111-1111-4111-8111-111111111111'
  await sql(
    `insert into public.templates (id, creator, creator_name, name, about, tags, slots, w, h, dur, doc) values ($1, $2, 'June Lee', 'Night run', 'Fast cuts for car clips', '{edits}', 2, 540, 960, 6, '{}')`,
    [T, aid],
  )
  // ---- the rules ----
  ok(
    'anyone can read the numbers, signed out too',
    (await as(null, `select public.template_social($1) j`, [[T, 's-velocity', 'nope', "s-' or 1"]]))[0].j[T].likes === 0,
  )
  ok(
    'only for real ones',
    Object.keys((await as(null, `select public.template_social($1) j`, [[T, 's-velocity', 'nope', "s-' or 1"]]))[0].j).length === 2,
  )
  for (const t of ['template_likes', 'template_comments', 'comment_likes']) {
    await no(`nobody reads ${t} itself`, bid, `select * from public.${t}`, [], /permission denied/)
    await no(`or writes to ${t}`, bid, `delete from public.${t}`, [], /permission denied/)
  }
  for (const f of [`like_template('${T}', true)`, `say_on_template('${T}', 'hi')`, `drop_comment('${T}')`, `like_comment('${T}', true)`])
    await no('signed out can’t ' + f.split('(')[0], null, 'select public.' + f, [], /permission denied/)
  ok(
    'a like counts once',
    (await as(bid, `select public.like_template($1, true) n`, [T]))[0].n === 1 &&
      (await as(bid, `select public.like_template($1, true) n`, [T]))[0].n === 1,
  )
  ok('and can be taken back', (await as(bid, `select public.like_template($1, false) n`, [T]))[0].n === 0)
  await no('no empty comments', bid, `select public.say_on_template($1, E'  \\n ')`, [T], /Write something/)
  await no('no links', bid, `select public.say_on_template($1, 'go to free-stuff.xyz now')`, [T], /can’t have links/)
  await no('no slurs or worse', bid, `select public.say_on_template($1, 'p0rn here')`, [T], /isn’t okay/)
  await no('not longer than 300', bid, `select public.say_on_template($1, $2)`, [T, 'a'.repeat(301)], /up to 300/)
  await no('not on something made up', bid, `select public.say_on_template('zzz', 'hi')`, [], /can’t comment/)
  const c1 = await say(mia, T, 'This goes hard')
  ok('a comment comes back with who said it', c1.name === 'Mia' && c1.body === 'This goes hard' && !c1.maker, c1)
  await no('not the same twice', mia, `select public.say_on_template($1, 'This goes hard')`, [T], /already said/)
  const r1 = await say(aid, T, 'Thank you!', c1.id),
    r2 = await say(mia, T, 'More please', r1.id)
  ok('an answer to an answer stays in the same thread', r1.reply_to === c1.id && r2.reply_to === c1.id && r1.maker === true)
  await no('nobody deletes someone else’s', bid, `select public.drop_comment($1)`, [r2.id], /isn’t there/)
  await as(aid, `select public.drop_comment($1)`, [r2.id])
  ok('whoever made the template can', (await sql('select 1 from public.template_comments')).length === 2)
  for (let i = 0; i < 5; i++) await say(zed, 's-velocity', 'n' + i)
  await no('not a flood', zed, `select public.say_on_template('s-velocity', 'n6')`, [], /Slow down/)
  await sql(`insert into public.blocks (person, blocked) values ($1, $2)`, [aid, mia])
  ok('blocked people don’t see each other’s comments', (await as(aid, `select public.template_talk($1) j`, [T]))[0].j.length === 0)
  await no('or comment on each other’s templates', mia, `select public.say_on_template($1, 'hello?')`, [T], /can’t comment/)
  await sql('delete from public.blocks')
  await sql(`update public.templates set hidden = true, flag = 'reported' where id = $1`, [T])
  await no('nobody comments on a hidden one', bid, `select public.say_on_template($1, 'hi')`, [T], /can’t comment/)
  ok('or reads its comments', (await as(bid, `select public.template_talk($1) j`, [T]))[0].j.length === 0)
  await sql(`update public.templates set hidden = false, flag = null where id = $1`, [T])
  // ---- on a phone ----
  await b.page.tap('.m-nav button:has-text("Templates")')
  await b.page.waitForSelector('.tg-by .tg-card:has-text("Night run")')
  const names = await b.page.locator('.tg-grid .tg-card b').allTextContents()
  await b.page.tap('.tg-grid .tg-card >> nth=0')
  await b.page.waitForSelector('.tv-on h2')
  await b.page.waitForTimeout(900)
  await b.shot('tv-m')
  ok('one fills the screen', (await title(b)) === names[0])
  ok('and plays', await b.until(`!document.querySelector('.tv-on video').paused`))
  ok('only that one', (await b.page.evaluate(`[...document.querySelectorAll('.tv video')].filter(v => !v.paused).length`)) === 1)
  const swipe = async (d: number) => {
    await b.page.evaluate(`document.querySelector('.tv-list').scrollBy({ top: ${d} * innerHeight, behavior: 'smooth' })`)
    await b.page.waitForTimeout(900)
  }
  await swipe(1)
  ok('scrolling goes to the next', (await title(b)) === names[1], await title(b))
  await swipe(1)
  await swipe(-1)
  ok('and back', (await title(b)) === names[1])
  ok('a long list stays light', ((await b.page.evaluate(`document.querySelectorAll('.tv video').length`)) as number) <= 3)
  await b.page.tap('.tv-on .lk')
  ok('a like shows', await b.until(`document.querySelector('.tv-on .lk.on span')?.textContent === '1'`))
  await b.page.waitForTimeout(300)
  ok('and is kept', (await sql(`select count(*)::int n from public.template_likes`))[0].n === 1)
  await b.page.tap('.tv-x')
  await b.page.tap('.tg-by .tg-card:has-text("Night run")')
  await b.page.waitForSelector('.tv-on h2')
  ok('the ones people share scroll too', (await title(b)) === 'Night run')
  ok(
    'it knows how many comments there are',
    await b.until(`document.querySelector('.tv-on [aria-label=Comments] span')?.textContent === '2'`),
  )
  await b.page.tap('.tv-on [aria-label="Comments"]')
  await b.page.waitForSelector('.tv-c')
  await b.page.tap('.tv-open')
  await b.page.waitForTimeout(400)
  await b.shot('tv-talk-m')
  ok(
    'answers open under the comment',
    (await b.page.locator('.tv-rs .tv-c').count()) === 1 && (await b.page.textContent('.tv-rs'))!.includes('Maker'),
  )
  await b.page.fill('.tv-talk textarea', 'How did you do the zoom?')
  await b.page.tap('.tv-talk .go')
  ok('a new one is on top', await b.until(`document.querySelector('.tv-c p')?.textContent === 'How did you do the zoom?'`))
  ok('and counted', (await b.page.textContent('.tv-talk h3')) === '3 comments', await b.page.textContent('.tv-talk h3'))
  await b.page.tap('.tv-cs>div:nth-child(2) .tv-c >> text=Reply')
  await b.page.fill('.tv-talk textarea', 'Agreed')
  await b.page.tap('.tv-talk .go')
  ok('a reply goes under what it answers', await b.until(`document.querySelectorAll('.tv-rs .tv-c').length === 2`))
  await b.page.tap('.tv-cs>div:nth-child(2) .h >> nth=0')
  await b.page.waitForTimeout(300)
  ok('comments can be liked', (await sql('select count(*)::int n from public.comment_likes'))[0].n === 1)
  await b.page.tap('.tv-cs>div:nth-child(1) [aria-label="More"]')
  await b.page.tap('.menu >> text=Delete')
  ok('your own can be deleted', await b.until(`!document.querySelector('.tv-cs').textContent.includes('zoom')`))
  await b.page.fill('.tv-talk textarea', 'see www.spam.com')
  await b.page.tap('.tv-talk .go')
  ok(
    'the reason for a no is said, and the text is kept',
    (await toastHas(b, 'can’t have links')) && (await b.page.inputValue('.tv-talk textarea')) === 'see www.spam.com',
  )
  await b.page.tap('.tv-cs>div:nth-child(1) [aria-label="More"]')
  await b.page.tap('.menu >> text=Report')
  ok(
    'reporting one hides it',
    (await toastHas(b, 'hidden until')) && (await sql('select hidden from public.template_comments where id = $1', [c1.id]))[0].hidden,
  )
  const box = (await as(aid, 'select public.owner_inbox() j'))[0].j.reports[0]
  ok('the owner hears about it', box.kind === 'comment' && /This goes hard.*Mia/.test(box.name), box)
  await as(aid, `select public.settle_report('comment', $1, false)`, [c1.id])
  ok('and can put it back', !(await sql('select hidden from public.template_comments where id = $1', [c1.id]))[0].hidden)
  // ---- sharing with a friend ----
  await sql(`insert into public.friends (a, b, status) values ($1, $2, 'friends')`, [aid, bid])
  await b.page.tap('.tv-talk .x')
  await b.page.tap('.tv-on [aria-label="Share"]')
  await b.page.waitForSelector('.tv-share .c-pals button')
  await b.page.waitForTimeout(300)
  await b.shot('tv-share-m')
  await b.page.tap('.tv-share .c-pals button')
  ok('it goes to a friend in one tap', await b.until(`document.querySelector('.tv-share .c-pals span')?.textContent === 'Sent'`))
  await b.page.waitForTimeout(700)
  ok('as a message', (await sql('select body from public.dms'))[0]?.body === 'https://editapp.pages.dev/t/' + T)
  await b.page.tap('.tv-ways >> text=Copy link')
  ok('or as a link', await toastHas(b, 'Link copied'))
  // ---- on a computer ----
  ok('the friend is told', await toastHas(a, 'Sent you a template'))
  await a.page.evaluate(`import('/src/account/state.ts').catch(() => null)`)
  await a.page.click('.toast button:has-text("Open")')
  await a.page.waitForSelector('.fr-lobby')
  await a.shot('tv-dm')
  await a.page.click('.fr-lobby .pri')
  await a.page.waitForSelector('.tv-on h2')
  ok('the message opens it', (await title(a)) === 'Night run')
  await a.page.waitForTimeout(800)
  ok('there’s more to scroll to, even from a link', await a.until(`document.querySelectorAll('.tv-one').length > 15`))
  await a.page.keyboard.press('ArrowDown')
  await a.page.waitForTimeout(900)
  const second = await title(a)
  ok('arrow keys work', second !== 'Night run')
  await a.shot('tv')
  await a.page.click('[aria-label="Previous template"]')
  await a.page.waitForTimeout(900)
  ok('and the buttons', (await title(a)) === 'Night run')
  await a.page.click('.tv-on [aria-label="Comments"]')
  await a.page.waitForSelector('.tv-c')
  await a.page.waitForTimeout(300)
  await a.shot('tv-talk')
  await a.page.fill('.tv-talk textarea', 'Zoom is under Moves')
  await a.page.keyboard.press('Enter')
  ok('Enter sends', await a.until(`document.querySelector('.tv-c p')?.textContent === 'Zoom is under Moves'`))
  await a.page.keyboard.press('Escape')
  ok('Escape closes the comments first', (await a.page.locator('.tv').count()) === 1 && (await a.page.locator('.tv-talk').count()) === 0)
  await a.page.keyboard.press('Escape')
  ok('then the template', (await a.page.locator('.tv').count()) === 0)
  // ---- a wide one, signed out, and a server that doesn't have this yet ----
  const g = await L.device('Guest', { phone: true })
  await g.page.tap('.m-nav button:has-text("Templates")')
  await g.page.waitForSelector('.tg-grid .tg-card:not(.tg-ghost)')
  await g.page.tap('.tg-grid .tg-card >> nth=0')
  await g.page.waitForSelector('.tv-on .lk:not(:disabled)')
  await g.page.tap('.tv-on [aria-label="Comments"]')
  ok(
    'signed out you can read, and are asked to sign in to write',
    await g.until(`document.querySelector('.tv-in')?.textContent === 'Sign in to comment'`),
  )
  await g.page.tap('.tv-in')
  ok('sign-in opens on top', await g.until(`!!document.querySelector('.c-veil .c-sheet')`))
  await g.shot('tv-signin-m')
  await sql(`delete from public.templates where id = $1`, [T])
  ok(
    'a template that’s gone takes its comments along',
    (await sql(`select 1 from public.template_comments where template = $1`, [T])).length === 0,
  )
  await sql('alter function public.template_social(text[]) rename to template_social_x')
  await sql(`notify pgrst, 'reload schema'`)
  await new Promise(r => setTimeout(r, 1500))
  const h = await L.device('Early', { phone: true })
  await h.page.tap('.m-nav button:has-text("Templates")')
  await h.page.waitForSelector('.tg-grid .tg-card:not(.tg-ghost)')
  await h.page.tap('.tg-grid .tg-card >> nth=0')
  ok(
    'without the server part it still works, just without them',
    await h.until(
      `document.querySelector('.tv-on h2') && !document.querySelector('.tv-on .lk') && !!document.querySelector('.tv-on [aria-label=Share]')`,
    ),
  )
  ok('no errors along the way', !L.errors.filter(e => !/404|400|PGRST/.test(e)).length, L.errors)
} catch (e) {
  ok('ran to the end ' + (e as Error).message, false)
}
await L.close()
process.exit(end() ? 1 : 0)
