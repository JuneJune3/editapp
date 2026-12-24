// Windows/desktop link downloads: one-time tool setup (checked downloads) and a real yt-dlp download from a local server.
import { _electron } from 'playwright-core'
import { createServer } from 'http'
import { createReadStream, mkdirSync, rmSync, statSync, existsSync } from 'fs'
import { resolve } from 'path'
const T = resolve('test-out/link'); rmSync(T, { recursive: true, force: true }); mkdirSync(T, { recursive: true })
let bad = 0; const ok = (n: string, v: unknown, i: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i) }
const srv = createServer((q, r) => { const f = resolve('test-media/fractal.mp4'), n = statSync(f).size; r.writeHead(200, { 'content-type': 'video/mp4', 'content-length': n }); createReadStream(f).pipe(r) }).listen(0)
const port = (srv.address() as any).port
const proxy = process.env.HTTPS_PROXY?.replace(/^https?:\/\//, '')
const app = await _electron.launch({ args: ['.', '--no-sandbox', '--use-angle=swiftshader', `--user-data-dir=${T}/user`, ...(proxy ? [`--proxy-server=${proxy}`, '--proxy-bypass-list=127.0.0.1;localhost'] : [])], env: { ...process.env, EDITAPP_TEST: '1' } as any })
const page = await app.firstWindow(); page.on('pageerror', e => console.log('[pageerror]', e.message))
await app.evaluate(({ app }: any, d: string) => { app.setPath('videos', d) }, T)
await page.waitForSelector('text=How do you want to edit?'); await page.click('text=Pro style'); await page.waitForSelector('.home')
ok('tools not there yet', !(await page.evaluate(() => (window as any).desktop.clipReady())))
ok('non-YouTube/Twitch links refused', await page.evaluate(() => (window as any).desktop.clipFetch('https://example.com/a.mp4').then(() => false, (e: Error) => /YouTube or Twitch/.test(e.message))))
await page.click('button:has-text("16:9")'); await page.click('button:has-text("Create")'); await page.waitForSelector('.tl')
const stages: string[] = []
await page.exposeFunction('note', (m: any) => { const k = m.stage + ':' + (m.text || ''); if (stages.at(-1) !== k) { stages.push(k); console.log('   ', k, m.total ? `${Math.round(m.done / 1e6)}/${Math.round(m.total / 1e6)} MB` : m.pct ?? '') } })
const t0 = Date.now()
const r: any = await page.evaluate(async (u) => { const d = (window as any).desktop, off = d.onClip((m: any) => (window as any).note(m)); try { return { path: await d.clipFetch(u, null, 720) } } catch (e: any) { return { err: e.message } } finally { off() } }, `http://127.0.0.1:${port}/fractal.mp4`)
console.log('took', ((Date.now() - t0) / 1000).toFixed(0), 's', JSON.stringify(r))
ok('tools set up and checked', await page.evaluate(() => (window as any).desktop.clipReady()))
ok('download saved as mp4', r.path && existsSync(r.path) && statSync(r.path).size > 10000, r.path)
if (r.path) {
  const n = await page.evaluate(async (p) => { const s = (window as any).ea; await (await import('/src/ui/store.ts' as any)).importMedia([p], false).catch?.(() => 0); return 0 }, r.path).catch(() => 0)
  void n
}
await app.close(); srv.close(); console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0)
