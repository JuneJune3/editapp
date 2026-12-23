// Drives Safari in the iPhone simulator through Apple's own WebDriver.
import { readFileSync, writeFileSync } from 'fs'
import { spawn } from 'child_process'
const drv = spawn('safaridriver', ['-p', '4444'], { stdio: 'inherit' }); drv.on('exit', c => console.log('driver stopped', c))
for (let i = 0; i < 60; i++) { if (await fetch('http://localhost:4444/status').then(() => true, () => false)) break; await new Promise(r => setTimeout(r, 2000)) }
const call = async (m, p, b) => { const r = await fetch('http://localhost:4444' + p, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }), j = await r.json(); if (j.value?.error) throw new Error(j.value.error + ': ' + j.value.message); return j.value }
const s = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceType': 'iPhone' } } }), S = '/session/' + s.sessionId; console.log(JSON.stringify(s.capabilities))
let fail = 1
try {
  await call('POST', S + '/timeouts', { script: 600000, pageLoad: 60000 }); await call('POST', S + '/url', { url: process.env.URL }); await new Promise(r => setTimeout(r, 6000)); const shot = async n => writeFileSync(`shots/ios-${n}.png`, Buffer.from(await call('GET', S + '/screenshot'), 'base64')); await shot(1)
  const b = f => readFileSync('tests/media/' + f).toString('base64'); await call('POST', S + '/execute/sync', { script: `window.__log=null; (${readFileSync('tests/device-page.js', 'utf8').replace(/^\/\/.*\n/, '')})(arguments[0], arguments[1]).then(l => { window.__log = l })`, args: [b('clip.mp4'), b('beat.wav')] })
  let log = null; for (let i = 2; i < 70 && !log; i++) { await new Promise(r => setTimeout(r, 8000)); if (i < 10) await shot(i); log = await call('POST', S + '/execute/sync', { script: 'return window.__log', args: [] }) }
  console.log((log ?? ['STOP timed out']).join('\n')); await shot('end'); fail = !log || log.some(l => /^(FAIL|STOP)|page errors/.test(l)) ? 1 : 0
} finally { await call('DELETE', S).catch(() => {}); drv.kill() }
process.exit(fail)
