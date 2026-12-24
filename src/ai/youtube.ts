import { exportMp4 } from '../engine/exporter'
import { get } from '../ui/store'
import { getData, setData } from '../ui/platform'
import { grantScope, me, providerToken } from '../cloud/supa'

/**
 * Posting to YouTube uses YouTube's own scheduled-publish (`publishAt`), so nothing
 * runs on our side at post time — the video is uploaded once and YouTube releases it.
 * The person connects their Google/YouTube account; the token stays on their device.
 *
 * Note: an unverified API project can only upload as private until Google audits it,
 * so scheduled posts stay private on the channel until that audit is done.
 */
export const YT_SCOPE = 'https://www.googleapis.com/auth/youtube.upload'

/** 'ready': can upload now; 'expired': connected before, needs a quick reconnect; 'no': never connected. */
export async function youtubeState(): Promise<'ready' | 'expired' | 'no'> {
  if (!me()) return 'no'
  if (await providerToken()) return 'ready'
  return (await getData<boolean>('yt-connected', false)) ? 'expired' : 'no'
}
export const youtubeReady = async () => (await youtubeState()) === 'ready'

export async function connectYouTube() {
  if (!me()) throw new Error('Sign in first.')
  await setData('yt-connected', true)
  await grantScope(YT_SCOPE)   // re-auths with the upload permission; comes back signed in
}
/** Shorts are vertical and at most 3 minutes; tagging helps YouTube file them there. */
export function shortsText(desc: string, w: number, h: number, dur: number) { return h > w && dur <= 180 && !/#shorts/i.test(desc) ? `${desc}\n\n#Shorts`.trim() : desc }

/** Render a comp to an MP4 blob at 1080p. */
export function renderComp(compId: string, onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const p = get().project, c = p.comps[compId]
  if (!c) return Promise.reject(new Error('That clip is gone.'))
  const k = 1080 / Math.min(c.w, c.h), W = Math.round(c.w * k), H = Math.round(c.h * k)
  const mbps = Math.max(2, Math.round(W * H * (c.fps || 30) * 0.13 / 1e5) / 10)
  return exportMp4(p, { comp: compId, height: 1080, fps: Math.min(60, c.fps || 30), mbps, range: [0, c.dur], samples: 8 }, (d, n) => onProgress?.(d, n)).done.then(r => {
    if (!r.ok || !r.blob) throw new Error('Rendering the clip failed.')
    return r.blob
  })
}

/** Upload one MP4 to YouTube, scheduled to publish at `publishAt` (ISO) if given. */
export async function uploadToYouTube(blob: Blob, o: { title: string; description: string; publishAt?: string }): Promise<string> {
  const token = await providerToken()
  if (!token) throw new Error('YouTube needs reconnecting (Google’s permission lasts an hour). Tap Reconnect YouTube.')
  const meta = {
    snippet: { title: o.title.slice(0, 100) || 'Clip', description: o.description.slice(0, 4900), categoryId: '22' },
    status: { privacyStatus: 'private', selfDeclaredMadeForKids: false, ...(o.publishAt ? { publishAt: new Date(o.publishAt).toISOString() } : {}) },
  }
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'video/mp4', 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify(meta),
  })
  if (init.status === 401) { await setData('google-token', null); throw new Error('YouTube needs reconnecting. Tap Reconnect YouTube.') }
  if (!init.ok) { const j = await init.json().catch(() => null), why = j?.error?.errors?.[0]?.reason, msg = j?.error?.message
    if (why === 'quotaExceeded' || why === 'uploadLimitExceeded') throw new Error('YouTube’s daily upload limit was reached. Try the rest tomorrow.')
    if (why === 'youtubeSignupRequired') throw new Error('This Google account has no YouTube channel yet. Create one on YouTube first.')
    if (why === 'accessNotConfigured' || /has not been used|disabled/i.test(msg ?? '')) throw new Error('YouTube uploads aren’t switched on for EditApp yet.')
    throw new Error(msg || `YouTube rejected the upload (${init.status}).`) }
  const url = init.headers.get('location')
  if (!url) throw new Error('YouTube did not return an upload URL.')
  const put = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: blob })
  const j = await put.json().catch(() => null)
  if (!put.ok) throw new Error(j?.error?.message || `Upload failed (${put.status}).`)
  return String(j?.id ?? '')
}
