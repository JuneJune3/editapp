import { chromium } from 'playwright-core'
import { createServer } from 'http'
import { readFileSync, existsSync } from 'fs'
import { extname } from 'path'
const T: any = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.webmanifest': 'application/manifest+json' }
createServer((q, r) => {
  let p = 'site' + q.url!.split('?')[0]
  if (p.endsWith('/')) p += 'index.html'
  if (!existsSync(p)) {
    r.writeHead(404)
    return r.end()
  }
  r.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' })
  r.end(readFileSync(p))
}).listen(8123)
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-swiftshader'] }),
  c = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
  p = await c.newPage()
p.on('pageerror', e => console.log('ERR', e.message))
p.on('console', m => m.type() === 'error' && console.log('con', m.text()))
await p.goto('http://localhost:8123/app/')
await p.click('text=Mobile style')
await p.click('text=Explore the example')
await p.waitForSelector('.m-ed')
await p.waitForTimeout(1500)
await p.click('.m-top [aria-label=More]')
await p.click('text=Rename')
await p.fill('.m-ask input', 'My edit')
await p.screenshot({ path: 'test-out/ask.png' })
await p.click('.m-ask .pri')
console.log('name', await p.textContent('.m-top .nm'))
await p.click('.m-top button')
await p.waitForSelector('.m-proj')
await p.evaluate(() => navigator.serviceWorker.ready)
await p.waitForTimeout(1500)
await c.setOffline(true)
await p.reload()
await p.waitForSelector('.m-proj')
console.log('works offline')
await p.click('[aria-label="Options for My edit"]')
await p.click('text=Delete')
await p.click('.m-ask .pri')
await p.waitForSelector('.m-none')
console.log('deleted')
await b.close()
process.exit(0)
