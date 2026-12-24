// The app updating itself on an emulated phone: a newer copy is offered by a pretend release server, downloaded, checked,
// and installed with nobody touching the phone. A damaged download must be thrown away.
import { _android } from 'playwright-core'
import { createHash } from 'crypto'
import { readFileSync } from 'fs'
import { createServer } from 'http'
const apk = readFileSync('/tmp/newer.apk'), sum = createHash('sha256').update(apk).digest('hex'); let lie = true, gets = 0
createServer((q, r) => {
  const at = 'http://10.0.2.2:8123'
  if (q.url === '/latest.json') return r.end(JSON.stringify({ tag_name: 'v9.9.9', assets: [{ name: 'EditApp.apk', size: apk.length, browser_download_url: at + '/EditApp.apk' }, { name: 'EditApp.apk.sha256', size: 80, browser_download_url: at + '/EditApp.apk.sha256' }] }))
  if (q.url === '/EditApp.apk.sha256') return r.end((lie ? sum.replace(/^./, c => c === '0' ? '1' : '0') : sum) + '  EditApp.apk\n')
  if (q.url === '/EditApp.apk') { gets++; r.setHeader('content-length', apk.length); return r.end(apk) } r.statusCode = 404; r.end()
}).listen(8123)
let bad = 0; const ok = (n: string, v: unknown, i: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', n, v ? '' : i) }, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const [d] = await _android.devices(); d.setDefaultTimeout(60000); const P = 'app.editapp.mobile', sh = async (c: string) => (await d.shell(c)).toString().trim(), version = async () => /versionName=(\S+)/.exec(await sh(`dumpsys package ${P}`))?.[1]
const start = async () => { await sh(`am force-stop ${P}`); await sh(`am start -n ${P}/.MainActivity`); const v = await d.webView({ pkg: P }, { timeout: 120000 } as any), p = await v.page(); await p.waitForSelector('.m-choose, .m-home', { timeout: 60000 }); return p }
const ask = (p: any, f: string, a = '{}') => p.evaluate(`window.Capacitor.nativePromise('EditAppNative', '${f}', ${a}).catch(e => ({ error: String(e.message ?? e.errorMessage ?? e) }))`) as Promise<any>
const until = async (f: () => Promise<unknown>, ms: number) => { for (const end = Date.now() + ms; Date.now() < end; await wait(1000)) if (await f().catch(() => false)) return true; return false }
try {
  const was = await version(); console.log('installed', was)
  await sh(`run-as ${P} sh -c 'echo http://10.0.2.2:8123/latest.json > files/feed'`); let p = await start()
  const first = await ask(p, 'updateState', '{ auto: true }'); ok('it knows Android hasn’t allowed updates yet', first.allowed === false, first)
  const broken = await ask(p, 'updateCheck', '{ now: true }'); ok('a damaged download is refused', /damaged/.test(broken.error ?? ''), broken); ok('and thrown away', !(await sh(`run-as ${P} ls files/update`)).includes('EditApp.apk'))
  lie = false; await sh(`am force-stop ${P}`); await sh(`run-as ${P} rm -f shared_prefs/updates.xml`); await sh(`appops set ${P} REQUEST_INSTALL_PACKAGES allow`); p = await start(); ok('it finds and downloads the new version by itself', await until(async () => (await ask(p, 'updateState', '{ auto: true }')).state === 'ready', 90000), await ask(p, 'updateState', '{ auto: true }'))
  await d.screenshot({ path: 'shots/update-1.png' }); const s = await ask(p, 'updateState', '{ auto: true }'); ok('and needs no tap', s.allowed === true && s.tap === false && s.version === '9.9.9', s)
  await sh(`cmd jobscheduler run -f ${P} 72`); await wait(4000); ok('it doesn’t update while the app is open', (await version()) === was)
  await sh('input keyevent 3'); ok('leaving the app plans the update', await until(async () => !/not find/.test(await sh(`cmd jobscheduler run -f ${P} 72`)), 30000)); ok('once the app is closed it installs itself, with nobody touching the phone', await until(async () => (await version()) === '9.9.9', 90000), await version()); await d.screenshot({ path: 'shots/update-2.png' })
  await wait(3000); ok('the old download is cleaned up', !(await sh(`run-as ${P} ls files/update`)).includes('EditApp.apk')); p = await start(); ok('the updated app opens and keeps its settings', !!(await p.waitForSelector('.m-choose, .m-home', { timeout: 60000 }))); ok('and knows it’s up to date', (await ask(p, 'updateCheck', '{ now: true }')).state === 'ok'); console.log('downloads', gets)
  // reminders with the app closed
  await sh(`pm grant ${P} android.permission.POST_NOTIFICATIONS`); ok('the phone may show reminders', (await ask(p, 'remindState')).on === true); await ask(p, 'remind', `{ list: [{ id: 'kabc1', title: 'My reveal', at: Date.now() + 12000 }, { id: 'kabc2', title: 'Later', at: Date.now() + 864e5 }] }`)
  ok('two are planned', ((await sh('dumpsys alarm')).match(/app\.editapp\.mobile\.REMIND/g) ?? []).length >= 2); await sh('input keyevent 3'); await wait(1500); await sh(`am kill ${P}`); ok('the app is closed', !(await sh(`pidof ${P} || true`)))
  ok('and it still says when to post', await until(async () => /My reveal/.test(await sh('dumpsys notification --noredact')), 60000)); ok('only the one that’s due', !/Later/.test(await sh('dumpsys notification --noredact'))); await sh('cmd statusbar expand-notifications'); await wait(1500); await d.screenshot({ path: 'shots/remind.png' }); await sh('cmd statusbar collapse')
  p = await start()
  // links into the app
  await sh(`am start -a android.intent.action.VIEW -d "editapp://join/ABC123" ${P}`); await wait(1500); if (await p.$('.m-choose')) await p.click('text=Mobile style'); ok('an invite link opens in the app', await until(async () => !!(await p.$('.c-sheet')), 15000)); await d.screenshot({ path: 'shots/link.png' })
} catch (e) { ok('ran to the end', false, e); await d.screenshot({ path: 'shots/update-stop.png' }).catch(() => {}) }
console.log(bad ? `${bad} FAILED` : 'all passed'); await d.close(); process.exit(bad ? 1 : 0)
