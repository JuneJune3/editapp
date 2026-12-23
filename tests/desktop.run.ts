// Drives the real packaged-style desktop app: native file paths, saving, autosave recovery and export to disk.
import { _electron } from 'playwright-core'
import { existsSync, mkdirSync, rmSync, statSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { execFileSync } from 'child_process'
const T = resolve('test-out/desk'); rmSync(T, { recursive: true, force: true }); mkdirSync(T, { recursive: true })
let bad = 0; const ok = (n: string, v: unknown, i: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, i) }
const launch = async (extra: string[] = []) => { const app = await _electron.launch({ executablePath: process.env.EA_EXE, args: [...(process.env.EA_EXE ? [] : ['.']), '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--user-data-dir=${T}/user`, ...extra], env: { ...process.env, EDITAPP_TEST: '1' } as any }); const page = await app.firstWindow(); page.on('pageerror', e => console.log('[pageerror]', e.message)); page.on('console', m => { if (m.type() === 'error') console.log('[page]', m.text().slice(0, 300)) }); return { app, page } }
const dlg = (app: any, open: string[], save: string) => app.evaluate(({ dialog }: any, a: any) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: a.open }); dialog.showSaveDialog = async () => ({ canceled: false, filePath: a.save }) }, { open, save })
const M = (n: string) => resolve('tests/media', n)
let { app, page } = await launch(); await page.waitForSelector('text=How do you want to edit?'); ok('asks which style on first start', await page.locator('.opts button').count() === 2)
await page.click('text=Mobile style'); await page.waitForSelector('.m-home'); ok('mobile style opens on the computer', true); await page.screenshot({ path: 'test-out/desk-mobile.png' }); await page.click('.m-home button[aria-label="Menu"], .m-home header button'); await page.click('text=/Pro style/'); await page.waitForSelector('.home')
ok('page has no Node access', await page.evaluate(() => typeof (globalThis as any).require === 'undefined' && typeof (globalThis as any).process === 'undefined'))
ok('reading an unchosen file is refused', await page.evaluate(() => (window as any).desktop.read('/etc/passwd', 0, 10).then(() => false, () => true)))
ok('version shown', await page.evaluate(() => (window as any).desktop.version) === JSON.parse(readFileSync('package.json', 'utf8')).version)
await page.click('button:has-text("1:1")'); await page.click('button:has-text("Create")'); await page.waitForSelector('.tl')
await dlg(app, [M('clip.mp4'), M('beat.wav')], ''); await page.keyboard.press('Control+i'); await page.waitForSelector('.it:has-text("beat.wav")'); await page.waitForSelector('.busy', { state: 'detached' })
await page.dblclick('.it:has-text("beat.wav")'); await page.dblclick('.it:has-text("clip.mp4")'); await page.waitForTimeout(2500); await page.screenshot({ path: 'test-out/desk.png' })
ok('clip on timeline', await page.locator('.bar .bn').count() === 2)
await dlg(app, [], `${T}/my edit.editapp`); await page.keyboard.press('Control+s'); await page.waitForSelector('.toast:has-text("Saved")'); ok('project saved with file paths', readFileSync(`${T}/my edit.editapp`, 'utf8').includes('clip.mp4')); ok('title follows the file name', (await page.textContent('.drag'))!.trim() === 'my edit')
await dlg(app, [], `${T}/out.mp4`); await page.keyboard.press('b').catch(() => {}); await page.keyboard.press('Control+m'); await page.selectOption('.modal select[aria-label="Resolution"]', '480'); await page.click('text=Export MP4'); await page.waitForSelector('text=Export finished', { timeout: 280000 }); ok('exported to disk', existsSync(`${T}/out.mp4`) && !existsSync(`${T}/out.mp4.part`), statSync(`${T}/out.mp4`).size); await page.click('.modal >> text=Done')
// unsaved change, then a crash
await page.click('.ln:text-is("clip")'); await page.keyboard.press('Control+d'); await page.waitForTimeout(3500); if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(app.process().pid), '/T', '/F']); else app.process().kill('SIGKILL'); await new Promise(r => setTimeout(r, 5000))
;({ app, page } = await launch()); await page.waitForSelector('.home'); await page.waitForSelector('text=Restore'); ok('recovery offered after a crash', true); ok('recent project listed', await page.locator('.recent button').count() === 1); await page.click('text=Restore'); await page.waitForSelector('.tl'); await page.waitForTimeout(1500); ok('recovered the unsaved layer', await page.locator('.bar .bn').count() === 3); ok('media still linked', await page.locator('.it.lost').count() === 0)
// closing asks first
await page.click('.wc .cls'); await page.waitForSelector('text=Save your changes?'); ok('asks before closing', true); await page.click('text=Don’t save'); await new Promise(r => setTimeout(r, 4000))
;({ app, page } = await launch([`${T}/my edit.editapp`])); await page.waitForSelector('.tl', { timeout: 10000 }).catch(() => {}); ok('opens a project given on the command line', await page.locator('.bar .bn').count() === 2)
await app.close().catch(() => {}); console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0)
