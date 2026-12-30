// The built website under its real rules (security headers and redirects): the templates page, a template link, and the app opening it. Run `npm run build:web` first.
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { chromium } from 'playwright-core'
import { checker } from './stack/lab'
const { ok, end } = checker(),
  errors: string[] = []
const T: any = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.mp4': 'video/mp4',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.woff2': 'font/woff2',
    '.wasm': 'application/wasm',
    '.webmanifest': 'application/manifest+json',
  },
  R = 'site'
const csp: [string, string][] = readFileSync(R + '/_headers', 'utf8')
  .split('\n\n')
  .flatMap(b => {
    const l = b.trim().split('\n'),
      c = l.filter(x => /^\s+Content-Security-Policy:/.test(x)).at(-1)
    return c ? [[l[0].replace('*', ''), c.split('Policy:')[1].trim()] as [string, string]] : []
  })
const srv = createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url!, 'http://x').pathname)
  const at = p
  if (/^\/(t|c|join|look)\//.test(p)) p = '/open/'
  let f = R + p
  if (existsSync(f) && statSync(f).isDirectory()) f += (f.endsWith('/') ? '' : '/') + 'index.html'
  if (!existsSync(f) && existsSync(f + '.html')) f += '.html'
  if (!existsSync(f)) {
    r.statusCode = 404
    return r.end('no')
  }
  const c = at.startsWith('/app/') ? null : csp.filter(([k]) => at.startsWith(k)).sort((a, b) => b[0].length - a[0].length)[0]
  r.setHeader('content-type', T[extname(f)] ?? 'application/octet-stream')
  if (c) r.setHeader('content-security-policy', c[1])
  r.end(readFileSync(f))
}).listen(0)
const base = `http://localhost:${(srv.address() as any).port}`,
  b = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
for (const [n, vp] of [
  ['d', { width: 1280, height: 900 }],
  ['m', { width: 390, height: 844 }],
] as const) {
  const p = await b.newPage({ viewport: vp }),
    wide = () => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
  p.on('console', m => {
    if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) errors.push(m.text().slice(0, 300))
  })
  p.on('response', r => {
    if (r.status() >= 400 && r.url().startsWith(base)) errors.push(r.status() + ' ' + r.url())
  })
  await p.goto(base + '/templates/')
  await p.waitForTimeout(2500)
  const on = await p.evaluate(() => [...document.querySelectorAll('video')].filter(v => !v.paused).length)
  ok(`${n}: previews move, a few at a time`, on > 0 && on <= (n === 'm' ? 4 : 12), on)
  ok(`${n}: every template is there`, (await p.locator('.tplgrid li').count()) >= 20)
  ok(`${n}: nothing sticks out`, !(await wide()))
  await p.screenshot({ path: `/tmp/shots/site-tpl-${n}.png` })
  await p.goto(base + '/t/s-dump')
  await p.waitForTimeout(1500)
  ok(
    `${n}: a template link shows it`,
    (await p.textContent('#title')) === 'Photo dump' && (await p.locator('#show video').count()) === 1,
    await p.textContent('#title'),
  )
  await p.screenshot({ path: `/tmp/shots/site-t-${n}.png` })
  await p.goto(base + '/t/s-nope')
  await p.waitForTimeout(500)
  ok(`${n}: and says so when there is none`, /gone/.test((await p.textContent('#title'))!))
  await p.goto(base + '/')
  await p.waitForTimeout(700)
  ok(`${n}: the front page fits`, !(await wide()))
  await p.screenshot({ path: `/tmp/shots/site-home-${n}.png` })
}
{
  const p = await b.newPage({ viewport: { width: 1280, height: 860 } })
  await p.goto(base + '/app/#t=s-dump')
  await p.waitForTimeout(3000)
  await p.click('text=Pro style', { timeout: 3000 }).catch(() => {})
  await p.waitForSelector('.tv-on h2', { timeout: 25000 }).catch(() => {})
  ok('the web app opens it too', (await p.textContent('.tv-on h2', { timeout: 1000 }).catch(() => '')) === 'Photo dump')
  await p.waitForTimeout(1200)
  await p.screenshot({ path: '/tmp/shots/site-app.png' })
}
ok('no errors', !errors.length, errors)
await b.close()
srv.close()
process.exit(end() ? 1 : 0)
