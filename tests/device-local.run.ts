// Runs the phone test in desktop Chrome first, to catch mistakes in the test itself.
import { chromium } from 'playwright-core'
import { createServer } from 'http'
import { readFileSync, existsSync } from 'fs'
import { extname } from 'path'
const T: any = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }
createServer((q, r) => {
  let p = 'site' + q.url!.split('?')[0]
  if (p.endsWith('/')) p += 'index.html'
  if (!existsSync(p)) {
    r.writeHead(404)
    return r.end()
  }
  r.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' })
  r.end(readFileSync(p))
}).listen(8125)
const b = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  }),
  c = await b.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }),
  p = await c.newPage()
const b64 = (f: string) => readFileSync('tests/media/' + f).toString('base64')
await p.goto('http://localhost:8125/app/')
const log = (await p.evaluate(
  `(${readFileSync('tests/device-page.js', 'utf8').replace(/^\/\/.*\n/, '')})(${JSON.stringify(b64('clip.mp4'))}, ${JSON.stringify(b64('beat.wav'))})`,
)) as string[]
console.log(log.join('\n'))
await b.close()
process.exit(log.some(l => /^(FAIL|STOP)/.test(l)) ? 1 : 0)
