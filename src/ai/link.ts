import { desktop, isNative } from '../ui/platform'
import { get, importMedia } from '../ui/store'

/**
 * Paste a YouTube or Twitch link and get the video into the project.
 * Only in the Windows app and the Android app: the download runs on the person's own device
 * (yt-dlp + FFmpeg), never through EditApp's servers. Browsers can't do it.
 */
export const linkSupported = () => !!(desktop as any)?.clipFetch || isNative
export type LinkProgress = { text: string; pct?: number; eta?: string | number; speed?: string; done?: number; total?: number }

export function looksLikeLink(u: string): boolean {
  try {
    const h = new URL(u.trim()).hostname.toLowerCase().replace(/^(www|m|music)\./, '')
    return ['youtube.com', 'youtu.be', 'twitch.tv'].includes(h) || h.endsWith('.twitch.tv')
  } catch {
    return false
  }
}
/** "1:02:03", "12:30" or "90" → seconds */
export function parseTime(s: string): number | null {
  const t = s.trim()
  if (!t) return null
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return NaN
  return t.split(':').reduce((a, x) => a * 60 + Number(x), 0)
}

let plugin: any
const nat = async () => (plugin ??= (await import('@capacitor/core')).registerPlugin<any>('EditAppNative'))

/** Download a link. Windows gives back where the file is, Android gives back the file itself. */
export async function grabLink(
  url: string,
  range: [number, number] | null,
  quality: number,
  on: (p: LinkProgress) => void,
): Promise<string | File> {
  if (!looksLikeLink(url)) throw new Error('Paste a YouTube or Twitch link.')
  if ((desktop as any)?.clipFetch) {
    const d = desktop as any,
      off = d.onClip((m: any) => {
        if (m.stage === 'tool') on({ text: m.text + '… (first time only)', done: m.done, total: m.total })
        else if (m.text) on({ text: m.text, pct: m.pct, eta: m.eta, speed: m.speed })
      })
    try {
      return (await d.clipFetch(url.trim(), range, quality)) as string
    } finally {
      off()
    }
  }
  if (!isNative) throw new Error('Link downloads work in the Windows and Android apps.')
  const p = await nat(),
    h = await p.addListener('clipProgress', (m: any) =>
      on(m.total ? { text: m.text, done: m.done, total: m.total } : { text: m.text, pct: m.pct, eta: m.eta >= 0 ? m.eta : undefined }),
    )
  try {
    const r: { path: string; name: string } = await p.clipFetch({ url: url.trim(), from: range?.[0], to: range?.[1], quality })
    const { Capacitor } = await import('@capacitor/core'),
      blob = await (await fetch(Capacitor.convertFileSrc(r.path))).blob()
    void p.clipDone({ path: r.path })
    return new File([blob], r.name, { type: 'video/mp4' })
  } finally {
    void h.remove()
  }
}
/** Download, import, and give back the new asset's id. */
export async function fetchLink(
  url: string,
  range: [number, number] | null,
  quality: number,
  on: (p: LinkProgress) => void,
): Promise<string> {
  const got = await grabLink(url, range, quality, on)
  on({ text: 'Adding it to your project…' })
  const ids = await importMedia([got] as string[] | File[], false),
    id = ids.find(i => get().project.assets[i]?.kind === 'video')
  if (!id) throw new Error('The download finished but the video couldn’t be opened.')
  return id
}
export async function cancelLink() {
  if ((desktop as any)?.clipCancel) await (desktop as any).clipCancel()
  else if (isNative) await (await nat()).clipCancel()
}
