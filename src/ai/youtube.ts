import { create } from 'zustand'
import { useProfile } from '../account/profile'
import { plain } from '../cloud/net'
import { grantScope, me, providerToken, supa } from '../cloud/supa'
import type { Project } from '../core/types'
import { exportMp4 } from '../engine/exporter'
import { getData, setData } from '../ui/platform'

/**
 * Posting to YouTube uses YouTube's own scheduled-publish (`publishAt`), so nothing
 * runs on our side at post time — the video is uploaded once and YouTube releases it.
 * The person connects their Google/YouTube account; the token stays on their device.
 *
 * Until YouTube has audited the API project, it locks every upload as private, for good.
 * So connecting stays closed to everyone but the app owner until then (see useYouTube).
 */
const YT_SCOPE = 'https://www.googleapis.com/auth/youtube.upload'

/** 'ready': can upload now; 'expired': connected before, needs a quick reconnect; 'no': never connected. */
export async function youtubeState(): Promise<'ready' | 'expired' | 'no'> {
  if (!me()) return 'no'
  if (await providerToken()) return 'ready'
  return (await getData<boolean>('yt-connected', false)) ? 'expired' : 'no'
}

export async function connectYouTube() {
  if (!me()) throw new Error('Sign in first.')
  await setData('yt-connected', true)
  await grantScope(YT_SCOPE) // re-auths with the upload permission; comes back signed in
}
/** Stop EditApp from posting: tell Google to cancel the permission, and forget it here. */
export async function disconnectYouTube() {
  const t = await providerToken()
  if (t)
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ token: t }) }).catch(
      () => {},
    )
  await setData('google-token', null)
  await setData('yt-connected', false)
}

/** Whether everyone may connect YouTube. Until Google has checked EditApp, only the app owner can: anything uploaded before that is locked as private for good. */
export const useYouTube = create<{ open: boolean }>(() => ({ open: false }))
export const canUpload = () => useYouTube.getState().open || useProfile.getState().admin
export async function loadSwitches() {
  const { data } = await supa().rpc('app_switches')
  if (data) useYouTube.setState({ open: !!(data as any).youtube })
}
export async function openYouTube(on: boolean) {
  const { error } = await supa().rpc('set_switch', { k: 'youtube', yes: on })
  if (error) throw plain(error)
  useYouTube.setState({ open: on })
}

/** Render one edit to an MP4 at 1080p. Comes back empty if it was stopped. */
export async function renderComp(
  p: Project,
  compId: string,
  onProgress?: (done: number, total: number, canvas: OffscreenCanvas) => void,
  stopped?: () => boolean,
): Promise<Blob | null> {
  const c = p.comps[compId]
  if (!c) throw new Error('That clip is gone.')
  const k = 1080 / Math.min(c.w, c.h),
    W = Math.round(c.w * k),
    H = Math.round(c.h * k),
    mbps = Math.max(2, Math.round((W * H * (c.fps || 30) * 0.13) / 1e5) / 10)
  const job = exportMp4(
      p,
      { comp: compId, height: 1080, fps: Math.min(60, c.fps || 30), mbps, range: [0, c.dur], samples: 8 },
      (d, n, _f, cv) => {
        if (stopped?.()) job.cancel()
        onProgress?.(d, n, cv)
      },
    ),
    r = await job.done
  return r.ok ? (r.blob ?? null) : null
}

export interface Upload {
  title: string
  description: string
  publishAt?: string
  privacy?: 'public' | 'unlisted' | 'private'
  kids?: boolean
}
/** Upload one MP4 to YouTube. A public one with a `publishAt` waits as private until then, and YouTube releases it. */
export async function uploadToYouTube(blob: Blob, o: Upload): Promise<string> {
  const token = await providerToken()
  if (!token) throw new Error('YouTube needs reconnecting (Google’s permission lasts an hour). Tap Reconnect YouTube.')
  const want = o.privacy ?? 'public',
    later = want === 'public' && o.publishAt
  const meta = {
    snippet: { title: o.title.slice(0, 100) || 'Clip', description: o.description.slice(0, 4900), categoryId: '22' },
    status: {
      privacyStatus: later ? 'private' : want,
      selfDeclaredMadeForKids: !!o.kids,
      ...(later ? { publishAt: new Date(o.publishAt!).toISOString() } : {}),
    },
  }
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(blob.size),
    },
    body: JSON.stringify(meta),
  })
  if (init.status === 401) {
    await setData('google-token', null)
    throw new Error('YouTube needs reconnecting. Tap Reconnect YouTube.')
  }
  if (!init.ok) {
    const j = await init.json().catch(() => null),
      why = j?.error?.errors?.[0]?.reason,
      msg = j?.error?.message
    if (why === 'quotaExceeded' || why === 'uploadLimitExceeded')
      throw new Error('YouTube’s daily upload limit was reached. Try the rest tomorrow.')
    if (why === 'youtubeSignupRequired') throw new Error('This Google account has no YouTube channel yet. Create one on YouTube first.')
    if (why === 'accessNotConfigured' || /has not been used|disabled/i.test(msg ?? ''))
      throw new Error('YouTube uploads aren’t switched on for EditApp yet.')
    throw new Error(msg || `YouTube rejected the upload (${init.status}).`)
  }
  const url = init.headers.get('location')
  if (!url) throw new Error('YouTube did not return an upload URL.')
  const put = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: blob })
  const j = await put.json().catch(() => null)
  if (!put.ok) throw new Error(j?.error?.message || `Upload failed (${put.status}).`)
  return String(j?.id ?? '')
}
