// Beta updates of the web app: a pretend newer version at /beta/, for people with Plus who switched it on, and the way back.
// Needs `npm run build:web` first.
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { chromium } from 'playwright-core'
import { checker } from './stack/lab'
import { host } from './stack/host'
const root = mkdtempSync(join(tmpdir(), 'ea-site-'))
cpSync('site', root, { recursive: true, filter: f => !f.startsWith('site/speech') && !f.startsWith('site/beta') })
const mine = JSON.parse(readFileSync('package.json', 'utf8')).version,
  next = mine.replace(/\d+$/, (n: string) => String(+n + 1))
const put = (at: string, v: string) => {
  cpSync('site/app', join(root, at), { recursive: true })
  writeFileSync(join(root, at, 'version.json'), JSON.stringify({ version: v }))
}
/** The page itself still says the old number, so the pretend beta gets its own in its code. */
const stamp = (at: string, v: string) => {
  const h = readFileSync(join(root, at, 'index.html'), 'utf8'),
    js = [...h.matchAll(/src="\.\/(assets\/[^"]+\.js)"/g)].map(m => m[1])
  let n = 0
  for (const f of js) {
    const p = join(root, at, f),
      s = readFileSync(p, 'utf8'),
      t = s.replaceAll('`' + mine + '`', '`' + v + '`').replaceAll('"' + mine + '"', '"' + v + '"')
    if (t !== s) {
      n++
      writeFileSync(p, t)
    }
  }
  return n
}
const { ok, end } = checker(),
  H = await host(root),
  b = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'],
  }),
  cx = await b.newContext({ viewport: { width: 1440, height: 900 } }),
  p = await cx.newPage()
p.setDefaultTimeout(20000)
let plus = true
const user = {
    id: '11111111-1111-4111-8111-111111111111',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'kai@test.invalid',
    app_metadata: {},
    user_metadata: { full_name: 'Kai' },
    created_at: '2026-01-01T00:00:00Z',
  },
  jwt =
    [
      { alg: 'HS256', typ: 'JWT' },
      { sub: user.id, exp: 4102444800, role: 'authenticated' },
    ]
      .map(x => Buffer.from(JSON.stringify(x)).toString('base64url'))
      .join('.') + '.x'
await cx.route(/supabase\.co/, r => {
  const u = r.request().url(),
    h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
    j = (v: unknown, status = 200) => r.fulfill({ status, headers: h, contentType: 'application/json', body: JSON.stringify(v) })
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h })
  if (/auth\/v1\/user/.test(u)) return j(user)
  if (/rest\/v1\/plus\?/.test(u))
    return j(plus ? [{ status: 'active', until: '2099-01-01T00:00:00Z', ending: false, gift: false, every: 'month', trial: null }] : [])
  if (/rpc\/plus_pack/.test(u))
    return plus ? j({ message: 'busy' }, 500) : j({ code: '42501', message: 'This is part of EditApp Plus.' }, 403)
  return j([])
})
const at = (s: string, ms = 20000) =>
    p
      .waitForURL(u => u.pathname === s, { timeout: ms })
      .then(
        () => true,
        () => false,
      ),
  open = async () => {
    await p.evaluate('sessionStorage.clear()')
    await p.goto(H.url + '/app/')
  },
  sets = async () => {
    await p.waitForSelector('.home, .tl')
    if (await p.locator('.home').count()) {
      await p.click('button:has-text("Create")')
      await p.waitForSelector('.tl')
    }
    await p.waitForTimeout(700)
    await p.keyboard.press('Control+,')
    const s = p.locator('.st-row', { hasText: 'Beta updates' })
    await s.scrollIntoViewIfNeeded()
    return s
  }
try {
  await p.goto(H.url + '/app/')
  await p.waitForSelector('text=Pro style')
  await p.waitForTimeout(800)
  await p.evaluate(
    `new Promise(ok => { const r = indexedDB.open('editapp', 1); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(JSON.stringify(SESSION), 'auth-session'); t.oncomplete = ok } })`.replace(
      'SESSION',
      JSON.stringify(
        JSON.stringify({ access_token: jwt, refresh_token: 'x', token_type: 'bearer', expires_in: 9e8, expires_at: 4102444800, user }),
      ),
    ),
  )
  await p.reload()
  await p.click('text=Pro style')
  await p.waitForSelector('.home')
  let s = await sets()
  ok('the switch is off to begin with', (await s.locator('[role=switch]').getAttribute('aria-checked')) === 'false')
  await p.waitForTimeout(1500)
  await s.locator('[role=switch]').click()
  ok(
    'with no beta out it says it will wait',
    await p.waitForSelector('text=as soon as there is one').then(
      () => true,
      () => false,
    ),
  )
  await p.screenshot({ path: 'test-out/beta-set.png' })
  put('beta', next)
  ok('(the pretend beta knows its number)', stamp('beta', next) > 0)
  await p.waitForTimeout(800)
  await open()
  ok('once there is one, the app opens it by itself', await at('/beta/'))
  await p.waitForSelector('.home')
  ok(
    'with the same projects',
    await p.waitForSelector('.pj li, .m-proj').then(
      () => true,
      () => false,
    ),
  )
  s = await sets()
  ok('and says it’s a beta', (await p.locator(`text=EditApp ${next} beta`).count()) === 1)
  await p.waitForTimeout(1500)
  await p.evaluate('navigator.serviceWorker.ready.then(() => 1)')
  const c1 = (await p.evaluate('caches.keys()')) as string[]
  ok('each keeps its own offline copy', c1.some(k => /^editapp-(?!packs)/.test(k)) && c1.some(k => /^beta-(?!editapp-packs)/.test(k)), c1)
  await s.locator('[role=switch]').click()
  ok('switching it off goes back', await at('/app/'))
  await p.waitForSelector('.home')
  await p.waitForTimeout(2500)
  ok('and stays there', new URL(p.url()).pathname === '/app/')
  ok('nothing of the beta is left', !((await p.evaluate('caches.keys()')) as string[]).some(k => k.startsWith('beta-')))
  s = await sets()
  await p.waitForTimeout(1000)
  await s.locator('[role=switch]').click()
  ok('and on again goes there right away', await at('/beta/'))
  await p.waitForSelector('.home')
  put('app', next)
  stamp('app', next)
  await p.evaluate('sessionStorage.clear()')
  await p.goto(H.url + '/beta/')
  ok('once it’s out for everyone, people move back to the normal address', await at('/app/'))
  put('app', mine)
  plus = false
  await p.evaluate('sessionStorage.clear()')
  await p.goto(H.url + '/beta/')
  ok('without Plus the beta sends you back', await at('/app/'))
  await p.waitForSelector('.home')
  s = await sets()
  await p.waitForTimeout(1500)
  await s.locator('[role=switch]').click()
  ok(
    'and the switch explains Plus',
    await p.waitForSelector('.plus-sheet').then(
      () => true,
      () => false,
    ),
  )
  await p.waitForTimeout(500)
  ok('without turning on', (await s.locator('[role=switch]').getAttribute('aria-checked')) === 'false')
} catch (e) {
  ok('ran to the end', false, e)
  await p.screenshot({ path: 'test-out/beta-stop.png' })
}
await b.close()
H.close()
rmSync(root, { recursive: true, force: true })
process.exit(end() ? 1 : 0)
