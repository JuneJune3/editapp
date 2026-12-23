import { _android } from 'playwright-core'
import { readFileSync } from 'fs'
const [d] = await _android.devices(); d.setDefaultTimeout(60000); const b64 = (f: string) => readFileSync('tests/media/' + f).toString('base64')
await d.shell('am force-stop app.editapp.mobile'); await d.shell('am start -n app.editapp.mobile/.MainActivity'); const v = await d.webView({ pkg: 'app.editapp.mobile' }, { timeout: 120000 } as any), p = await v.page()
await p.waitForSelector('.m-choose, .m-home', { timeout: 60000 }); await d.screenshot({ path: 'shots/android-1.png' })
let done = false; const run = p.evaluate(`(${readFileSync('tests/device-page.js', 'utf8').replace(/^\/\/.*\n/, '')})(${JSON.stringify(b64('clip.mp4'))}, ${JSON.stringify(b64('beat.wav'))})`) as Promise<string[]>; void run.finally(() => { done = true })
for (let i = 2; i < 30 && !done; i++) { await new Promise(r => setTimeout(r, 1500)); await d.screenshot({ path: `shots/android-${i}.png` }).catch(() => {}) }
const log = await run; console.log(log.join('\n')); const ls = (await d.shell('ls -la /sdcard/Movies/EditApp')).toString(); console.log(ls); await d.screenshot({ path: 'shots/android-end.png' })
await d.shell('input keyevent 4'); await d.close(); process.exit(log.some(l => /^(FAIL|STOP)|page errors/.test(l)) || !ls.includes('.mp4') ? 1 : 0)
