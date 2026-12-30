// Invites, templates and remixes, creator pages, the weekly challenge, reports, and leaving: against a local copy of the backend.
import { readFileSync } from 'fs'
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
const clip = readFileSync('tests/media/clip.mp4').toString('base64')
const edit = (d: any, name: string) =>
  d.page.evaluate(
    `(async () => { const ea = window.ea, f = await import('/src/core/factory.ts'), l = await import('/src/ui/library.ts'); l.openNew(f.mkProject(${JSON.stringify(name)}, { name: ${JSON.stringify(name)}, w: 540, h: 960, dur: 2, work: [0, 2] })); const b = await (await fetch('data:video/mp4;base64,${clip}')).blob(); await ea.importMedia([new File([b], 'clip.mp4', { type: 'video/mp4' })], true); ea.newLayer('text'); ea.editComp('x', c => { c.dur = 2; c.work = [0, 2]; for (const q of c.layers) q.out = Math.min(q.out, 2) }) })()`,
  )
const toastHas = (d: any, t: string, ms = 9000) =>
  d.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(t)}))`, ms)
try {
  const a = await L.device('June'),
    aid = await a.signIn('June Lee', 'junejuneeditz@gmail.com'),
    b = await L.device('Kai', { phone: true }),
    credits = async (id: string) => (await sql('select earned from public.credits where person = $1', [id]))[0]?.earned ?? 0
  // ---- invites ----
  const inv = (await sql('select invite from public.people where id = $1', [aid]))[0].invite
  await b.page.goto(L.base + '#hi=' + inv)
  await b.page.waitForSelector('.c-sheet')
  ok('an invite link asks a new person to sign in', (await b.page.textContent('.c-sheet'))!.includes('claim your free AI credits'))
  await b.shot('invite-m')
  const bid = await b.signIn('Kai')
  ok('and both get credits once they do', await toastHas(b, 'You both got 20 AI credits'))
  ok('20 each, on the server', (await credits(aid)) === 20 && (await credits(bid)) === 20, [await credits(aid), await credits(bid)])
  const twice = await L.back
    .asPerson(bid, c => c.query('select public.use_invite($1)', [inv]))
    .then(
      () => 'let in',
      e => e.message,
    )
  ok('only once', /already used/.test(twice), twice)
  // ---- become a creator, share a template ----
  await sql(
    `insert into public.creators (person, name, about, links, status) values ($1, 'June Edits', 'Velocity edits and more', '@june', 'approved')`,
    [aid],
  )
  await edit(a, 'Night Drive')
  await a.page.click('nav button:has-text("File")')
  await a.page.click('.menu >> text=Make a template')
  await a.page.waitForSelector('#tp-name')
  await a.page.fill('#tp-about', 'Fast cuts')
  await a.page.click('.mk-kinds button:has-text("Edits")')
  await a.page.waitForTimeout(300)
  await a.shot('make')
  await a.page.click('.tp-sheet footer .pri')
  ok('a creator can share an edit', await toastHas(a, 'Your template is up', 60000))
  const t = (await sql('select * from public.templates'))[0]
  ok('with a preview and a cover', L.back.files.has(`templates/${aid}/${t.id}.mp4`) && L.back.files.has(`templates/${aid}/${t.id}.jpg`))
  ok(
    'its files are where the server says they are',
    t.preview.startsWith(L.back.url) && t.preview.endsWith(`${aid}/${t.id}.mp4`),
    t.preview,
  )
  await a.page.waitForTimeout(500)
  await a.shot('tpl-mine')
  ok('and a link is one tap away', (await a.page.locator('.tv-on [aria-label="Share"]').count()) === 1)
  await a.page.keyboard.press('Escape')
  // ---- someone else opens the link, saves it, uses it without a connection, remixes it ----
  await b.page.goto(L.base + '#t=' + t.id)
  await b.page.waitForSelector('.tp-by')
  await b.page.waitForTimeout(600)
  await b.shot('tpl-one-m')
  ok('a template link opens it', (await b.page.textContent('.tv-on h2')) === 'Night Drive')
  await b.page.tap('.tv-on [aria-label="Save"]')
  ok('it can be saved for offline', await toastHas(b, 'works without a connection'))
  ok('which pays the creator', (await credits(aid)) === 22, await credits(aid))
  await b.cx.setOffline(true)
  await b.page.waitForTimeout(400)
  await b.page.tap('.tv-x')
  await b.page.waitForTimeout(500)
  await b.page.tap('.tg-cats button:has-text("Saved")')
  await b.page.waitForSelector('.tg-grid .tg-card')
  await b.shot('tpl-offline-m')
  await b.page.tap('.tg-grid .tg-card')
  await b.page.tap('.tv-on footer .pri')
  ok('and used with no connection at all', await b.until(`document.querySelector('.tp-slots')`))
  await b.cx.setOffline(false)
  await b.page.tap('.tp-sheet header .x')
  await b.page.tap('.m-top button')
  await b.page.waitForSelector('.m-home')
  await b.use('templates/api.ts', async (m, id) => m.useTemplate(await m.oneTemplate(id), true), t.id)
  await b.page.waitForSelector('.m-ed')
  ok('a remix opens in the editor and remembers where it came from', (await b.run(ea => ea.get().project.from))?.id === t.id)
  await b.page.evaluate(
    `(async () => { const ea = window.ea, slot = Object.keys(ea.get().project.assets)[0], b = await (await fetch('data:video/mp4;base64,${clip}')).blob(), m = await import('/src/templates/api.ts'); await m.fillSlot(slot, new File([b], 'mine.mp4', { type: 'video/mp4' })) })()`,
  )
  const share = (d: any, name: string, about = '', bare = false) =>
    d.use(
      'templates/api.ts',
      (m: any, x: any) =>
        m
          .publish({ name: x[0], about: x[1], tags: ['edits'], bare: x[2] }, () => {})
          .then((t: any) => ({ id: t.id, hidden: !!t.hidden, flag: t.flag })),
      [name, about, bare],
    ) as Promise<{ id: string; hidden: boolean; flag: string | null }>
  const { id: rid, hidden } = await share(b, 'Night Drive, slower')
  ok(
    'anyone signed in can share one, and it’s up right away',
    !hidden &&
      (await L.back.asPerson(null, c => c.query('select count(*)::int n from public.templates where id = $1', [rid]))).rows[0].n === 1,
  )
  const r = (await sql('select * from public.templates where id = $1', [rid]))[0]
  ok('sharing it credits the original', r.remix_of === t.id && r.remix_name === 'Night Drive' && r.remix_by === 'June Edits', r)
  ok('and the original counts it', (await sql('select remixes from public.templates where id = $1', [t.id]))[0].remixes === 1)
  await a.page.goto(L.base + '#c=junelee')
  await a.page.waitForSelector('.cr-head')
  await a.page.waitForTimeout(700)
  await a.shot('creator')
  ok('a creator has a page', (await a.page.textContent('.cr-head'))!.includes('June Edits'))
  await a.page.keyboard.press('Escape')
  // ---- the weekly challenge ----
  await b.page.evaluate(`import('/src/community/Challenge.tsx').then(m => m.openChallenge())`)
  await b.page.waitForSelector('.ch-enter')
  await b.page.waitForTimeout(400)
  await b.shot('chal-m')
  await b.page.fill('.ch-enter input', 'My winter')
  await b.page.tap('.ch-enter .pri')
  ok('an edit can be entered', await b.until(`document.querySelector('.ch-mine')`, 60000))
  ok(
    'nobody sees it before it’s checked',
    (await L.back.asPerson(null, c => c.query('select count(*)::int n from public.entries'))).rows[0].n === 0 &&
      (await b.page.textContent('.ch-mine'))!.includes('Waiting to be checked'),
  )
  await a.page.click('.c-acc')
  await a.page.click('text=Things to review')
  await a.page.waitForSelector('.ch-list li')
  await a.page.waitForTimeout(500)
  await a.shot('inbox')
  await a.page.click('.ch-list .pri')
  ok('the owner lets it in', await a.until(`document.querySelector('.ch-tip')`))
  await a.page.keyboard.press('Escape')
  await a.page.evaluate(`import('/src/community/Challenge.tsx').then(m => m.openChallenge())`)
  await a.page.waitForSelector('.ch-like')
  await a.page.click('.ch-like')
  ok('others can vote', await a.until(`document.querySelector('.ch-like.on')?.textContent === '1'`))
  await a.page.waitForTimeout(400)
  await a.shot('chal')
  const own = await L.back
    .asPerson(bid, c => c.query(`select * from public.vote_entry((select id from public.entries limit 1))`))
    .then(
      () => 'let in',
      e => e.message,
    )
  ok('but not for themselves', /your own/.test(own), own)
  const late = await credits(bid)
  await sql(`update public.challenges set week = week - 7`)
  await L.back.asPerson(null, c => c.query('select * from public.this_challenge()'))
  ok('when the week ends the winner is paid, once', (await credits(bid)) === late + 50)
  await L.back.asPerson(null, c => c.query('select * from public.this_challenge()'))
  ok(
    'and a new theme starts',
    (await sql('select count(*)::int n from public.challenges'))[0].n === 2 && (await credits(bid)) === late + 50,
  )
  await a.page.keyboard.press('Escape')
  await a.page.evaluate(`import('/src/community/Challenge.tsx').then(m => m.openChallenge())`)
  ok('last week’s winner is shown', await a.until(`document.querySelector('.ch-clip>b.p1')`))
  await a.page.keyboard.press('Escape')
  // ---- flagged and reported templates: hidden until the owner has looked ----
  const seen = async (id: string) =>
      (await L.back.asPerson(null, c => c.query('select count(*)::int n from public.templates where id = $1', [id]))).rows[0].n === 1,
    tell = async (n: string, id: string) => {
      const x = (await L.back.person(n)).user.id
      await L.back.asPerson(x, c => c.query(`insert into public.reports (kind, target, why) values ('template', $1, 'not theirs')`, [id]))
    },
    settle = (id: string, hide: boolean) =>
      L.back.asPerson(aid, c => c.query(`select public.settle_report('template', $1, $2)`, [id, hide])),
    out = (d: any) => d.page.evaluate(`import('/src/templates/shell.tsx').then(m => m.leave())`)
  const cid = (await L.back.person('Cleo')).user.id,
    before = await credits(bid)
  await L.back.asPerson(cid, c => c.query('select public.use_template($1)', [rid]))
  ok(
    'someone who isn’t a creator doesn’t earn from it',
    (await credits(bid)) === before && (await sql('select uses from public.templates where id = $1', [rid]))[0].uses === 1,
  )
  await tell('r1', rid)
  ok('one report hides a template', !(await seen(rid)))
  const box = async () => (await L.back.asPerson(aid, c => c.query('select public.owner_inbox() j'))).rows[0].j
  let j = await box()
  ok(
    'and it waits for the owner, once',
    j.templates.length === 1 && j.templates[0].flag === 'reported' && j.templates[0].why === 'not theirs' && !j.reports.length,
    j,
  )
  await a.page.goto(L.base)
  await a.page.click('.c-acc')
  await a.page.click('text=Things to review')
  await a.page.waitForSelector('.ch-list li .ch-why')
  await a.page.waitForTimeout(600)
  await a.shot('inbox-tpl')
  await a.page.click('.ch-list .pri:has-text("Keep it up")')
  ok('the owner can bring it back', (await a.until(`document.querySelector('.ch-tip')`)) && (await seen(rid)))
  await tell('r2', rid)
  ok('after that, one report isn’t enough', await seen(rid))
  j = await box()
  ok('but the owner still hears about it', !j.templates.length && j.reports.length === 1)
  await tell('r3', rid)
  await tell('r4', rid)
  ok('three are', !(await seen(rid)))
  await settle(rid, false)
  const w = await share(b, 'Free robux edit'),
    ln = await share(b, 'My edit', 'more at coolstuff.xyz')
  ok('some words need a look first', w.hidden && w.flag === 'words' && !(await seen(w.id)), w)
  ok('and so do links', ln.flag === 'link' && !(await seen(ln.id)), ln)
  j = await box()
  ok('the owner sees what it was', j.templates.find((x: any) => x.id === w.id)?.word === 'free robux', j.templates)
  await b.page.keyboard.press('Escape')
  await b.page.waitForTimeout(200)
  await b.page.evaluate(`import('/src/templates/shell.tsx').then(m => m.openTemplates())`)
  await b.page.tap('.tg-cats button:has-text("Yours")')
  await b.page.waitForSelector('.tg-card .tg-tag')
  await b.page.waitForTimeout(500)
  await b.shot('yours-m')
  ok('whoever made them sees they’re waiting', (await b.page.locator('.tg-tag:has-text("Waiting for a look")').count()) === 2)
  await b.page.tap('.tg-card:has-text("Free robux edit")')
  await b.page.waitForSelector('.tv-on .tp-status')
  await b.shot('waiting-m')
  ok('and why', (await b.page.textContent('.tv-on .tp-status'))!.includes('Some of the words'))
  await out(b)
  await settle(ln.id, false)
  ok('a yes puts it up', await seen(ln.id))
  await settle(w.id, true)
  ok('a no keeps it down', !(await seen(w.id)))
  const nx = await share(b, 'Calm one', '', true)
  ok('and the next one of theirs gets a look too', nx.flag === 'before', nx)
  await settle(nx.id, false)
  const calm = await share(b, 'Calm two')
  ok('until one was fine', !calm.hidden, calm)
  await b.page.goto(L.base + '#c=' + bid)
  await b.page.waitForSelector('.cr-head')
  await b.page.waitForTimeout(500)
  await b.shot('page-m')
  ok('their page has no creator badge', (await b.page.locator('.cr-head h3 svg').count()) === 0)
  await out(b)
  // someone else reports one from its menu
  await a.page.keyboard.press('Escape')
  await a.page.evaluate(
    `import('/src/templates/api.ts').then(async m => (await import('/src/templates/shell.tsx')).openTemplate(await m.oneTemplate('${calm.id}')))`,
  )
  await a.page.click('.tv-on [aria-label="More"]')
  await a.page.waitForTimeout(200)
  await a.shot('report')
  await a.page.click('.menu >> text=someone else’s work')
  ok('reporting takes one tap', (await toastHas(a, 'hidden until it’s been looked at')) && !(await seen(calm.id)))
  await settle(calm.id, false)
  await out(a)
  // what a changed app could try to send
  const mal = (await L.back.person('Mallory')).user.id,
    sneak = async (name: string, put = true, extra = '') => {
      const id = crypto.randomUUID()
      if (put) await sql(`insert into storage.objects (bucket_id, name, owner) values ('templates', $1, $2)`, [`${mal}/${id}.mp4`, mal])
      return L.back
        .asPerson(mal, c =>
          c.query(
            `insert into public.templates (id, creator, creator_name, name, about, doc, slots, w, h, dur, uses, remixes, hidden, seen, created_at, preview, thumb) values ($1, $2, 'EditApp', $3, '', $4, 1, 1000000, 1, 1, 500, 9, false, true, now() + interval '9 years', 'https://evil.example/x.mp4', 'https://evil.example/x.jpg')`,
            [id, mal, name, JSON.stringify({ comps: { c: { layers: [{ text: { text: extra } }] } } })],
          ),
        )
        .then(
          () => id,
          e => e.message as string,
        )
    }
  const s1 = await sneak('Plain'),
    r1 = (await sql('select * from public.templates where id::text = $1', [s1]))[0]
  ok(
    'the server writes the name, the numbers, the date and the links itself',
    r1 &&
      r1.creator_name === 'Mallory' &&
      r1.uses === 0 &&
      r1.remixes === 0 &&
      !r1.seen &&
      r1.w === 8000 &&
      +r1.created_at < Date.now() + 6e4 &&
      !/evil/.test(r1.preview + r1.thumb),
    r1 ?? s1,
  )
  const s2 = await sneak('Plain', true, 'k1ll yourself')
  ok(
    'words inside the edit are checked too, also with numbers in them',
    (await sql('select flag from public.templates where id::text = $1', [s2]))[0]?.flag === 'words',
    s2,
  )
  const s3 = await sneak('Plain', false)
  ok('no video, no template', /didn’t arrive/.test(s3), s3)
  for (let i = 0; i < 8; i++) await sneak('More ' + i)
  const s4 = await sneak('One more')
  ok('ten a day is the most', /a lot today/.test(s4), s4)
  const put = (id: string, name: string) =>
    L.back
      .asPerson(id, c => c.query(`insert into storage.objects (bucket_id, name, owner) values ('templates', $1, $2)`, [name, id]))
      .then(
        () => 'in',
        () => 'refused',
      )
  ok(
    'files only go into your own folder, under a proper name',
    (await put(mal, `${aid}/${crypto.randomUUID()}.mp4`)) === 'refused' &&
      (await put(mal, `${mal}/x.mp4`)) === 'refused' &&
      (await put(mal, `${mal}/${crypto.randomUUID()}.jpg`)) === 'in',
  )
  let many = 0
  for (let i = 0; i < 40; i++) if ((await put(mal, `${mal}/${crypto.randomUUID()}.jpg`)) === 'in') many++
  ok('and not endlessly', many < 30, many)
  const spite = (await L.back.person('Spite')).user.id,
    ups = (await sql(`select id from public.templates where not hidden and not seen limit 9`)).map(x => x.id as string)
  for (const id of ups)
    await L.back.asPerson(spite, c => c.query(`insert into public.reports (kind, target, why) values ('template', $1, '')`, [id]))
  const fell = (await sql('select count(*)::int n from public.templates where hidden and id = any($1)', [ups]))[0].n
  ok('one person can’t take everything down', ups.length > 6 && fell === 5, [ups.length, fell])
  // ---- what people are not allowed to do ----
  const no = async (n: string, id: string | null, q: string, v: unknown[] = []) => {
      const r = await L.back
        .asPerson(id, c => c.query(q, v), false)
        .then(
          r => (r.rowCount ? 'allowed' : 'nothing'),
          () => 'refused',
        )
      ok('can’t ' + n, r !== 'allowed', r)
    },
    eve = (await L.back.person('Eve')).user.id
  await no('read someone’s private word', eve, 'select mine from public.people')
  await no('see people they don’t know', eve, 'select id from public.people where id <> $1', [eve])
  await no('give themselves credits', eve, 'update public.credits set earned = 999')
  await no('text a stranger', eve, 'insert into public.dms (receiver, body) values ($1, $2)', [aid, 'hi'])
  await no('call a stranger', eve, 'insert into public.calls (callee) values ($1)', [aid])
  await no('read others’ messages', eve, 'select 1 from public.dms')
  await no('approve their own entry', bid, `select public.review_entry((select id from public.entries limit 1), true)`)
  await no('see the owner’s list', bid, `select 1 from (select public.owner_inbox() x) q where x is not null`)
  await no('change someone’s template', eve, `update public.templates set name = 'x'`)
  await no(
    'fake uses on a template',
    bid,
    `insert into public.templates (creator, creator_name, name, about, doc, slots, w, h, dur, uses) values ($1, 'K', 'n', '', '{}', 1, 1, 1, 1, 500)`,
    [bid],
  )
  await no(
    'put up a template in someone else’s name',
    eve,
    `insert into public.templates (creator, creator_name, name, about, doc, slots, w, h, dur, uses) values ($1, 'K', 'n', '', '{}', 1, 1, 1, 1, 0)`,
    [aid],
  )
  await no('mark their own as checked', bid, `update public.templates set seen = true, hidden = false`)
  await no('take a template’s contents without using it', null, 'select doc from public.templates')
  await no('save over someone’s project', eve, `update public.projects set name = 'x'`)
  await no('enter a challenge for someone else', eve, `insert into public.entries (challenge, person, video) values (1, $1, 'x')`, [aid])
  await no('upload into someone’s folder', eve, `insert into storage.objects (bucket_id, name, owner) values ('entries', $1, $2)`, [
    `${aid}/2.mp4`,
    eve,
  ])
  await no('delete someone else', null, 'select public.delete_me()')
  // ---- leaving ----
  await b.page.keyboard.press('Escape')
  await b.page.evaluate(`import('/src/account/Account.tsx').then(m => m.openAccount())`)
  await b.page.waitForSelector('.ac-list .bad')
  await b.page.tap('.ac-list .bad')
  await b.page.tap('.ac-card.bad .pri')
  ok('an account can be deleted', await toastHas(b, 'Your account is deleted', 20000))
  const left = await sql(
    `select (select count(*) from auth.users where id = $1)::int a, (select count(*) from public.people where id = $1)::int b, (select count(*) from public.templates where creator = $1)::int c, (select count(*) from public.entries where person = $1)::int d, (select count(*) from public.projects where owner = $1)::int e, (select count(*) from storage.objects where name like $1 || '/%')::int f`,
    [bid],
  )
  ok(
    'and nothing of it stays behind',
    Object.values(left[0]).every(n => n === 0) && ![...L.back.files.keys()].some(k => k.includes(bid)),
    left[0],
  )
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  for (const [i, c] of L.browser.contexts().entries())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${i}.png` }).catch(() => {})
}
await L.close()
process.exit(end() ? 1 : 0)
