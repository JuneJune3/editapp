// Paste a YouTube or Twitch link and get the video on this computer, to cut clips from.
// Uses yt-dlp (public domain) and FFmpeg (GPL build, run as a separate program), downloaded once
// from their official GitHub releases and checked against the published SHA-256 sums.
const { app, net } = require('electron')
const path = require('path'), fs = require('fs'), fsp = fs.promises, crypto = require('crypto'), { spawn } = require('child_process')

const WIN = process.platform === 'win32'
const TOOLS = path.join(app.getPath('userData'), 'tools')
const YT = path.join(TOOLS, WIN ? 'yt-dlp.exe' : 'yt-dlp')
const FF = path.join(TOOLS, WIN ? 'ffmpeg.exe' : 'ffmpeg')
const YT_REL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/'
const YT_FILE = WIN ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux'
const FF_REL = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/'
const FF_FILE = WIN ? 'ffmpeg-master-latest-win64-gpl.zip' : 'ffmpeg-master-latest-linux64-gpl.tar.xz'
const OUT = () => path.join(app.getPath('videos'), 'EditApp downloads')

/** Links we accept: YouTube and Twitch only (tests may also use a local server). */
function okLink(u) {
  let x; try { x = new URL(String(u).trim()) } catch { return null }
  if (x.protocol !== 'https:' && x.protocol !== 'http:') return null
  const h = x.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
  if (['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'twitch.tv', 'clips.twitch.tv'].includes(h) || h.endsWith('.twitch.tv')) return x.toString()
  if (process.env.EDITAPP_TEST && (h === '127.0.0.1' || h === 'localhost')) return x.toString()
  return null
}

const exists = f => fsp.access(f).then(() => true, () => false)
async function ready() { return (await exists(YT)) && (await exists(FF)) }

async function sums(url) {
  const r = await net.fetch(url); if (!r.ok) throw new Error('Couldn’t check the download. Try again later.')
  const m = new Map(); for (const line of (await r.text()).split('\n')) { const [h, f] = line.trim().split(/\s+\*?/); if (h && f) m.set(f.replace(/^\*/, ''), h.toLowerCase()) } return m
}
/** Download to a file with progress, then check its SHA-256. */
async function fetchTo(url, file, want, on) {
  const r = await net.fetch(url); if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}).`)
  const total = Number(r.headers.get('content-length')) || 0, hash = crypto.createHash('sha256'), tmp = file + '.part'
  const out = fs.createWriteStream(tmp); let got = 0
  try {
    for await (const chunk of r.body) { hash.update(chunk); got += chunk.length; if (!out.write(chunk)) await new Promise(res => out.once('drain', res)); on(got, total) }
    await new Promise((res, no) => out.end(e => e ? no(e) : res()))
  } catch (e) { out.destroy(); await fsp.rm(tmp, { force: true }); throw e }
  if (hash.digest('hex') !== want) { await fsp.rm(tmp, { force: true }); throw new Error('The download didn’t match its checksum, so it was thrown away. Try again.') }
  await fsp.rename(tmp, file)
}
function run(cmd, args, opts = {}) {
  return new Promise((res, no) => { const p = spawn(cmd, args, { windowsHide: true, ...opts }); let err = ''; p.stderr?.on('data', d => { err += d }); p.on('error', no); p.on('close', c => c === 0 ? res() : no(new Error(err.trim().split('\n').pop() || `${cmd} failed`))) })
}

let setting = null
/** One-time setup: about 80 MB. */
function setup(send) {
  return setting ??= (async () => {
    await fsp.mkdir(TOOLS, { recursive: true })
    if (!(await exists(YT))) {
      const s = await sums(YT_REL + 'SHA2-256SUMS'), h = s.get(YT_FILE); if (!h) throw new Error('Couldn’t check the download.')
      await fetchTo(YT_REL + YT_FILE, YT, h, (g, t) => send({ stage: 'tool', text: 'Getting the downloader', done: g, total: t }))
      if (!WIN) await fsp.chmod(YT, 0o755)
    }
    if (!(await exists(FF))) {
      const s = await sums(FF_REL + 'checksums.sha256'), h = s.get(FF_FILE); if (!h) throw new Error('Couldn’t check the download.')
      const arc = path.join(TOOLS, FF_FILE)
      await fetchTo(FF_REL + FF_FILE, arc, h, (g, t) => send({ stage: 'tool', text: 'Getting the video converter', done: g, total: t }))
      send({ stage: 'tool', text: 'Unpacking', done: 1, total: 1 })
      const tmp = path.join(TOOLS, 'ff-tmp'); await fsp.rm(tmp, { recursive: true, force: true }); await fsp.mkdir(tmp)
      // Windows 10 and later ship tar.exe, which also opens zip files
      await run(WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', arc, '-C', tmp])
      const dir = (await fsp.readdir(tmp))[0], bin = path.join(tmp, dir, 'bin', WIN ? 'ffmpeg.exe' : 'ffmpeg')
      await fsp.rename(bin, FF); await fsp.rm(tmp, { recursive: true, force: true }); await fsp.rm(arc, { force: true })
      if (!WIN) await fsp.chmod(FF, 0o755)
    }
  })().finally(() => { setting = null })
}

/** YouTube changes often; keep yt-dlp fresh (checked at most every 3 days). */
async function freshen() {
  try { const st = await fsp.stat(YT); if (Date.now() - st.mtimeMs < 3 * 864e5) return; await run(YT, ['-U'], { timeout: 60000 }); const now = new Date(); await fsp.utimes(YT, now, now) } catch { /* an old copy still works most of the time */ }
}

const t2 = s => { const n = Math.max(0, Math.floor(s)); return `${Math.floor(n / 3600)}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` }
const jobs = new Map(); let jid = 0

/** Download a video (or part of it). Resolves with the saved file's path. */
async function fetchLink(u, range, quality, send, allow) {
  const url = okLink(u); if (!url) throw new Error('Paste a YouTube or Twitch link.')
  if (!(await ready())) await setup(send)
  send({ stage: 'prep', text: 'Getting ready…' })
  await freshen()
  const out = OUT(); await fsp.mkdir(out, { recursive: true })
  const h = Math.min(Math.max(Number(quality) || 1080, 360), 2160)
  const args = ['--no-playlist', '--newline', '--no-colors', '--no-mtime', '--restrict-filenames', '--windows-filenames',
    '--ffmpeg-location', TOOLS, '-f', `bv*[height<=${h}][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=${h}]+ba/b[height<=${h}]/b`,
    '-S', 'vcodec:h264,acodec:aac', '--merge-output-format', 'mp4', '--remux-video', 'mp4',
    '-o', path.join(out, '%(title).80B [%(id)s].%(ext)s'), '--print', 'after_move:filepath',
    '--progress-template', 'download:EAP %(progress._percent_str)s|%(progress._eta_str)s|%(progress._speed_str)s']
  if (range && range.length === 2 && range[1] > range[0]) args.push('--download-sections', `*${t2(range[0])}-${t2(range[1])}`, '--force-keyframes-at-cuts')
  args.push('--', url)
  const id = ++jid
  return { id, done: new Promise((res, no) => {
    const p = spawn(YT, args, { windowsHide: true, cwd: out }); jobs.set(id, p)
    let file = '', err = '', part = 0
    const line = s => {
      s = s.trim(); if (!s) return
      if (s.startsWith('EAP ')) { const [pc, eta, sp] = s.slice(4).split('|'); send({ stage: 'down', id, text: part > 1 ? 'Downloading the sound' : 'Downloading', pct: parseFloat(pc) || 0, eta: eta?.trim(), speed: sp?.trim() }); return }
      if (s.startsWith('[download] Destination')) part++
      if (s.startsWith('[Merger]') || s.startsWith('[VideoRemuxer]') || s.startsWith('[FixupM3u8]')) send({ stage: 'merge', id, text: 'Putting it together…' })
      if (path.isAbsolute(s) && /\.(mp4|mkv|webm)$/i.test(s)) file = s
    }
    let buf = ''; p.stdout.on('data', d => { buf += d; const ls = buf.split(/\r?\n/); buf = ls.pop(); ls.forEach(line) })
    p.stderr.on('data', d => { err += d; if (err.length > 8000) err = err.slice(-8000) })
    p.on('error', no)
    p.on('close', code => {
      jobs.delete(id); line(buf)
      if (code === 0 && file) { allow(file); res(file); return }
      if (p.killed) { no(new Error('cancelled')); return }
      const last = err.trim().split('\n').filter(l => /ERROR/.test(l)).pop() || err.trim().split('\n').pop() || ''
      no(new Error(friendly(last)))
    })
  }) }
}
function friendly(e) {
  if (/private|members-only|Sign in to confirm your age|age-restricted/i.test(e)) return 'That video is private, members-only or age-restricted, so it can’t be downloaded.'
  if (/Sign in to confirm you.re not a bot/i.test(e)) return 'YouTube is asking for a sign-in check right now. Try again in a while.'
  if (/unavailable|does not exist|404/i.test(e)) return 'That video isn’t available.'
  if (/live event|is live|premiere/i.test(e)) return 'That stream is still live. Try again once it has ended.'
  if (/Unable to download|timed out|getaddrinfo|network/i.test(e)) return 'The download stopped. Check your internet and try again.'
  return 'The video couldn’t be downloaded. ' + e.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '').slice(0, 200)
}

/** Hook into the app's IPC (same sender checks as everything else). */
module.exports = function linkClip(on, getWin, allow) {
  const send = m => { const w = getWin(); if (w) w.webContents.send('clip-progress', m) }
  on('clipReady', () => ready())
  on('clipSetup', () => setup(send))
  on('clipFetch', async (u, range, quality) => { const j = await fetchLink(u, range, quality, send, allow); send({ stage: 'start', id: j.id }); return j.done })
  on('clipCancel', () => { for (const p of jobs.values()) p.kill(); jobs.clear() })
  on('clipShow', () => require('electron').shell.openPath(OUT()))
  app.on('before-quit', () => { for (const p of jobs.values()) p.kill() })
}
module.exports.okLink = okLink
