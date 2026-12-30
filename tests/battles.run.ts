// Clip battles between friends, the creators people use most, and streaks: several people against a local copy of the backend.
import { readFileSync } from 'fs'
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows),
  clip = readFileSync('tests/media/clip.mp4').toString('base64')
const edit = (d: any, name: string, hue: number) =>
  d.page.evaluate(
    `(async () => { const ea = window.ea, f = await import('/src/core/factory.ts'), l = await import('/src/ui/library.ts'); l.openNew(f.mkProject(${JSON.stringify(name)}, { w: 540, h: 960, dur: 2, work: [0, 2], bg: [${hue}, .3, .6] })); ea.newLayer('text'); ea.editComp('x', c => { const t = c.layers.find(l => l.type === 'text'); if (t) t.text.text = ${JSON.stringify(name)}; c.dur = 2; c.work = [0, 2]; for (const l of c.layers) l.out = Math.min(l.out, 2) }) })()`,
  )
const toastHas = (d: any, t: string, ms = 9000) =>
    d.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(t)}))`, ms),
  open = (d: any, who = '') => d.page.evaluate(`import('/src/community/Challenge.tsx').then(m => m.openBattles(${JSON.stringify(who)}))`),
  friends = (x: string, y: string) =>
    sql(`insert into public.friends (a, b, status) values ($1, $2, 'friends') on conflict do nothing`, [x, y])
const as = (id: string | null, q: string, v: unknown[] = []) => L.back.asPerson(id, c => c.query(q, v)).then(r => r.rows as any[]),
  no = async (n: string, id: string | null, q: string, v: unknown[], want: RegExp) => {
    const e = await as(id, q, v).then(
      r => 'let in: ' + JSON.stringify(r).slice(0, 80),
      e => e.message as string,
    )
    ok(n, want.test(e), e)
  }
void clip
try {
  const a = await L.device('June'),
    b = await L.device('Kai', { phone: true }),
    c = await L.device('Mia', { phone: true }),
    aid = await a.signIn('June Lee', 'junejuneeditz@gmail.com'),
    bid = await b.signIn('Kai'),
    cid = await c.signIn('Mia'),
    did = (await L.back.person('Zed')).user.id,
    eid = (await L.back.person('Eve')).user.id
  await open(a)
  ok('without friends it says how to start', await a.until(`document.querySelector('.ch-tip')?.textContent.includes('need a friend')`))
  await a.page.keyboard.press('Escape')
  await friends(aid, bid)
  await friends(bid, cid)
  await friends(aid, did)
  // ---- challenge ----
  await edit(a, 'June cut', 0.8)
  await open(a, bid)
  await a.page.waitForSelector('.bt-new .bt-pick')
  await a.page.click('.ai-chips button:has-text("Loop it")')
  await a.page.waitForTimeout(300)
  await a.shot('battle-new')
  await a.page.click('.bt-new .pri')
  ok('a friend can be challenged with the open edit', await toastHas(a, 'has a week to answer', 60000))
  const x = (await sql('select * from public.battles'))[0]
  ok(
    'with the theme and the clip',
    x.theme === 'Loop it' && x.a_clip.title === 'June cut' && x.b_in === null && L.back.files.has(`battles/${x.id}/${aid}.mp4`),
    x,
  )
  await a.page.waitForTimeout(300)
  await a.shot('battle-waiting')
  ok(
    'the friend gets a message about it',
    await b.until(`import('/src/cloud/friends.ts').then(m => m.usePals.getState().pals[0]?.last_body?.includes('clip battle'))`),
  )
  await no('not twice at once', aid, `select public.start_battle($1, '')`, [bid], /already have a battle/)
  await no('and not a stranger', aid, `select public.start_battle($1, '')`, [cid], /only battle your friends/)
  // ---- what others can't do ----
  const file = (id: string | null, n: string) =>
    as(id, `select name from storage.objects where bucket_id = 'battles' and name = $1`, [n]).then(r => r.length)
  ok('before answering, the friend can’t peek at the clip', (await file(bid, `${x.id}/${aid}.mp4`)) === 0)
  ok('nor can anyone else', (await file(cid, `${x.id}/${aid}.mp4`)) === 0 && (await file(null, `${x.id}/${aid}.mp4`)) === 0)
  ok('but June sees her own', (await file(aid, `${x.id}/${aid}.mp4`)) === 1)
  await no('nobody reads the table itself', bid, 'select * from public.battles', [], /permission denied/)
  await no('or the votes', bid, 'select * from public.battle_votes', [], /permission denied/)
  await no('entering without a video', bid, `select public.enter_battle($1, 'x', 9, 16, 2)`, [x.id], /didn’t arrive/)
  await no('someone else’s place', cid, `select public.enter_battle($1, 'x', 9, 16, 2)`, [x.id], /isn’t there/)
  await no('voting too early', did, `select public.vote_battle($1, 'a')`, [x.id], /isn’t there/)
  for (const [n, id, f] of [
    ['in someone else’s name', bid, `${x.id}/${aid}.mp4`],
    ['into a battle you’re not in', cid, `${x.id}/${cid}.mp4`],
    ['a second clip', aid, `${x.id}/${aid}.mp4`],
    ['outside a battle', bid, `${bid}/evil.mp4`],
  ] as const)
    await no(
      'no upload ' + n,
      id,
      `insert into storage.objects (bucket_id, name) values ('battles', $1)`,
      [f],
      /row-level security|duplicate/,
    )
  // ---- answer, on a phone ----
  await open(b)
  await b.page.waitForSelector('.bt-wait')
  await b.page.waitForTimeout(300)
  await b.shot('battle-asked-m')
  await b.page.keyboard.press('Escape')
  await edit(b, 'Kai cut', 0.2)
  await open(b)
  await b.page.waitForSelector('.bt-wait')
  await b.page.tap('.bt-wait .pri')
  await b.page.waitForSelector('.bt-ans')
  await b.page.waitForTimeout(200)
  await b.shot('battle-answer-m')
  await b.page.tap('.bt-ans .pri')
  ok('the friend answers with their own', await toastHas(b, 'It’s on!', 60000))
  ok('and now both can be seen', await b.until(`document.querySelectorAll('.bt-half img').length === 2`))
  await b.page.waitForTimeout(500)
  await b.shot('battle-on-m')
  ok('two days to vote', Math.abs(+new Date((await sql('select ends from public.battles'))[0].ends) - Date.now() - 48 * 36e5) < 60e3)
  await no('no vote for yourself', aid, `select public.vote_battle($1, 'a')`, [x.id], /your own battle/)
  // ---- a friend of one of them watches and votes ----
  await open(c)
  await c.page.waitForSelector('.bt-vote')
  ok('the score is hidden until you vote', (await c.page.textContent('.bt-vote'))!.trim() === 'Vote')
  await c.page.tap('.bt-half[data-side=b] .ch-clip button')
  ok('a clip plays when tapped', await c.until(`document.querySelector('.bt-half[data-side=b] video')?.readyState > 1`))
  await c.page.tap('.bt-vote >> nth=1')
  ok(
    'a vote counts',
    await c.until(`[...document.querySelectorAll('.bt-vote')].map(x => x.textContent.trim()).join() === '0 votes,1 vote'`),
  )
  await c.page.waitForTimeout(200)
  await c.shot('battle-voted-m')
  await c.page.tap('.bt-vote >> nth=0')
  ok(
    'it can be changed',
    await c.until(`[...document.querySelectorAll('.bt-vote')].map(x => x.textContent.trim()).join() === '1 vote,0 votes'`),
  )
  await as(did, `select public.vote_battle($1, 'b')`, [x.id])
  await as(cid, `select public.vote_battle($1, 'b')`, [x.id])
  await no('a stranger can’t vote', eid, `select public.vote_battle($1, 'a')`, [x.id], /isn’t there/)
  ok('or see it', (await as(eid, 'select public.my_battles() j'))[0].j.list.length === 0 && (await file(eid, `${x.id}/${aid}.jpg`)) === 0)
  await no('or make up a side', did, `select public.vote_battle($1, 'z')`, [x.id], /one of the two/)
  await no('signed out sees nothing', null, 'select public.my_battles()', [], /permission denied/)
  await sql(`insert into public.blocks (person, blocked) values ($1, $2)`, [aid, cid])
  ok('someone June blocked no longer sees it', (await as(cid, 'select public.my_battles() j'))[0].j.list.length === 0)
  await sql('delete from public.blocks')
  // ---- the end ----
  await sql(`update public.battles set ends = now() - interval '1 minute'`)
  await no('voting ends', cid, `select public.vote_battle($1, 'a')`, [x.id], /over/)
  await b.page.keyboard.press('Escape')
  await open(b)
  ok('the winner gets a crown', await b.until(`document.querySelector('.bt-half[data-side=b].won')`))
  ok('and the win is counted', /1 win/.test((await b.page.textContent('.bt-top'))!))
  await b.page.waitForTimeout(500)
  await b.shot('battle-won-m')
  // ---- reports ----
  await sql(`update public.battles set ends = now() + interval '1 day'`)
  await c.use('cloud/friends.ts', (m: any, id: string) => m.report('battle', id, 'rude'), x.id)
  ok('who reports it doesn’t see it again', (await as(cid, 'select public.my_battles() j'))[0].j.list.length === 0)
  const box = (await as(aid, 'select public.owner_inbox() j'))[0].j.reports[0]
  ok('the owner hears about it', box.kind === 'battle' && /June Lee against Kai/.test(box.name), box)
  await as(aid, `select public.settle_report('battle', $1, true)`, [x.id])
  ok(
    'and can hide it',
    (await as(did, 'select public.my_battles() j'))[0].j.list.length === 0 &&
      (await as(bid, 'select public.my_battles() j'))[0].j.list[0].hidden,
  )
  await no('nobody else can', bid, `select public.settle_report('battle', $1, false)`, [x.id], /Only the app owner/)
  // ---- taking it down, old files, blocking ----
  await b.use('community/api.ts', (m: any, id: string) => m.dropBattle(id), x.id)
  ok('either can take it down', !(await sql('select 1 from public.battles')).length && !L.back.files.has(`battles/${x.id}/${bid}.mp4`))
  ok('the other clip is still there', L.back.files.has(`battles/${x.id}/${aid}.mp4`))
  await a.use('community/api.ts', (m: any) => m.battles())
  ok(
    'until June’s app cleans it up',
    await (async () => {
      for (let i = 0; i < 40; i++) {
        if (!L.back.files.has(`battles/${x.id}/${aid}.mp4`)) return true
        await new Promise(r => setTimeout(r, 100))
      }
      return false
    })(),
  )
  const y = (await as(aid, `select public.start_battle($1, 'again') id`, [bid]))[0].id
  ok('a battle without a clip isn’t shown to anyone', (await as(bid, 'select public.my_battles() j'))[0].j.list.length === 0 && !!y)
  await as(aid, 'select public.block_person($1, true)', [bid])
  ok('blocking ends what you had going', !(await sql('select 1 from public.battles')).length)
  // ---- top creators ----
  await sql(
    `insert into public.creators (person, name, about, links, status) values ($1, 'June Edits', '', '', 'approved'), ($2, 'Kai Cuts', '', '', 'approved')`,
    [aid, bid],
  )
  const tpl = async (who: string, n: string) =>
      (
        await sql(
          `insert into public.templates (creator, creator_name, name, about, doc, slots, w, h, dur) values ($1, 'x', $2, '', '{}', 1, 9, 16, 2) returning id`,
          [who, n],
        )
      )[0].id,
    t1 = await tpl(aid, 'Night Drive'),
    t2 = await tpl(bid, 'Pulse'),
    use = (t: string, who: string, ago = '1 hour') =>
      sql(`insert into public.template_uses (template, person, at) values ($1, $2, now() - $3::interval)`, [t, who, ago])
  await use(t1, bid, '40 days')
  await use(t1, cid, '40 days')
  await use(t1, did, '40 days')
  await use(t2, cid)
  await use(t2, did)
  await use(t2, bid)
  await use(t1, eid)
  const top = (await as(null, 'select public.top_creators() j'))[0].j
  ok(
    'sorted by the last 30 days, without your own uses',
    top.map((t: any) => `${t.name} ${t.month}/${t.total}`).join() === 'Kai Cuts 2/2,June Edits 1/4',
    top,
  )
  await a.page.evaluate(`import('/src/community/Challenge.tsx').then(m => m.openChallenge())`)
  await a.page.click('.tp-tabs button:has-text("Top creators")')
  ok('and shown', await a.until(`document.querySelectorAll('.tops li').length === 2`))
  await a.page.waitForTimeout(200)
  await a.shot('tops')
  await a.page.click('.tops li:first-child button')
  ok('a creator opens from there', await a.until(`document.querySelector('.cr-head')?.textContent.includes('Kai Cuts')`))
  await a.page.keyboard.press('Escape')
  // ---- leaving takes the files too ----
  await sql('delete from public.blocks')
  await friends(aid, bid)
  await a.use(
    'community/api.ts',
    async (m: any, id: string, ea: any) => {
      await m.startBattle(id, '', ea.get().project, ea.get().comp, () => {})
    },
    bid,
  )
  ok(
    'one more battle',
    [...L.back.files.keys()].some(k => k.startsWith('battles/') && k.endsWith(aid + '.mp4')),
  )
  await a.use('account/profile.ts', (m: any) => m.deleteAccount())
  ok(
    'closing an account takes its battles and videos',
    ![...L.back.files.keys()].some(k => k.startsWith('battles/')) && !(await sql('select 1 from public.battles')).length,
  )
  // ---- streaks ----
  await b.page.keyboard.press('Escape')
  await b.use('ui/platform.ts', async (m: any) => {
    const p = (n: number) => {
      const d = new Date()
      d.setDate(d.getDate() - n)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    await m.setData('streak', { days: [p(3), p(2), p(1)], best: 9 })
  })
  await b.page.reload()
  await b.page.waitForSelector('.m-home')
  ok('a streak shows once there is one', await b.until(`document.querySelector('.sk')?.textContent === '3'`))
  await b.shot('streak-m')
  await b.page.tap('.sk')
  await b.page.waitForTimeout(300)
  await b.shot('streak-open-m')
  await b.page.keyboard.press('Escape')
  await b.run((ea: any) => {
    for (let i = 0; i < 10; i++)
      ea.edit('x', (p: any) => {
        p.name = 'n' + i
      })
  })
  ok(
    'ten changes make today count',
    await b.until(`document.querySelector('.sk')?.textContent === '4' && !document.querySelector('.sk.cold')`),
  )
  await b.page.tap('.sk')
  await b.page.tap('.c-link:has-text("Hide my streak")')
  ok('and it can be hidden for good', await b.until(`!document.querySelector('.sk')`))
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  console.log((e as Error).stack?.slice(0, 900))
  for (const [i, c] of L.browser.contexts().entries())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${i}.png` }).catch(() => {})
}
await L.close()
process.exit(end() ? 1 : 0)
