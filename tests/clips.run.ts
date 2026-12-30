// My clips: saving finished videos on the device, choosing when they post or how far apart, posting by hand, reminders, and YouTube staying closed until Google allows it.
import { checker, lab } from './stack/lab'
const { ok, end } = checker(),
  L = await lab(),
  sql = (q: string, v: unknown[] = []) => L.back.pool.query(q, v).then(r => r.rows)
const T = (d: any, s: string) => d.page.textContent(s).then((x: string | null) => x ?? '')
const store = (d: any) => d.use('ai/myclips.ts', (m: any) => m.useClips.getState().clips)
const local = (ms: number) => {
  const d = new Date(ms),
    p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
/** Three short edits in one project, the way the clip finder makes them. */
const project = (d: any, names: string[]) =>
  d.use(
    'ui/library.ts',
    async (m: any, names: string[], ea: any) => {
      const F = await import('/src/core/factory.ts' as any),
        p = F.mkProject('Podcast', { name: 'Main', w: 1080, h: 1920, fps: 30, dur: 0.5, work: [0, 0.5], auto: true })
      const ids: string[] = names.map((n, i) => {
        const c = F.mkComp({ name: n, w: 1080, h: 1920, fps: 12, dur: 0.5, bg: [i * 0.3, 0.2, 0.6], auto: false })
        const t = F.mkLayer('text', c, { name: n, in: 0, start: 0, out: 0.5 })
        t.text.text = n
        c.layers.push(t)
        p.comps[c.id] = c
        p.order.push(c.id)
        return c.id
      })
      m.openNew(p)
      await m.flush()
      await new Promise(r => setTimeout(r, 300))
      const C = await import('/src/ai/myclips.ts' as any),
        P = await import('/src/ai/posting.ts' as any)
      const saved = C.addClips(
        ids.map((id, i) => ({
          comp: id,
          project: p.id,
          from: p.name,
          title: names[i],
          caption: names[i] + ' #podcast',
          w: 1080,
          h: 1920,
          dur: 0.5,
        })),
      )
      void P.makeFiles(saved)
      return { saved, lib: p.id }
    },
    names,
  )
const made = (d: any, n: number) =>
  d.until(`import('/src/ai/myclips.ts').then(m => m.useClips.getState().clips.filter(c => c.bytes > 0 && c.thumb).length === ${n})`, 60000)
try {
  const a = await L.device('June'),
    b = await L.device('Kai', { phone: true })
  // ---- an empty tab, on both layouts ----
  await a.page.click('.hm-tabs button:has-text("Clips")')
  ok('the home screen has a Clips tab', /kept here/.test(await T(a, '.k-none')))
  await a.shot('clips-empty')
  await b.page.tap('.hm-tabs button:has-text("Clips")')
  await b.page.waitForSelector('.k-none')
  await b.shot('clips-empty-m')
  // ---- saving ----
  const j = await project(a, ['The big reveal', 'He said what', 'One tip that works'])
  await a.use('ai/ClipsTab.tsx', (m: any) => m.openClips())
  ok('they’re saved one by one while you work', await a.until(`!!document.querySelector('.k-making')`))
  await a.shot('clips-making')
  ok('all three get a finished video and a picture', await made(a, 3), await store(a))
  await a.page.waitForTimeout(400)
  await a.shot('clips-sheet')
  const kinds = await a.use('ai/myclips.ts', async (m: any) => {
    const b = await m.clipFile(m.useClips.getState().clips[0].id)
    return [b.type, b.size, new TextDecoder().decode(new Uint8Array(await b.slice(4, 8).arrayBuffer()))]
  })
  ok('it’s a real MP4', kinds[0] === 'video/mp4' && (kinds[1] as number) > 1000 && kinds[2] === 'ftyp', kinds)
  await a.page.keyboard.press('Escape')
  await a.run(ea => ea.set({ view: 'home' }))
  await a.page.waitForSelector('.k-grid')
  ok(
    'the tab shows every clip',
    (await a.page.locator('.k-grid li').count()) === 3 && /3 clips, .*kept on this device/.test(await T(a, '.k-foot')),
  )
  await a.shot('clips-home')
  await a.page.reload()
  await a.page.waitForSelector('.hm-tabs')
  await a.page.click('.hm-tabs button:has-text("Clips")')
  ok('and they’re still there after closing the app', (await a.page.locator('.k-grid img').count()) === 3)
  // ---- when they post: how far apart ----
  await a.page.click('.k-bar button:has-text("Plan posts")')
  await a.page.waitForSelector('.pl-list li')
  const start = local(Date.now() + 864e5).slice(0, 11) + '18:00'
  await a.page.fill('.pl-row input[type=datetime-local]', start)
  await a.page.selectOption('.pl-row select', '3h')
  await a.page.waitForTimeout(200)
  const times = () => a.page.evaluate(`[...document.querySelectorAll('.pl-list input')].map(x => x.value)`) as Promise<string[]>,
    ms = (x: string) => new Date(x).getTime()
  let t = await times()
  ok('every 3 hours', t[0] === start && ms(t[1]) - ms(t[0]) === 3 * 36e5 && ms(t[2]) - ms(t[1]) === 3 * 36e5, t)
  await a.shot('clips-plan')
  await a.page.selectOption('.pl-row select', 'custom')
  await a.page.fill('.pl-own input', '5')
  await a.page.selectOption('.pl-own select', 'd')
  await a.page.waitForTimeout(200)
  t = await times()
  ok('or any gap you like', t[0] === start && t[1].slice(11) === '18:00' && Math.round((ms(t[1]) - ms(t[0])) / 864e5) === 5, t)
  const one = local(Date.now() + 40 * 864e5).slice(0, 11) + '07:15'
  await a.page.fill('.pl-list li:nth-child(2) input', one)
  await a.page.waitForTimeout(150)
  t = await times()
  ok('a single time can be changed', t[1] === one && t[0] === start, t)
  const order = await a.page.evaluate(`[...document.querySelectorAll('.pl-list b')].map(x => x.textContent).join()`)
  ok('in the order they were found', order === 'The big reveal,He said what,One tip that works', order)
  // ---- or days and times ----
  await a.page.click('.pl .m-seg button:has-text("Days and times")')
  await a.page.waitForSelector('.pl-days')
  await a.page.waitForTimeout(200)
  t = await times()
  ok(
    'days and times fill up in order',
    t.length === 3 &&
      t.every(x => ['12:00', '18:00'].includes(x.slice(11)) && ![0, 6].includes(new Date(x).getDay())) &&
      [...t].sort().join() === t.join(),
    t,
  )
  await a.page.click('.pl-days [aria-label=Saturday]')
  await a.page.click('.pl-times .c-b')
  await a.page.waitForTimeout(150)
  await a.shot('clips-plan-days')
  t = await times()
  await a.page.click('.c-sheet footer .pri')
  await a.until(`!!document.querySelector('.cal')`)
  await a.page.waitForTimeout(300)
  await a.shot('clips-month')
  await a.page.click('.k-line .m-seg button:has-text("List")')
  ok(
    'planned clips are on the schedule',
    (await a.until(`document.querySelectorAll('.k-plan .k-row').length === 3`)) && (await store(a)).every((c: any) => t.includes(c.at)),
  )
  await a.page.waitForTimeout(300)
  await a.shot('clips-schedule')
  const again = await a.use(
    'ai/schedtime.ts',
    (m: any, taken: string[]) => m.slots(1, [1, 2, 3, 4, 5, 6], ['12:00', '18:00', '20:00'], taken)[0],
    t,
  )
  ok('the next ones go around the times already taken', !t.includes(again), again)
  await a.page.reload()
  await a.page.waitForSelector('.hm-tabs')
  await a.page.evaluate(`import('/src/ai/ClipsTab.tsx').then(m => m.openSchedule())`)
  await a.page.waitForSelector('.k-plan')
  await a.page.fill('.k-plan li:first-child input', start)
  ok(
    'and can be moved from the schedule',
    await a.until(`import('/src/ai/myclips.ts').then(m => m.useClips.getState().clips.some(c => c.at === '${start}'))`),
  )
  // ---- the month: drag a clip to another day, or tap it and the day ----
  await a.page.click('.k-line .m-seg button:has-text("Month")')
  await a.page.waitForSelector('.cal-c')
  const day = (id: string) => store(a).then((l: any[]) => l.find(c => c.id === id).at),
    find = () =>
      a.page.evaluate(
        `import('/src/ai/myclips.ts').then(m => { const c = m.useClips.getState().clips.filter(c => c.at && !c.posted).sort((x, y) => x.at.localeCompare(y.at))[0]; return [c.id, c.at, c.title] })`,
      ) as Promise<string[]>
  const [mid, was, name] = await find(),
    far = local(new Date(was).getTime() + 2 * 864e5).slice(0, 10)
  if (!(await a.page.locator(`[data-day="${was.slice(0, 10)}"]`).count())) await a.page.click('.cal-h [aria-label="Next month"]')
  await a.page.locator(`[data-day="${was.slice(0, 10)}"]`).scrollIntoViewIfNeeded()
  await a.page.locator(`[data-day="${far}"]`).scrollIntoViewIfNeeded()
  const from = (await a.page.locator(`.cal-c[title^="${name}"]`).boundingBox())!,
    to = (await a.page.locator(`[data-day="${far}"]`).boundingBox())!
  await a.page.mouse.move(from.x + 10, from.y + 14)
  await a.page.mouse.down()
  await a.page.mouse.move(from.x + 40, from.y + 24, { steps: 4 })
  await a.page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 })
  await a.page.waitForTimeout(120)
  await a.shot('clips-drag')
  await a.page.mouse.up()
  ok('a clip can be dragged to another day and keeps its time', (await day(mid)) === far + was.slice(10), [was, await day(mid), far])
  ok('nothing is left behind on the screen', (await a.page.locator('.cal-ghost').count()) === 0)
  await a.page.click(`.cal-c[title^="${name}"]`)
  await a.page.waitForTimeout(150)
  await a.shot('clips-held')
  await a.page.click(`[data-day="${was.slice(0, 10)}"]`)
  ok('or tapped back', (await day(mid)) === was, [was, await day(mid)])
  await a.page.click('.k-line .m-seg button:has-text("List")')
  // ---- best times, and your own calendar ----
  const best = await a.use('ai/schedtime.ts', (m: any) => m.bestSlots(7, 'youtube', 1, [], new Date('2026-12-28T08:00')))
  ok(
    'best times follow the study',
    best.join() ===
      '2026-12-28T20:00,2026-12-29T20:00,2026-12-30T19:00,2026-12-31T19:00,2027-01-01T16:00,2027-01-02T19:00,2027-01-03T19:00',
    best,
  )
  const [ics] = await Promise.all([a.page.waitForEvent('download'), a.page.click('button:has-text("Add to my calendar")')]),
    text = await (await import('node:fs')).promises.readFile((await ics.path())!, 'utf8')
  ok(
    'the plan goes into your calendar',
    ics.suggestedFilename() === 'EditApp posts.ics' &&
      (text.match(/BEGIN:VEVENT/g) ?? []).length === 3 &&
      text.includes('BEGIN:VALARM') &&
      text.split('\r\n').every((l: string) => new TextEncoder().encode(l).length <= 75),
    text.slice(0, 300),
  )
  // ---- one clip ----
  await a.page.click('.k-plan li:first-child .k-n')
  await a.page.waitForSelector('.k1 video')
  await a.page.waitForTimeout(400)
  await a.shot('clips-one')
  ok('you can watch it and change its words', !!(await a.page.getAttribute('.k1 video', 'src'))?.startsWith('blob:'))
  await a.page.fill('.k1-f input >> nth=0', 'Wait for it')
  await a.page.fill('.k1-f textarea', 'the ending #fyp')
  const cid = (await store(a)).find((c: any) => c.title === 'Wait for it').id
  await a.page.evaluate(`window.opened = []; window.open = (u) => { window.opened.push(u); return null }`)
  const [dl] = await Promise.all([a.page.waitForEvent('download'), a.page.click('.k1-post button:has-text("TikTok")')])
  ok(
    'posting by hand saves the video and opens the site',
    dl.suggestedFilename() === 'Wait for it.mp4' &&
      ((await a.page.evaluate('window.opened')) as string[])[0] === 'https://www.tiktok.com/tiktokstudio/upload',
    dl.suggestedFilename(),
  )
  const said = await a.page.evaluate('navigator.clipboard.readText()')
  ok('with the caption copied', said === 'Wait for it\nthe ending #fyp', said)
  await a.page.click('.k1-ask .pri')
  ok(
    '“Yes” marks it as posted',
    (await a.until(`document.querySelector('.k1 .k-ok')?.textContent.startsWith('Posted')`)) &&
      (await store(a)).find((c: any) => c.id === cid).posted === 'hand',
  )
  await a.shot('clips-posted')
  await a.page.click('.k1-more button:has-text("Open the edit")')
  ok(
    'the edit opens again, right at that clip',
    await a.until(
      `ea.get().view === 'edit' && ea.get().lib === '${j.lib}' && ea.get().comp === '${(await store(a)).find((c: any) => c.id === cid).comp}'`,
    ),
  )
  // ---- keeping any edit ----
  const n0 = (await store(a)).length
  await a.page.click('nav button:has-text("File")')
  await a.page.click('.menu >> text=Save to my clips')
  await a.page.waitForSelector('.k')
  ok(
    'any edit can be saved from the menu',
    await a.until(`import('/src/ai/myclips.ts').then(m => m.useClips.getState().clips.length === ${n0 + 1})`),
  )
  await a.until(`import('/src/ai/posting.ts').then(m => !m.useMaking.getState().id)`, 30000)
  await a.page.keyboard.press('Escape')
  await a.use('ai/posting.ts', (m: any) => m.saveOpenEdit())
  await a.until(`import('/src/ai/posting.ts').then(m => !m.useMaking.getState().id)`, 30000)
  ok('saving it again replaces it', (await store(a)).length === n0 + 1)
  // ---- reminders ----
  await a.use(
    'ai/myclips.ts',
    (m: any, at: string) => {
      const c = m.useClips.getState().clips.find((c: any) => !c.posted && c.at)
      m.patchClip(c.id, { at, told: false })
    },
    local(Date.now() - 60e3),
  )
  ok(
    'it says when it’s time to post',
    await a.until(`[...document.querySelectorAll('.toast')].some(x => /Time to post/.test(x.textContent))`, 40000),
  )
  await a.shot('clips-time')
  await a.page.click('.toast button:has-text("Post")')
  ok('and takes you to that clip', await a.until(`!!document.querySelector('.k1')`))
  await a.page.keyboard.press('Escape')
  await a.page.keyboard.press('Escape')
  // ---- a deleted project keeps its videos; a deleted clip takes its file ----
  await a.use(
    'ui/library.ts',
    (m: any, id: string, ea: any) => {
      ea.set({ view: 'home', lib: null })
      return m.remove(id)
    },
    j.lib,
  )
  ok(
    'deleting the project keeps the finished videos',
    (await a.use('ai/myclips.ts', (m: any) => Promise.all(m.useClips.getState().clips.map((c: any) => m.clipFile(c.id))))).every(Boolean),
  )
  await a.page.reload()
  await a.page.waitForSelector('.hm-tabs')
  await a.page.click('.hm-tabs button:has-text("Clips")')
  await a.page.click('.k-grid li:first-child button')
  await a.page.waitForSelector('.k1 video')
  await a.page.click('.k1-more button:has-text("Open the edit")')
  ok(
    'and opening the edit brings a deleted project back',
    await a.until(`[...document.querySelectorAll('.toast')].some(x => /back in your projects/.test(x.textContent))`),
  )
  await a.page.waitForTimeout(600)
  await a.page.evaluate(`window.ea.set({ view: 'home', lib: null })`)
  await a.page.waitForSelector('.hm-tabs')
  await a.page.click('.hm-tabs button:has-text("Clips")').catch(() => {})
  await a.page.click('.k-grid li:first-child button')
  await a.page.waitForSelector('.k1 video')
  const gone = (await store(a))[0].id
  await a.page.click('.k1-more .bad')
  await a.page.click('.k1-ask .pri')
  ok(
    'deleting a clip frees its space',
    await a.until(
      `import('/src/ai/myclips.ts').then(async m => !m.useClips.getState().clips.some(c => c.id === '${gone}') && !(await m.clipFile('${gone}')))`,
    ),
  )
  // ---- on a phone: the share sheet ----
  await project(b, ['Clip one', 'Clip two'])
  await made(b, 2)
  await b.use('ai/ClipsTab.tsx', (m: any) => m.openClips())
  await b.page.waitForSelector('.k-grid img')
  await b.page.waitForTimeout(300)
  await b.shot('clips-m')
  await b.page.evaluate(`navigator.canShare = () => true; navigator.share = async x => { window.shared = x }`)
  await b.page.tap('.k-grid li:first-child button')
  await b.page.waitForSelector('.k1 video')
  await b.page.waitForTimeout(300)
  await b.shot('clips-one-m')
  await b.page.tap('.k1-post .pri')
  ok(
    'a phone hands the video to the app you pick',
    await b.until(`window.shared?.files[0].name === 'Clip two.mp4' || window.shared?.files[0].name === 'Clip one.mp4'`),
  )
  await b.page.waitForSelector('.k1-ask')
  await b.page.tap('.k1-ask .c-b:not(.pri)')
  await b.page.keyboard.press('Escape')
  await b.page.tap('.k-bar button:has-text("Plan posts")')
  await b.page.waitForSelector('.pl-list li')
  await b.page.waitForTimeout(200)
  await b.shot('clips-plan-m')
  await b.page.tap('.c-sheet footer .pri')
  await b.page.waitForSelector('.cal')
  await b.page.waitForTimeout(300)
  await b.shot('clips-month-m')
  await b.page.tap('.k-line .m-seg button:has-text("List")')
  await b.page.waitForSelector('.k-plan')
  await b.page.waitForTimeout(300)
  await b.shot('clips-schedule-m')
  await b.page.keyboard.press('Escape')
  await b.run(ea => ea.set({ view: 'home' }))
  await b.page.waitForSelector('.m-home .k')
  await b.shot('clips-home-m')
  // ---- the old schedule moves over ----
  const old = await b.use('ui/platform.ts', async (m: any) => {
    await m.setData('post-queue', [{ id: 'q1', comp: 'x', title: 'From before', caption: 'hi', at: '2027-03-01T10:00', status: 'planned' }])
    const C = await import('/src/ai/myclips.ts' as any)
    await C.loadClips()
    await C.loadClips()
    return [C.useClips.getState().clips.filter((c: any) => c.id === 'q1'), await m.getData('post-queue', null)]
  })
  ok('posts from the old schedule are kept, once', old[0].length === 1 && old[0][0].at === '2027-03-01T10:00' && old[1] === null, old)
  // ---- YouTube, closed and open ----
  await b.signIn('Kai')
  await b.page.waitForTimeout(800)
  ok('nobody is offered YouTube before Google allows it', !(await b.page.locator('.k-yt').count()))
  await a.signIn('June Lee', 'junejuneeditz@gmail.com')
  await a.use('ai/ClipsTab.tsx', (m: any) => m.openSchedule())
  ok('except the owner, who hears why', await a.until(`document.querySelector('.k-yt .k-sw')?.textContent.includes('private, for good')`))
  await a.page.waitForTimeout(200)
  await a.shot('clips-yt-owner')
  await a.page.click('.k-sw input')
  ok(
    'one switch opens it for everyone',
    (await a.until(`import('/src/ai/youtube.ts').then(m => m.useYouTube.getState().open)`)) &&
      (await sql(`select v from private.config where k = 'switch_youtube'`))[0].v === 'yes',
  )
  await b.use('ai/youtube.ts', (m: any) => m.loadSwitches())
  await b.use('ai/ClipsTab.tsx', (m: any) => m.openSchedule())
  ok('and then they can connect', await b.until(`document.querySelector('.k-yt')?.textContent.includes('Connect YouTube')`))
  await b.shot('clips-yt-m')
  // ---- uploading with a stand-in for Google ----
  const seen: any[] = []
  await b.cx.route('https://www.googleapis.com/upload/youtube/v3/videos**', async (r: any) => {
    const q = r.request()
    if (q.method() === 'POST') {
      seen.push(q.postDataJSON())
      return r.fulfill({
        status: 200,
        headers: {
          location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=1',
          'access-control-expose-headers': 'location',
          'access-control-allow-origin': '*',
        },
        body: '',
      })
    }
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"id":"v1"}' })
  })
  let revoked = 0
  await b.cx.route('https://oauth2.googleapis.com/revoke**', (r: any) => {
    revoked++
    return r.fulfill({ status: 200, body: '' })
  })
  await b.use('ui/platform.ts', async (m: any) => {
    const S = await import('/src/cloud/supa.ts' as any)
    await m.setData('google-token', { t: 'tok', at: Date.now(), user: S.me().id })
    await m.setData('yt-connected', true)
  })
  await b.page.keyboard.press('Escape')
  await b.page.evaluate(`localStorage.setItem('clips-cal', 'list')`)
  await b.use('ai/ClipsTab.tsx', (m: any) => {
    const c = 0
    void c
    m.openSchedule()
  })
  ok('connected, it can send them all', await b.until(`!!document.querySelector('.k-yt .pri')`, 20000))
  await b.shot('clips-yt-on-m')
  await b.page.tap('.k-plan li:first-child .k-n')
  await b.page.waitForSelector('.k1-yt')
  await b.page.locator('.k1-yt').scrollIntoViewIfNeeded()
  await b.page.waitForTimeout(200)
  await b.shot('clips-one-yt-m')
  ok(
    'uploading asks who can see it and shows YouTube’s terms',
    /YouTube’s Terms/.test(await T(b, '.k1-yt')) && (await b.page.locator('.k1-yt select option').count()) === 3,
  )
  await b.page.tap('.k1-yt .c-b.pri')
  ok(
    'it goes up with its time',
    (await b.until(`document.querySelector('.k1 .k-ok')?.textContent.startsWith('On YouTube')`)) &&
      seen[0]?.status.privacyStatus === 'private' &&
      !!seen[0]?.status.publishAt &&
      seen[0].snippet.description.endsWith('#podcast'),
    seen[0],
  )
  await b.page.keyboard.press('Escape')
  await b.page.tap('.k-yt .c-link')
  ok(
    'disconnecting tells Google too',
    (await b.until(`!!document.querySelector('.k-yt button:not(.c-link)')?.textContent.includes('onnect YouTube')`, 20000)) &&
      revoked === 1,
    revoked,
  )
  ok('no errors on any screen', !L.errors.length, L.errors.slice(0, 5))
} catch (e) {
  ok('ran to the end', false, e)
  console.log((e as Error).stack?.slice(0, 900))
  for (const [i, c] of L.browser.contexts().entries())
    for (const p of c.pages()) await p.screenshot({ path: `/tmp/shots/stop-${i}.png` }).catch(() => {})
}
await L.close()
process.exit(end() ? 1 : 0)
