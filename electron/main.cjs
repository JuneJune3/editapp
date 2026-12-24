// Desktop shell: window, files and dialogs. The page has no Node access; everything it can do is listed in preload.cjs.
const { app, BrowserWindow, dialog, ipcMain, protocol, net, session, shell } = require('electron')
const path = require('path'), fs = require('fs'), fsp = fs.promises, { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..', 'dist'), REPO = 'https://github.com/JuneJune3/editapp'
const LINKS = { repo: REPO, releases: REPO + '/releases/latest', youtube: 'https://www.youtube.com/upload', tiktok: 'https://www.tiktok.com/tiktokstudio/upload', instagram: 'https://www.instagram.com/' }
const AUTH = ['https://dkvcuzqrjramglugridj.supabase.co/auth/v1/authorize?', 'https://accounts.google.com/o/oauth2/v2/auth?'], SCHEME = 'editapp'
const MEDIA = ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'ts', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac']
const isMedia = p => typeof p === 'string' && MEDIA.includes(path.extname(p).slice(1).toLowerCase())
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

let win = null, pending = null, waiting = null, closing = false
/** Files the person has chosen (picked, dropped, or part of a project they opened). Nothing else can be read. */
const media = new Set(), projects = new Set(), handles = new Map(), writers = new Map(); let wid = 0
const key = p => path.resolve(p)
const allow = p => { if (isMedia(p) && path.isAbsolute(p)) media.add(key(p)) }
const allowProject = p => { for (const a of Object.values((p && p.assets) || {})) if (a && a.path) allow(a.path) }
const DATA = path.join(app.getPath('userData'), 'data')
const dataFile = k => { if (!/^[\p{L}\p{N} ._-]{1,120}$/u.test(k)) throw new Error('bad key'); return path.join(DATA, k.replace(/[^\p{L}\p{N}_-]/gu, '_') + '.json') }
async function atomic(file, data) { await fsp.mkdir(path.dirname(file), { recursive: true }); const t = `${file}.${process.pid}.tmp`; await fsp.writeFile(t, data); await fsp.rename(t, file) }

async function handle(p) {
  const k = key(p); if (!media.has(k)) throw new Error('This file hasn’t been added to the project.')
  let h = handles.get(k)
  if (h) { handles.delete(k); handles.set(k, h); return h }
  h = fsp.open(k, 'r'); handles.set(k, h)
  h.catch(() => handles.delete(k))
  if (handles.size > 24) { const [ok, o] = handles.entries().next().value; handles.delete(ok); setTimeout(() => o.then(x => x.close()).catch(() => {}), 5000) }
  return h
}
const on = (name, fn) => ipcMain.handle(name, async (e, ...a) => { if (!win || e.sender !== win.webContents || !e.senderFrame.url.startsWith('app://')) throw new Error('blocked'); return fn(...a) })

on('size', async p => (await (await handle(p)).stat()).size)
on('read', async (p, s, e) => {
  const n = Math.max(0, Math.min(e - s, 256 << 20)), b = Buffer.allocUnsafeSlow(n), h = await handle(p); let got = 0
  while (got < n) { const { bytesRead } = await h.read(b, got, n - got, s + got); if (!bytesRead) break; got += bytesRead }
  return new Uint8Array(b.buffer, 0, got)
})
on('allow', p => { allow(p) })
on('pickMedia', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Videos, pictures and audio', extensions: MEDIA }] }); r.filePaths.forEach(allow); return r.filePaths.filter(isMedia) })
on('relink', async name => { const r = await dialog.showOpenDialog(win, { title: `Find ${name}`, properties: ['openFile'], filters: [{ name: 'Media', extensions: MEDIA }] }); const p = r.filePaths[0]; if (p) allow(p); return p || null })
on('openProject', async p => {
  if (p) { p = key(p); if (!projects.has(p) || path.extname(p).toLowerCase() !== '.editapp') p = null }
  if (!p) { const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'EditApp project', extensions: ['editapp'] }] }); p = r.filePaths[0]; if (!p) return null; p = key(p) }
  let text; try { text = await fsp.readFile(p, 'utf8') } catch { throw new Error(`“${path.basename(p)}” can’t be found. It may have been moved or deleted.`) }
  projects.add(p)
  try { allowProject(JSON.parse(text)) } catch { /* the page reports damaged files */ }
  return { path: p, text }
})
on('saveProject', async (text, p, name) => {
  if (p && projects.has(key(p))) { await atomic(key(p), text); return key(p) }
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'EditApp project', extensions: ['editapp'] }] })
  if (r.canceled || !r.filePath) return null
  const f = r.filePath.toLowerCase().endsWith('.editapp') ? r.filePath : r.filePath + '.editapp'
  await atomic(f, text); projects.add(key(f)); return key(f)
})
const KINDS = { png: ['Picture', 'png'], jpg: ['Picture', 'jpg'], preset: ['EditApp preset', 'eapreset'] }
on('saveFile', async (name, kind, data) => { const k = KINDS[kind]; if (!k) return null; const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath(kind === 'png' || kind === 'jpg' ? 'pictures' : 'documents'), name), filters: [{ name: k[0], extensions: [k[1]] }] }); if (r.canceled || !r.filePath) return null; await atomic(r.filePath, Buffer.from(data)); return r.filePath })
on('openText', async kind => { const k = KINDS[kind]; if (!k) return null; const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: k[0], extensions: [k[1]] }] }); const p = r.filePaths[0]; if (!p) return null; if ((await fsp.stat(p)).size > 8 << 20) throw new Error('That file is too big to be a preset.'); return fsp.readFile(p, 'utf8') })
on('writer', async name => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('videos'), name), filters: [{ name: 'MP4 video', extensions: ['mp4'] }] }); if (r.canceled || !r.filePath) return null
  const f = r.filePath.toLowerCase().endsWith('.mp4') ? r.filePath : r.filePath + '.mp4'
  if (media.has(key(f))) throw new Error('That file is used in this project. Pick a different name.')
  const id = ++wid; writers.set(id, { h: await fsp.open(f + '.part', 'w'), f }); return { id, path: f }
})
on('write', async (id, data, pos) => { const w = writers.get(id); if (!w) throw new Error('closed'); const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength); let o = 0; while (o < b.length) o += (await w.h.write(b, o, b.length - o, pos + o)).bytesWritten })
on('close', async (id, ok) => { const w = writers.get(id); if (!w) return; writers.delete(id); await w.h.close(); if (ok) { await fsp.rm(w.f, { force: true }); await fsp.rename(w.f + '.part', w.f); made.add(w.f) } else await fsp.rm(w.f + '.part', { force: true }) })
const made = new Set()
on('reveal', p => { if (made.has(p)) shell.showItemInFolder(p) })
on('getData', async k => {
  let s; try { s = await fsp.readFile(dataFile(k), 'utf8') } catch { return null }
  try { if (k.startsWith('proj-')) allowProject(JSON.parse(s)); if (k === 'recovery') { const r = JSON.parse(s); allowProject(r && r.project); if (r && r.path) projects.add(key(r.path)) } if (k === 'studies') for (const r of JSON.parse(s) || []) if (r && r.path) allow(r.path); if (k === 'recent') for (const r of JSON.parse(s) || []) if (r && r.path) projects.add(key(r.path)) } catch { return null }
  return s
})
on('setData', async (k, v) => { if (v == null) await fsp.rm(dataFile(k), { force: true }); else await atomic(dataFile(k), v) })
on('link', w => { if (LINKS[w]) shell.openExternal(LINKS[w]) })
// Sign-in opens in the real browser, so the person sees the address they are typing into.
on('signin', u => { if (typeof u === 'string' && AUTH.some(a => u.startsWith(a))) shell.openExternal(u) })
on('win', a => { if (a === 'min') win.minimize(); else if (a === 'max') win.isMaximized() ? win.unmaximize() : win.maximize(); else if (a === 'close') win.close(); else if (a === 'full') win.setFullScreen(!win.isFullScreen()) })
on('reallyClose', () => { closing = true; win.close() })
on('ready', () => { const p = pending; pending = null; if (p) win.webContents.send('open', p); const a = waiting; waiting = null; if (a) win.webContents.send('auth', a) })
require('./linkclip.cjs')(on, () => win, allow)
on('update', async () => {
  try { const r = await net.fetch('https://api.github.com/repos/JuneJune3/editapp/releases/latest', { headers: { Accept: 'application/vnd.github+json' } }); if (!r.ok) return null; const t = String((await r.json()).tag_name).replace(/^v/, ''), n = x => x.split('.').map(Number), [a, b] = [n(t), n(app.getVersion())]; for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return a[i] > b[i] ? t : null; return null } catch { return null }
})

const projectArg = argv => argv.slice(1).find(a => a.toLowerCase().endsWith('.editapp') && fs.existsSync(a))
const authArg = argv => argv.find(a => typeof a === 'string' && a.startsWith(SCHEME + '://'))
/** editapp:// links: the browser handing a sign-in back, or an invite, template or creator link. */
const gotAuth = u => { if (!u) return; if (win) { if (win.isMinimized()) win.restore(); win.focus(); win.webContents.send('auth', u) } else waiting = u }
function create() {
  win = new BrowserWindow({ width: 1500, height: 920, minWidth: 1080, minHeight: 640, show: false, backgroundColor: '#121316', frame: false, title: 'EditApp', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, additionalArguments: ['--appv=' + app.getVersion()], spellcheck: false } })
  win.setMenu(null)
  win.once('ready-to-show', () => { if (!process.env.EDITAPP_TEST) win.maximize(); win.show() })
  // links to our own pages open in the real browser; anything else goes nowhere
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\/(editapp\.pages\.dev|github\.com\/JuneJune3\/editapp)(\/|$)/.test(url)) shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') win.reload() })      // the autosaved copy is offered on the home screen
  let hung = false; win.on('unresponsive', () => { hung = true }); win.on('responsive', () => { hung = false })
  win.on('close', e => { if (closing || hung || win.webContents.isCrashed()) return; e.preventDefault(); win.webContents.send('ask-close') })
  win.on('closed', () => { win = null })
  win.loadURL('app://editapp/index.html')
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => { gotAuth(authArg(argv)); if (!win) return; if (win.isMinimized()) win.restore(); win.focus(); const p = projectArg(argv); if (p) { projects.add(key(p)); win.webContents.send('open', key(p)) } })
  app.on('open-url', (e, u) => { e.preventDefault(); gotAuth(u) })
  app.whenReady().then(() => {
    protocol.handle('app', req => { const u = new URL(req.url), f = path.normalize(path.join(ROOT, decodeURIComponent(u.pathname))); if (f !== ROOT && !f.startsWith(ROOT + path.sep)) return new Response('', { status: 403 }); return net.fetch(pathToFileURL(f).toString()) })
    // the page may use the microphone (for calls), show notifications, copy text and keep the screen on; nothing else
    const may = (p, d) => p === 'media' ? !(d.mediaTypes || [d.mediaType]).includes('video') : ['notifications', 'clipboard-sanitized-write', 'screen-wake-lock'].includes(p), ours = u => String(u || '').startsWith('app://editapp')
    session.defaultSession.setPermissionRequestHandler((w, p, cb, d) => cb(ours(w.getURL()) && may(p, d || {})))
    session.defaultSession.setPermissionCheckHandler((_w, p, origin, d) => ours(origin) && may(p, d || {}))
    if (process.defaultApp) app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1] || '.')])
    else app.setAsDefaultProtocolClient(SCHEME)
    const p = projectArg(process.argv); if (p) { pending = key(p); projects.add(pending) }
    waiting = authArg(process.argv) || null
    create()
  })
  app.on('window-all-closed', () => app.quit())
}
