// Drives Safari in the iPhone simulator through Apple's own WebDriver.
import { readFileSync, writeFileSync } from 'fs'
import { spawn } from 'child_process'
const drv = spawn('safaridriver', ['-p', '4444'], { stdio: 'inherit' })
drv.on('exit', c => console.log('driver stopped', c))
for (let i = 0; i < 60; i++) {
  if (
    await fetch('http://localhost:4444/status').then(
      () => true,
      () => false,
    )
  )
    break
  await new Promise(r => setTimeout(r, 2000))
}
const call = async (m, p, b) => {
  const r = await fetch('http://localhost:4444' + p, {
      method: m,
      headers: { 'content-type': 'application/json' },
      body: b ? JSON.stringify(b) : undefined,
    }),
    j = await r.json()
  if (j.value?.error) throw new Error(j.value.error + ': ' + j.value.message)
  return j.value
}
const make = () =>
  call('POST', '/session', {
    capabilities: {
      alwaysMatch: { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceType': 'iPhone' },
    },
  })
let s
for (let i = 0; i < 4 && !s; i++)
  s = await make().catch(e => {
    console.log('try again:', e.message.slice(0, 80))
  })
if (!s) process.exit(1)
const S = '/session/' + s.sessionId
console.log(JSON.stringify(s.capabilities))
let fail = 1
try {
  await call('POST', S + '/timeouts', { script: 600000, pageLoad: 60000 })
  await call('POST', S + '/url', { url: process.env.URL })
  await new Promise(r => setTimeout(r, 6000))
  const shot = async n => writeFileSync(`shots/ios-${n}.png`, Buffer.from(await call('GET', S + '/screenshot'), 'base64'))
  await shot(1)
  const b = f => readFileSync('tests/media/' + f).toString('base64')
  await call('POST', S + '/execute/sync', {
    script: `window.__log=null; (${readFileSync('tests/device-page.js', 'utf8').replace(/^\/\/.*\n/, '')})(arguments[0], arguments[1]).then(l => { window.__log = l })`,
    args: [b('clip.mp4'), b('beat.wav')],
  })
  let log = null
  for (let i = 2; i < 70 && !log; i++) {
    await new Promise(r => setTimeout(r, 8000))
    if (i < 10) await shot(i)
    log = await call('POST', S + '/execute/sync', { script: 'return window.__log', args: [] })
  }
  console.log((log ?? ['STOP timed out']).join('\n'))
  await shot('end')
  // a real tap, because iPhones only allow sound after one
  const js = (script, args = []) => call('POST', S + '/execute/sync', { script, args }),
    tap = async css => {
      const el = await call('POST', S + '/element', { using: 'css selector', value: css })
      await call('POST', S + '/element/' + Object.values(el)[0] + '/click', {})
    },
    nap = ms => new Promise(r => setTimeout(r, ms))
  const quick = async css => {
    const b = await js(
      'const b = document.querySelector(arguments[0]).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]',
      [css],
    )
    await call('POST', S + '/actions', {
      actions: [
        {
          type: 'pointer',
          id: 'f',
          parameters: { pointerType: 'touch' },
          actions: [
            { type: 'pointerMove', duration: 0, x: Math.round(b[0]), y: Math.round(b[1]) },
            { type: 'pointerDown', button: 0 },
            { type: 'pause', duration: 40 },
            { type: 'pointerUp', button: 0 },
          ],
        },
      ],
    })
  }
  await js(
    "window.__w = []; const f = console.warn; console.warn = (...a) => { window.__w.push(a.join(' ')); f.apply(console, a) }; for (const t of ['pointerdown', 'pointerup', 'touchend', 'pointercancel', 'contextmenu', 'click']) addEventListener(t, e => window.__w.push(Math.round(performance.now()) + ' ' + t + ' ' + e.target.tagName + '.' + e.target.className + ' ' + Math.round(e.clientX) + ',' + Math.round(e.clientY)), true)",
  )
  await tap('.m-proj .t')
  for (let i = 0; i < 20 && !(await js("return !!document.querySelector('.m-tr .play')")); i++) {
    await nap(2000)
    if (i === 5) await quick('.m-proj .n').catch(e => console.log('quick', e.message))
    if (i === 11) await quick('.m-proj .t').catch(() => {})
  }
  await nap(3000)
  await shot('open')
  console.log(
    'state',
    JSON.stringify(
      await js(
        "const b = document.querySelector('.m-proj .t')?.getBoundingClientRect(); return [document.body.innerText.slice(0, 80), window.__w, b && [b.x, b.y, b.width, b.height], innerWidth, innerHeight, visualViewport.offsetTop, visualViewport.scale, document.querySelector('.toast')?.textContent]",
      ),
    ),
  )
  await tap('.m-tr .play')
  await nap(1500)
  if (/^0:00\.0/.test(await js("return document.querySelector('.m-tr .tm').textContent"))) await quick('.m-tr .play')
  await nap(3000)
  const now = await js("return [document.querySelector('.m-tr .tm').textContent, window.__w]")
  await shot('play')
  const good = /^0:0[1-9]/.test(now[0]) && !now[1].some(x => /Sound/.test(x))
  log?.push((good ? 'ok   ' : 'FAIL ') + 'plays with sound after a real tap: ' + JSON.stringify(now))
  console.log(log?.at(-1))
  fail = !log || log.some(l => /^(FAIL|STOP)|page errors/.test(l)) ? 1 : 0
} finally {
  try {
    await call('POST', S + '/url', { url: new URL('/', process.env.URL).href })
    await new Promise(r => setTimeout(r, 3000))
    await call('POST', S + '/execute/sync', {
      script:
        "window.__w = []; for (const t of ['pointerdown', 'pointerup', 'click']) addEventListener(t, e => window.__w.push(Math.round(performance.now()) + ' ' + t), true)",
      args: [],
    })
    const el = await call('POST', S + '/element', { using: 'css selector', value: 'a[href="#install-title"]' })
    await call('POST', S + '/element/' + Object.values(el)[0] + '/click', {})
    await new Promise(r => setTimeout(r, 2000))
    console.log(
      'plain page',
      JSON.stringify(await call('POST', S + '/execute/sync', { script: 'return [window.__w, location.hash]', args: [] })),
    )
  } catch (e) {
    console.log('plain page', e.message)
  }
  await call('DELETE', S).catch(() => {})
  drv.kill()
}
process.exit(fail)
