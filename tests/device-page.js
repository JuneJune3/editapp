// Runs inside the real app on a phone (Android WebView or iPhone Safari) and uses it by pressing its buttons.
async function deviceTest(clip, song) {
  const log = [],
    wait = ms => new Promise(r => setTimeout(r, ms)),
    $ = s => document.querySelector(s),
    byText = (s, t) => [...document.querySelectorAll(s)].find(e => e.textContent.trim().startsWith(t))
  const until = async (n, f, ms = 40000) => {
    const t = Date.now()
    while (Date.now() - t < ms) {
      const v = f()
      if (v) {
        log.push('ok   ' + n)
        return v
      }
      await wait(150)
    }
    log.push('FAIL ' + n + ' | ' + document.body.innerText.slice(0, 160).replace(/\n/g, ' / '))
    throw new Error(n)
  }
  const errs = []
  addEventListener('error', e => errs.push(e.message))
  for (const k of ['error', 'warn']) {
    const f = console[k]
    console[k] = (...a) => {
      log.push(
        'console ' +
          a
            .map(x => x?.message ?? String(x))
            .join(' ')
            .slice(0, 300),
      )
      f.apply(console, a)
    }
  }
  addEventListener('unhandledrejection', e => errs.push(String(e.reason)))
  let give = null
  const click = HTMLInputElement.prototype.click
  HTMLInputElement.prototype.click = function () {
    if (this.type !== 'file' || !give) return click.call(this)
    const d = new DataTransfer()
    for (const f of give) d.items.add(f)
    this.files = d.files
    this.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const file = (b, n, t) => new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type: t }),
    video = file(clip, 'clip.mp4', 'video/mp4'),
    wav = file(song, 'beat.wav', 'audio/wav')
  try {
    const has = k => {
      try {
        return typeof globalThis[k] !== 'undefined'
      } catch {
        return false
      }
    }
    log.push('info ' + navigator.userAgent)
    log.push(
      'info decoder ' +
        has('VideoDecoder') +
        ', encoder ' +
        has('VideoEncoder') +
        ', audio decoder ' +
        has('AudioDecoder') +
        ', safe top ' +
        getComputedStyle(document.documentElement).getPropertyValue('--sat'),
    )
    if (!$('.m-home')) {
      ;(await until('asks which style', () => byText('.opts button', 'Mobile style'))).click()
    }
    ;(await until('mobile home', () => $('.m-new'))).click()
    ;(await until('new project form', () => byText('.m-newp button', 'Create'))).click()
    const addB = await until('empty editor', () => $('.m-first'))
    give = [video]
    addB.click()
    await until('clip imported', () => $('.m-clip.main'))
    const cv = $('.m-stage canvas'),
      px = () => {
        const c = document.createElement('canvas')
        c.width = c.height = 8
        const x = c.getContext('2d')
        x.drawImage(cv, 0, 0, 8, 8)
        return [...x.getImageData(0, 0, 8, 8).data].filter((v, i) => i % 4 < 3 && v > 60).length
      }
    const f0 = Date.now()
    try {
      await until('picture is drawn', () => new Promise(r => requestAnimationFrame(r)) && px() > 20, 45000)
      log.push('info first picture after ' + (Date.now() - f0) + ' ms')
    } catch (e) {
      log.push('info toast: ' + ($('.toast')?.textContent ?? 'none'))
    }
    const toRoot = async () => {
      for (let i = 0; i < 4 && $('.m-tools .bk'); i++) {
        $('.m-tools .bk').click()
        await wait(350)
      }
    }
    await wait(500)
    await toRoot()
    give = [wav]
    ;(await until('main tools', () => byText('.m-tools button', 'Audio'))).click()
    ;(await until('sound tools', () => byText('.m-tools button', 'Songs'))).click()
    ;(await until('sound sheet', () => byText('.m-sheet button', 'Song from'))).click()
    await until('song imported', () => $('.m-clip.audio'))
    await wait(500)
    ;(await until('beats tool', () => byText('.m-tools button', 'Beats'))).click()
    ;(await until('beat sheet', () => byText('.m-sheet button', 'Find beats'))).click()
    await until('beats marked', () => /\d+ beats are marked/.test($('.m-sheet')?.textContent ?? ''))
    $('.m-sheet .ok').click()
    await wait(800)
    await toRoot()
    ;(await until('back to the tools', () => byText('.m-tools button', 'Effects'))).click()
    ;(await until('effect tools', () => byText('.m-tools button', 'Video effects'))).click()
    ;(await until('effects sheet', () => byText('.m-tile', 'Impact shake'))).click()
    await wait(800)
    $('.m-sheet .ok').click()
    await wait(800)
    await toRoot()
    ;(await until('text tool', () => byText('.m-tools button', 'Text'))).click()
    ;(await until('text tools', () => byText('.m-tools button', 'Add text'))).click()
    await until('text sheet', () => $('#textbox'))
    await wait(900)
    $('.m-sheet .ok').click()
    await wait(300)
    const t0 = $('.m-tr .tm').textContent
    $('.m-tr .play').click()
    const seen = []
    for (let i = 0; i < 10; i++) {
      await wait(300)
      seen.push(
        $('.m-tr .tm').textContent.slice(0, 7) +
          '@' +
          Math.round($('.m-tl').scrollLeft) +
          '/' +
          Math.round($('.m-clip.main')?.getBoundingClientRect().left ?? -999),
      )
    }
    log.push('info timeline ' + seen.join(' '))
    {
      const c = $('.m-in'),
        g = Math.abs(c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft) + $('.m-tl').scrollLeft - innerWidth / 2)
      log.push((g < 2 ? 'ok   ' : 'FAIL ') + 'timeline keeps its place while playing (' + g.toFixed(1) + ')')
    }
    const t1 = $('.m-tr .tm').textContent
    $('.m-tr .play').click()
    log.push((new Set(seen).size > 2 ? 'ok   ' : 'FAIL ') + 'plays: ' + t0 + ' to ' + t1)
    await wait(5000)
    $('.m-top .ex').click()
    ;(await until('export sheet', () => byText('.m-steps button', '480p'))).click()
    await wait(100)
    const s = Date.now()
    ;(await until('export button', () => byText('.m-sheet button', 'Export video'))).click()
    await until('exported', () => document.body.innerText.includes('Your video is ready'), 400000)
    log.push('info export took ' + Math.round((Date.now() - s) / 1000) + ' s: ' + $('.m-exp p').textContent)
    await wait(1200)
    ;(await until('done button', () => byText('.m-exp button', 'Done'))).click()
    await wait(200)
    $('.m-top button').click()
    await until('project is in the list', () => $('.m-proj img'))
    await wait(500)
    $('.m-proj .t').click()
    await until('project opens again', () => $('.m-clip.main'))
    await wait(3000)
    log.push('info missing clips: ' + document.querySelectorAll('.m-lost').length + ', toast: ' + ($('.toast')?.textContent ?? 'none'))
    $('.m-top button').click()
    await until('back home', () => $('.m-proj'))
  } catch (e) {
    log.push('STOP ' + e.message)
  }
  if (errs.length) log.push('page errors: ' + errs.slice(0, 5).join(' | '))
  return log
}
