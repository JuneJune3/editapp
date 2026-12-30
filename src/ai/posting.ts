import { create } from 'zustand'
import type { Project } from '../core/types'
import { doors } from '../cloud/links'
import { online, whenBack } from '../cloud/net'
import { me } from '../cloud/supa'
import { getMedia } from '../ui/library'
import { fontsOf } from '../ui/persist'
import { desktop, download, getData, native, safeName } from '../ui/platform'
import { saveVideo } from '../ui/save'
import { countToday } from '../ui/streak'
import { fail, get, toast } from '../ui/store'
import { addClips, clip, clipFile, keepFile, patchClip, useClips, type Clip } from './myclips'
import { canUpload, renderComp, uploadToYouTube, youtubeState } from './youtube'
import { whenLabel } from './schedtime'

// ---- making the videos, one after another, while you do something else ------------------------------
export const useMaking = create<{ id: string | null; done: number; left: number; bad: Record<string, string> }>(() => ({
  id: null,
  done: 0,
  left: 0,
  bad: {},
}))
const line: string[] = []
let stop = false,
  running = false
/** The edit a clip was made from, also when its project isn't the open one. */
export async function source(c: Clip): Promise<Project> {
  const p = get().project
  if (p.comps[c.comp]) return p
  const far = c.project ? await getData<Project | null>('proj-' + c.project, null) : null
  if (!far?.comps?.[c.comp]) throw new Error('The project this clip came from isn’t on this device any more.')
  await getMedia(far)
  return far
}
export async function makeFiles(ids: string[]) {
  for (const id of ids) if (!line.includes(id)) line.push(id)
  useMaking.setState(s => ({
    left: line.length + (s.id ? 1 : 0),
    bad: Object.fromEntries(Object.entries(s.bad).filter(([k]) => !ids.includes(k))),
  }))
  if (running) return
  running = true
  stop = false
  let made = 0
  await native?.awake({ on: true })
  try {
    while (line.length && !stop) {
      const id = line.shift()!,
        c = clip(id)
      if (!c) continue
      useMaking.setState({ id, done: 0, left: line.length + 1 })
      try {
        const p = await source(c),
          k = p.comps[c.comp]
        await fontsOf(p)
        let thumb: string | undefined
        const b = await renderComp(
          p,
          c.comp,
          (d, n, cv) => {
            if (!thumb && d >= n * 0.25) thumb = small(cv)
            const f = d / n
            if (f - useMaking.getState().done > 0.02 || d === n) useMaking.setState({ done: f })
          },
          () => stop || !clip(id),
        )
        if (b) {
          await keepFile(id, b, { thumb, w: k.w, h: k.h, dur: k.dur })
          made++
        }
      } catch (e) {
        useMaking.setState(s => ({ bad: { ...s.bad, [id]: (e as Error).message } }))
      }
    }
  } finally {
    running = false
    line.length = 0
    useMaking.setState({ id: null, done: 0, left: 0 })
    void native?.awake({ on: false })
  }
  if (made) countToday()
  if (made && !stop) toast(made === 1 ? 'Your clip is saved.' : `${made} clips are saved.`)
}
export const stopMaking = () => {
  stop = true
}
function small(src: OffscreenCanvas) {
  const k = 300 / Math.max(src.width, src.height),
    c = document.createElement('canvas')
  c.width = src.width * k
  c.height = src.height * k
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.72)
}

/** Keep the open edit as a clip. Saving the same edit again replaces its video, and keeps its caption and time. */
export function saveOpenEdit() {
  const s = get(),
    c = s.project.comps[s.comp]
  if (!c?.layers.length) return void toast('Add something to this edit first.')
  const had = useClips.getState().clips.find(x => x.comp === c.id && !x.posted),
    id =
      had?.id ??
      addClips([
        {
          comp: c.id,
          project: s.lib ?? undefined,
          from: s.project.name,
          title: c.name === 'Main' ? s.project.name : c.name,
          caption: '',
          w: c.w,
          h: c.h,
          dur: c.dur,
        },
      ])[0]
  void makeFiles([id])
  return id
}

// ---- posting --------------------------------------------------------------------------------------------
export type Place = 'youtube' | 'tiktok' | 'instagram'
export const PLACES: [Place, string, string][] = [
  ['youtube', 'YouTube', 'https://www.youtube.com/upload'],
  ['tiktok', 'TikTok', 'https://www.tiktok.com/tiktokstudio/upload'],
  ['instagram', 'Instagram', 'https://www.instagram.com/'],
]
/** On a phone the share sheet hands the video straight to the app it's for. */
export const canShare = () =>
  !!native || (matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [new File([], 'a.mp4', { type: 'video/mp4' })] }))
const words = (c: Clip) => [c.title, c.caption].filter((x, i, a) => x.trim() && a.indexOf(x) === i).join('\n')
const copy = (c: Clip) =>
  navigator.clipboard.writeText(words(c)).then(
    () => true,
    () => false,
  )

/** Share it from a phone. `file` has to be at hand already, or the browser forgets there was a tap. */
export async function shareClip(c: Clip, b: Blob) {
  await copy(c)
  const name = safeName(c.title) + '.mp4'
  if (native) {
    const r = await saveVideo(name, b)
    if (r.uri) await native.share({ uri: r.uri, mime: 'video/mp4' })
  } else
    try {
      await navigator.share({ files: [new File([b], name, { type: 'video/mp4' })] })
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false
      throw e
    }
  return true
}
/** On a computer: the video goes to a folder, the caption to the clipboard, and the site's upload page opens. */
export async function openPlace(c: Clip, b: Blob, to: Place) {
  const [, name, url] = PLACES.find(p => p[0] === to)!
  if (!desktop) window.open(url, '_blank', 'noopener')
  const copied = await copy(c),
    saved = await saveClip(c, b)
  if (!saved) return false
  desktop?.link(to)
  toast(
    `${copied ? 'Caption copied. ' : ''}Drop the video into ${name}${to === 'youtube' && c.at && new Date(c.at) > new Date() ? ` and schedule it for ${whenLabel(c.at)} under Visibility` : ''}.`,
  )
  return true
}
/** Put the finished video where this device keeps videos. */
export async function saveClip(c: Clip, b: Blob) {
  const name = safeName(c.title) + '.mp4'
  if (!desktop && !native) {
    download(name, b)
    return true
  }
  const r = await saveVideo(name, b)
  if (r.path) desktop!.reveal(r.path)
  return !!(r.path || r.uri)
}

/** Hand it to YouTube with its release time. YouTube does the rest, also with this app closed. */
export async function upload(c: Clip) {
  const b = c.bytes ? await clipFile(c.id) : undefined
  if (!b) throw new Error('Save this clip first.')
  // YouTube refuses a time that has passed, so those go out right away
  const at = c.at && new Date(c.at).getTime() > Date.now() + 15 * 60e3 ? c.at : undefined
  await uploadToYouTube(b, { title: c.title, description: c.caption, publishAt: at, privacy: c.privacy ?? 'public', kids: !!c.kids })
  patchClip(c.id, { posted: 'youtube', wait: undefined })
}
let sending = false
async function catchUp() {
  const todo = useClips.getState().clips.filter(c => c.wait && c.bytes && !c.posted)
  if (!todo.length || sending || !me() || !canUpload()) return
  const st = await youtubeState()
  if (st !== 'ready') {
    if (st === 'expired')
      toast(
        `${todo.length} ${todo.length === 1 ? 'clip is' : 'clips are'} ready to upload. YouTube needs a quick reconnect first.`,
        false,
        { label: 'Open', run: () => reminders.open?.() },
      )
    return
  }
  sending = true
  let done = 0
  try {
    for (const c of todo) {
      await upload(c)
      done++
    }
    toast(done === 1 ? `“${todo[0].title}” is on YouTube.` : `${done} clips are on YouTube.`)
  } catch (e) {
    fail(e)
  } finally {
    sending = false
  }
}

// ---- reminders: for clips you post yourself -------------------------------------------------------------
export const reminders: { open: ((id?: string) => void) | null } = { open: null }
function remind() {
  const due = useClips.getState().clips.filter(c => c.at && !c.posted && !c.told && new Date(c.at).getTime() <= Date.now())
  if (!due.length) return
  for (const c of due) patchClip(c.id, { told: true })
  const text = due.length === 1 ? `Time to post “${due[0].title}”` : `${due.length} clips are ready to post`
  toast(text, false, { label: 'Post', run: () => reminders.open?.(due.length === 1 ? due[0].id : undefined) })
  if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted')
    try {
      new Notification('EditApp', { body: text }).onclick = () => {
        window.focus()
        reminders.open?.(due[0].id)
      }
    } catch {
      /* phones only allow these from a service worker */
    }
}
// The Android app hands its plan to the phone, which rings also with EditApp closed.
export interface PhoneReminders {
  can: boolean
  on: boolean
  ask(): Promise<void>
}
const usePhone = create<{ can: boolean; on: boolean }>(() => ({ can: false, on: false }))
export const usePhoneReminders = (): PhoneReminders => ({
  ...usePhone(),
  ask: async () => {
    const r = await native!.remindAsk()
    usePhone.setState({ on: r.on })
    if (!r.on) toast('Your phone keeps notifications from EditApp off. You can turn them on in its settings.')
  },
})
/** What the phone should ring for: planned, not posted, still to come, soonest first. */
const toRing = (clips: Clip[], now = Date.now()) =>
  clips
    .filter(c => c.at && !c.posted && !c.wait)
    .map(c => ({ id: c.id, title: c.title.slice(0, 120), at: new Date(c.at!).getTime() }))
    .filter(c => c.at > now)
    .sort((a, b) => a.at - b.at)
    .slice(0, 60)
let sent = ''
async function handOver() {
  const list = toRing(useClips.getState().clips),
    k = JSON.stringify(list)
  if (k === sent) return
  sent = k
  await native!.remind({ list }).catch(() => {
    sent = ''
  })
}
async function startPhone() {
  if (!native) return
  const see = async () => usePhone.setState({ can: true, on: (await native!.remindState()).on })
  await see().catch(() => {})
  let t = 0
  const soon = () => {
    clearTimeout(t)
    t = window.setTimeout(() => void handOver(), 400)
  }
  useClips.subscribe(soon)
  if (useClips.getState().ready) soon()
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void see().catch(() => {})
  })
}
doors.clip = id => {
  const go = () => {
    if (clip(id)) reminders.open?.(id)
    else reminders.open?.()
  }
  if (useClips.getState().ready) go()
  else {
    const off = useClips.subscribe(s => {
      if (s.ready) {
        off()
        go()
      }
    })
  }
}
export function startPosting() {
  void startPhone()
  whenBack(() => setTimeout(() => void catchUp(), 2500))
  setTimeout(() => {
    if (online()) void catchUp()
  }, 6000)
  setTimeout(remind, 5000)
  setInterval(remind, 30e3)
}
