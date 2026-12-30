// The sound library: sharing, finding, using, songs that come along with templates, reports, and what the server refuses.
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  phone = process.argv.includes('phone'),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows),
  as = (id: string | null, q: string, v: unknown[] = []) => L.back.asPerson(id, c => c.query(q, v)).then(r => r.rows)
const no = async (n: string, id: string | null, q: string, v: unknown[], why: RegExp) => {
  const m = await as(id, q, v).then(
    () => 'it worked',
    e => e.message as string,
  )
  ok(n, why.test(m), m)
}
/** Two seconds of a tone, as a WAV file. */
const tone = (s = 2) => {
  const n = 8000 * s,
    b = Buffer.alloc(44 + n * 2)
  b.write('RIFF')
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(8000, 24)
  b.writeUInt32LE(16000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.sin(i / 4) * 12000, 44 + i * 2)
  return b
}
try {
  const d = await L.device('Kai', { phone }),
    p = d.page,
    id = await d.signIn('Kai', 'junejuneeditz@gmail.com'),
    toast = (t: string, on = d) =>
      on.until(`[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(t)}))`, 20000)
  const open = (on = d, to = 'project', o = {}) =>
    on.page.evaluate(`import('/src/sounds/open.ts').then(m => m.openSounds(${JSON.stringify(to)}, ${JSON.stringify(o)}))`)
  await d.run(ea => ea.set({ view: 'edit' }))
  await open()
  await p.waitForSelector('.sd-list li')
  ok('the beats that come with the app are there', (await p.locator('.sd-list li').count()) >= 8, await p.locator('.sd-list li').count())
  // ---- sharing ----
  await p.click('.sd-top .pri')
  const [f] = await Promise.all([p.waitForEvent('filechooser'), p.click('.sd-file')])
  await f.setFiles({ name: 'night drive.wav', mimeType: 'audio/wav', buffer: tone() })
  await p.waitForSelector('.sd-file.got')
  ok('the name comes from the file', (await p.inputValue('.sd-form input[maxlength="60"]')) === 'night drive')
  await p.fill('.sd-form input[maxlength="120"]', 'phonk, Slowed')
  ok('it can’t be shared without saying it’s theirs', await p.isDisabled('.sd-form .pri'))
  await p.check('.sd-mine input')
  await d.shot('sd-share' + (phone ? '-m' : ''))
  await p.click('.sd-form .pri')
  ok('it uploads', await toast('It’s up. Anyone can find'))
  const row = (await sql('select * from public.sounds'))[0]
  ok(
    'with its length, words and picture',
    Math.abs(row.dur - 2) < 0.1 && row.tags.join() === 'phonk,slowed' && row.peaks.length === 60,
    row,
  )
  // ---- somebody else finds and uses it, without an account ----
  const m = await L.device('Mia', { phone: !phone })
  await m.run(ea => ea.set({ view: 'edit' }))
  await open(m)
  await m.page.waitForSelector('.sd-list li')
  await m.page.fill('.sd-find input', 'slowed drive')
  await m.until(`document.querySelectorAll('.sd-list li').length === 1`)
  ok('searching looks at the name and the words', (await m.page.textContent('.sd-list'))!.includes('night drive'))
  await m.page.click('.sd-play')
  ok('it plays', await m.until(`document.querySelectorAll('.sd-wave .on').length > 0`))
  await m.shot('sd-find' + (phone ? '' : '-m'))
  await m.page.click('.sd-list .c-b')
  const has = (on: typeof d) =>
    on.until(
      `(() => { const p = window.ea.get().project, a = Object.values(p.assets).find(a => a.sound === '${row.id}'); return !!a && a.hasAudio && a.name === 'night drive' && Object.values(p.comps).some(c => c.layers.some(l => l.type === 'audio' && l.asset === a.id)) })()`,
      20000,
    )
  ok('it goes on the timeline', await has(m))
  ok('a use without an account isn’t counted', (await sql('select uses n from public.sounds'))[0].n === 0)
  await m.run(ea => ea.set({ view: 'home' }))
  const mia = await m.signIn('Mia')
  await as(mia, 'select public.use_sound($1)', [row.id])
  await as(mia, 'select public.use_sound($1)', [row.id])
  await as(id, 'select public.use_sound($1)', [row.id])
  ok('one use for each person, and none for yourself', (await sql('select uses n from public.sounds'))[0].n === 1)
  // ---- a built-in beat, and into a new song ----
  await open(m, 'new')
  await m.page.waitForSelector('.sd-list li')
  await m.page.fill('.sd-find input', 'boom bap')
  await m.until(`document.querySelectorAll('.sd-list li').length === 1`)
  await m.page.click('.sd-list .c-b')
  ok(
    'a beat made on the device opens in the studio',
    await m.until(`window.ea.get().view === 'studio' && !document.querySelector('.sd-list')`, 30000),
  )
  // ---- templates bring the song along ----
  const doc = await m.use(
      'templates/doc.ts',
      async (x, sid) => {
        const f = await import('/src/core/factory.ts' as string),
          p = f.mkProject(),
          c = p.comps[p.order[0]]
        p.assets.a = { id: 'a', name: 'my file.m4a', kind: 'audio', w: 0, h: 0, dur: 2, fps: 0, hasAudio: true, bytes: 9, sound: sid }
        c.layers.push(f.mkLayer('audio', c, { name: 'x', asset: 'a', in: 0, start: 0, out: 2, audio: true }))
        const t = x.toTemplateDoc(p, c.id).doc,
          evil = JSON.parse(JSON.stringify(t))
        evil.assets.a.sound = 'https://evil.example/x'
        return { t, kept: x.safeDoc(JSON.parse(JSON.stringify(t))).assets.a.sound, evil: x.safeDoc(evil).assets.a.sound ?? null }
      },
      row.id,
    ),
    tid = crypto.randomUUID()
  ok('a template keeps which sound it was, and nothing else gets in that way', doc.kept === row.id && doc.evil === null, doc)
  await sql(`insert into storage.objects (bucket_id, name) values ('templates', $1)`, [`${id}/${tid}.mp4`])
  await as(id, `insert into public.templates (id, creator, name, doc, w, h, dur) values ($1, $2, 'With song', $3, 9, 16, 4)`, [
    tid,
    id,
    JSON.stringify(doc.t),
  ])
  await m.run(ea => ea.set({ view: 'home' }))
  await m.page.evaluate(
    `import('/src/templates/api.ts').then(m => m.useTemplate({ id: '${tid}', name: 'With song', creator: '${id}', creator_name: 'Kai' }))`,
  )
  await m.page.click('text=Don’t save', { timeout: 1500 }).catch(() => {})
  ok(
    'using the template fills the song in by itself',
    await has(m),
    await m.page.evaluate(
      `JSON.stringify([window.ea.get().view, window.ea.get().project.assets, [...document.querySelectorAll('.toast,.modal')].map(x => x.textContent)])`,
    ),
  )
  // ---- reports and the owner ----
  await m.page.evaluate(`import('/src/templates/api.ts').then(m => m.useFill.setState({ open: false }))`)
  await open(m)
  await m.page.waitForSelector('.sd-list li')
  await m.page.click('[aria-label="Report night drive"]')
  await m.page.fill('.sd-form textarea', 'my song')
  await m.page.click('.sd-form .pri')
  ok('it can be reported', await toast('It will be looked at', m))
  const found = async (who: string | null) => (await as(who, `select public.find_sounds('night') l`))[0].l.length
  ok('one report hides it from everyone', (await found(null)) === 0 && (await found(mia)) === 0)
  await open()
  await p.click('.sd-kinds button:has-text("Yours")')
  ok('its maker sees that it’s waiting', await d.until(`document.querySelector('.sd-list')?.textContent.includes('waiting for a check')`))
  await no('others can’t use it meanwhile', mia, 'select public.use_sound($1)', [row.id], /isn’t there/)
  await p.evaluate(`import('/src/sounds/open.ts').then(m => m.closeSounds())`)
  await p.evaluate(`import('/src/community/Inbox.tsx').then(m => m.openInbox())`)
  await p.waitForSelector('.tp-apps audio')
  ok('the owner can listen and reads why', (await p.textContent('.tp-apps'))!.includes('my song'))
  await d.shot('sd-inbox' + (phone ? '-m' : ''))
  await p.click('.tp-apps .pri')
  ok('and lets it up again', (await toast('It’s up.')) && (await d.until('true')) && (await found(mia)) === 1)
  await as(id, `select public.settle_report('sound', $1, true)`, [row.id])
  ok(
    'taking it down counts against whoever shared it',
    (await sql('select n from private.strikes where person = $1', [id]))[0].n === 1 && (await found(null)) === 0,
  )
  // ---- what the server refuses ----
  const put = (who: string, x: string) => sql(`insert into storage.objects (bucket_id, name) values ('sounds', $1)`, [`${who}/${x}.m4a`])
  const s1 = crypto.randomUUID(),
    call = 'select public.share_sound($1, $2, $3, $4, $5, $6, $7) r'
  await no('no file, no sound', mia, call, [s1, 'x', 'beat', [], 2, [], true], /didn’t arrive/)
  await put(mia, s1)
  await no('not without saying it’s theirs', mia, call, [s1, 'x', 'beat', [], 2, [], false], /permission to share/)
  await no('nothing longer than four minutes', mia, call, [s1, 'x', 'beat', [], 900, [], true], /check constraint/)
  await no('signed out can’t share', null, call, [s1, 'x', 'beat', [], 2, [], true], /permission denied/)
  await no('the table can’t be read around the rules', mia, 'select * from public.sounds', [], /permission denied/)
  await no('or written', mia, `update public.sounds set uses = 999`, [], /permission denied/)
  await no(
    'files only go into your own folder',
    mia,
    `insert into storage.objects (bucket_id, name) values ('sounds', $1)`,
    [`${id}/${s1}.m4a`],
    /row-level security/,
  )
  const linky = (await as(mia, call, [s1, 'get it at spam.com', 'beat', ['a', 'a', '<b>'], 2, [], true]))[0].r
  ok('a name with a link waits for the owner', linky.hidden && linky.flag === 'link' && linky.tags.join() === 'a,b', linky)
  await no('nobody else can delete it', (await L.back.person('Zed')).user.id, 'select public.drop_sound($1)', [s1], /isn’t there/)
  await as(mia, `select public.add_profile('Mia Beats', 'miabeats')`)
  const s2 = crypto.randomUUID()
  await put(mia, s2)
  const byFace = (await as(mia, call, [s2, 'soft rain', 'effect', [], 2, [], true]))[0].r
  await as(
    mia,
    `select public.use_profile((select (x ->> 'id')::uuid from jsonb_array_elements(public.my_profiles()) x where x ->> 'username' = 'mia'))`,
  )
  const later = (await as(null, `select public.find_sounds('miabeats') l`))[0].l
  ok('a sound stays with the profile that shared it', byFace.by === 'Mia Beats' && later.length === 1 && later[0].by === 'Mia Beats', later)
  await as(id, 'select public.block_person($1, true)', [mia])
  ok('blocked people’s sounds aren’t shown', (await as(id, `select public.find_sounds('soft rain') l`))[0].l.length === 0)
  // ---- deleting your own ----
  await open(m)
  await m.page.click('.sd-kinds button:has-text("Yours")')
  await m.page.click('[aria-label="Delete soft rain"]')
  await m.page.click('.sd-list .bad')
  ok(
    'your own can be deleted, file and all',
    (await m.until(`!document.querySelector('[aria-label="Delete soft rain"]')`)) &&
      (await sql('select 1 from public.sounds where id = $1', [s2])).length === 0 &&
      (await sql(`select 1 from storage.objects where name like $1`, [`%${s2}%`])).length === 0,
  )
  // ---- from the studio ----
  await d.page.evaluate(
    `Promise.all([import('/src/community/Inbox.tsx'), import('/src/studio/store.ts')]).then(([, s]) => s.openSong(s.newBeat(), 'beat'))`,
  )
  await d.page.keyboard.press('Escape')
  await d.until(`!!document.querySelector('.stu, .au, .studio')`)
  await d.page.evaluate(`import('/src/studio/store.ts').then(s => s.put({ out: true }))`)
  await d.page.click('button:has-text("Share so others can use it")')
  ok('a song from the studio goes straight to sharing', await d.until(`!!document.querySelector('.sd-file.got')`, 60000))
  ok('no errors on screen', L.errors.length === 0, L.errors)
} catch (e) {
  ok('ran to the end', false, (e as Error).stack)
} finally {
  const bad = end()
  await L.close()
  process.exit(bad ? 1 : 0)
}
