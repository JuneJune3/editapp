import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import {
  Bell,
  CalendarClock,
  Check,
  CloudOff,
  Download,
  ExternalLink,
  Film,
  Plus,
  RefreshCw,
  Scissors,
  Send,
  Trash2,
  TriangleAlert,
  Upload,
  Video,
  X,
} from 'lucide-react'
import { useProfile } from '../account/profile'
import { Sheet } from '../cloud/Cloud'
import { useNet } from '../cloud/net'
import { me } from '../cloud/supa'
import { cx } from '../ui/bits'
import { StreakChip } from '../ui/StreakChip'
import { flush, openLib } from '../ui/library'
import { download, getData, setData } from '../ui/platform'
import { fail, get, openComp, set, toast } from '../ui/store'
import { clipFile, dropClips, patchClip, planClips, useClips, type Clip } from './myclips'
import {
  canShare,
  makeFiles,
  openPlace,
  PLACES,
  reminders,
  saveClip,
  shareClip,
  stopMaking,
  upload,
  useMaking,
  usePhoneReminders,
  type PhoneReminders,
  type Place,
} from './posting'
import { Score } from './score'
import { PostCalendar } from './PostCalendar'
import { apart, bestSlots, calendarFile, dayLabel, firstGuess, local, slots, STUDY, whenLabel, type Unit, type Where } from './schedtime'
import { connectYouTube, disconnectYouTube, openYouTube, useYouTube, youtubeState } from './youtube'
import './clipstab.css'

/** Everything about your clips: the tab on the home screen, the same thing over the editor, one clip up close, and when they post. */
type Tab = 'all' | 'plan'
const ui = create<{ open: boolean; tab: Tab; one: string | null; plan: string[] | null; home: 'projects' | 'clips' }>(() => ({
  open: false,
  tab: 'all',
  one: null,
  plan: null,
  home: 'projects',
}))
export const openClips = (tab: Tab = 'all', one: string | null = null) =>
  ui.setState(get().view === 'home' ? { home: 'clips', tab, one } : { open: true, tab, one })
export const openSchedule = () => openClips('plan')
export const useHomeTab = () => ui(s => s.home)
const shut = () => ui.setState({ open: false, one: null, plan: null })
reminders.open = id => openClips('plan', id ?? null)

const mb = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB')
const len = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const late = (c: Clip) => !!c.at && !c.posted && new Date(c.at).getTime() <= Date.now()
const state = (c: Clip) =>
  c.posted
    ? c.posted === 'youtube' && c.at && !late({ ...c, posted: undefined })
      ? `On YouTube, ${whenLabel(c.at)}`
      : 'Posted'
    : c.wait
      ? 'Goes up when you’re online'
      : late(c)
        ? 'Time to post'
        : c.at
          ? whenLabel(c.at)
          : 'No time yet'

/** The two tabs above the lists on both home screens. */
export function HomeTabs({ projects }: { projects: number }) {
  const at = useHomeTab(),
    n = useClips(s => s.clips.length)
  return (
    <div className="hm-tabs" role="tablist" aria-label="Your work">
      {(
        [
          ['projects', 'Projects', projects],
          ['clips', 'Clips', n],
        ] as const
      ).map(([k, t, c]) => (
        <button key={k} role="tab" aria-selected={at === k} onClick={() => ui.setState({ home: k })}>
          {t}
          {c > 0 && <em>{c}</em>}
        </button>
      ))}
      <StreakChip />
    </div>
  )
}

// ---- when they post ------------------------------------------------------------------------------------
interface Plan {
  mode: 'apart' | 'slots' | 'best'
  place: Where
  perDay: number
  every: number
  unit: Unit
  custom: boolean
  days: number[]
  times: string[]
}
const PLAN: Plan = {
  mode: 'apart',
  place: 'youtube',
  perDay: 1,
  every: 1,
  unit: 'd',
  custom: false,
  days: [1, 2, 3, 4, 5],
  times: ['12:00', '18:00'],
}
const GAPS: [string, number, Unit][] = [
  ['Every hour', 1, 'h'],
  ['Every 3 hours', 3, 'h'],
  ['Every 6 hours', 6, 'h'],
  ['Every 12 hours', 12, 'h'],
  ['Every day', 1, 'd'],
  ['Every 2 days', 2, 'd'],
  ['Every 3 days', 3, 'd'],
  ['Every week', 7, 'd'],
]
const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
  LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
/** Pick when each one goes out: a gap between them, or days and times that fill up. Any single time can be changed. */
export function Planner({ titles, onTimes }: { titles: string[]; onTimes: (t: string[]) => void }) {
  const clips = useClips(s => s.clips),
    taken = useMemo(() => clips.filter(c => c.at && !c.posted).map(c => c.at!), [clips])
  const [p, setP] = useState<Plan>(PLAN),
    [start, setStart] = useState(firstGuess()),
    [own, setOwn] = useState<Record<number, string>>({}),
    [ready, setReady] = useState(false)
  useEffect(() => {
    void getData<Plan>('plan', PLAN).then(x => {
      setP({ ...PLAN, ...x })
      setReady(true)
    })
  }, [])
  const put = (v: Partial<Plan>) => {
    const n = { ...p, ...v }
    setP(n)
    setOwn({})
    void setData('plan', n)
  }
  const base = useMemo(
    () =>
      p.mode === 'apart'
        ? start
          ? apart(titles.length, start, p.every, p.unit)
          : []
        : p.mode === 'best'
          ? bestSlots(titles.length, p.place, p.perDay, taken)
          : slots(titles.length, p.days, p.times, taken),
    [p, start, titles.length, taken],
  )
  const times = base.map((t, i) => own[i] ?? t),
    key = times.join()
  useEffect(() => {
    if (ready) onTimes(times)
  }, [key, ready])
  const gap = p.custom ? 'custom' : `${p.every}${p.unit}`
  return (
    <div className="pl">
      <div className="m-seg" role="group" aria-label="How to plan">
        {(
          [
            ['apart', 'How far apart'],
            ['slots', 'Days and times'],
            ['best', 'Best times'],
          ] as const
        ).map(([k, n]) => (
          <button key={k} type="button" aria-pressed={p.mode === k} onClick={() => put({ mode: k })}>
            {n}
          </button>
        ))}
      </div>
      {p.mode === 'apart' ? (
        <div className="pl-row">
          <label>
            First one
            <input
              className="c-in"
              type="datetime-local"
              value={start}
              min={local(new Date())}
              onChange={e => {
                setStart(e.target.value)
                setOwn({})
              }}
            />
          </label>
          <label>
            Then
            <select
              className="c-in"
              value={gap}
              onChange={e => {
                const g = GAPS.find(x => `${x[1]}${x[2]}` === e.target.value)
                put(g ? { every: g[1], unit: g[2], custom: false } : { custom: true })
              }}
            >
              {GAPS.map(([n, e, u]) => (
                <option key={n} value={`${e}${u}`}>
                  {n}
                </option>
              ))}
              <option value="custom">Something else</option>
            </select>
          </label>
          {p.custom && (
            <label className="pl-own">
              Every
              <span>
                <input
                  className="c-in"
                  type="number"
                  min={1}
                  max={999}
                  aria-label="How many"
                  value={p.every}
                  onChange={e => put({ every: Math.max(1, Math.min(999, Math.round(+e.target.value) || 1)) })}
                />
                <select className="c-in" aria-label="Hours or days" value={p.unit} onChange={e => put({ unit: e.target.value as Unit })}>
                  <option value="h">hours</option>
                  <option value="d">days</option>
                </select>
              </span>
            </label>
          )}
        </div>
      ) : p.mode === 'best' ? (
        <>
          <div className="pl-row">
            <label>
              Posting to
              <select className="c-in" value={p.place} onChange={e => put({ place: e.target.value as Where })}>
                <option value="youtube">YouTube Shorts</option>
                <option value="tiktok">TikTok</option>
                <option value="instagram">Instagram</option>
              </select>
            </label>
            <label>
              How many a day
              <select className="c-in" value={p.perDay} onChange={e => put({ perDay: +e.target.value })}>
                {(p.place === 'instagram' ? [1, 2] : [1, 2, 3]).map(n => (
                  <option key={n} value={n}>
                    {n === 1 ? 'One' : n === 2 ? 'Up to two' : 'Up to three'}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="c-note">
            When posts did best in{' '}
            <a href={STUDY[p.place]} target="_blank" rel="noreferrer">
              Buffer’s 2026 study
            </a>
            , in your own time zone. A good place to start; your own numbers know your audience better.
          </p>
        </>
      ) : (
        <>
          <div className="pl-days" role="group" aria-label="Days">
            {[1, 2, 3, 4, 5, 6, 0].map(d => (
              <button
                key={d}
                type="button"
                aria-label={LONG[d]}
                aria-pressed={p.days.includes(d)}
                onClick={() => put({ days: p.days.includes(d) ? p.days.filter(x => x !== d) : [...p.days, d] })}
              >
                {DAYS[d]}
              </button>
            ))}
          </div>
          <div className="pl-times">
            {p.times.map((t, i) => (
              <span key={i}>
                <input
                  className="c-in"
                  type="time"
                  aria-label={`Time ${i + 1}`}
                  value={t}
                  onChange={e => put({ times: p.times.map((x, j) => (j === i ? e.target.value : x)) })}
                />
                {p.times.length > 1 && (
                  <button
                    type="button"
                    className="x"
                    aria-label="Remove this time"
                    onClick={() => put({ times: p.times.filter((_, j) => j !== i) })}
                  >
                    <X size={14} />
                  </button>
                )}
              </span>
            ))}
            {p.times.length < 6 && (
              <button type="button" className="c-b" onClick={() => put({ times: [...p.times, '20:00'] })}>
                <Plus size={14} />
                Add a time
              </button>
            )}
          </div>
          {!p.days.length && <p className="ai-err">Pick at least one day.</p>}
        </>
      )}
      {times.length > 0 && (
        <ol className="pl-list">
          {titles.map((t, i) => (
            <li key={i}>
              <b>{t}</b>
              <input
                className="c-in"
                type="datetime-local"
                aria-label={`When “${t}” posts`}
                value={times[i] ?? ''}
                onChange={e => setOwn({ ...own, [i]: e.target.value })}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
function PlanSheet({ ids, done }: { ids: string[]; done: () => void }) {
  const all = useClips(s => s.clips),
    can = all.filter(c => !c.posted && (ids.includes(c.id) || !c.at)),
    [on, setOn] = useState(() => new Set(ids)),
    [times, setTimes] = useState<string[]>([])
  // oldest first, and clips from one video in the order they were found
  const picked = can.filter(c => on.has(c.id)).sort((a, b) => a.made.localeCompare(b.made))
  const flip = (id: string) =>
    setOn(s => {
      const n = new Set(s)
      if (!n.delete(id)) n.add(id)
      return n
    })
  const save = () => {
    planClips(Object.fromEntries(picked.map((c, i) => [c.id, times[i]]).filter(x => x[1])))
    ui.setState({ tab: 'plan' })
    toast(picked.length === 1 ? 'Planned.' : `${picked.length} clips are planned.`)
    done()
  }
  return (
    <Sheet
      title="Plan posts"
      onClose={done}
      foot={
        <>
          <button className="c-b" onClick={done}>
            Cancel
          </button>
          <button className="c-b pri" disabled={!picked.length || times.length < picked.length || times.some(t => !t)} onClick={save}>
            <CalendarClock size={15} />
            Plan {picked.length || ''}
          </button>
        </>
      }
    >
      {can.length > 1 && (
        <div className="pl-pick">
          {can.map(c => (
            <button key={c.id} aria-pressed={on.has(c.id)} aria-label={c.title} title={c.title} onClick={() => flip(c.id)}>
              {c.thumb ? <img src={c.thumb} alt="" /> : <Film size={20} />}
              {on.has(c.id) && (
                <i>
                  <Check size={13} />
                </i>
              )}
            </button>
          ))}
        </div>
      )}
      {picked.length ? (
        <Planner titles={picked.map(c => c.title)} onTimes={setTimes} />
      ) : (
        <p className="c-note">Pick the clips you want to post.</p>
      )}
    </Sheet>
  )
}

// ---- one clip ------------------------------------------------------------------------------------------
function One({ c, done }: { c: Clip; done: () => void }) {
  const [b, setB] = useState<Blob | null>(null),
    [busy, setBusy] = useState(''),
    [asked, setAsked] = useState(false),
    [gone, setGone] = useState(false),
    making = useMaking(),
    on = useNet(s => s.on),
    share = canShare()
  const url = useMemo(() => b && URL.createObjectURL(b), [b]),
    here = making.id === c.id,
    can = useCanUpload(),
    yt = useYt(can)
  useEffect(() => {
    setB(null)
    if (c.bytes) void clipFile(c.id).then(x => setB(x ?? null))
  }, [c.id, c.bytes])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  const act = (say: string, f: () => Promise<unknown>) => async () => {
    setBusy(say)
    try {
      await f()
    } catch (e) {
      fail(e)
    } finally {
      setBusy('')
    }
  }
  const hand = (to?: Place) =>
    act('post', async () => {
      if (await (to ? openPlace(c, b!, to) : shareClip(c, b!))) setAsked(true)
    })
  const edit = act('open', async () => {
    if (!get().project.comps[c.comp]) {
      if (!c.project || !(await getData<unknown>('proj-' + c.project, null)))
        throw new Error('The project this clip came from isn’t on this device any more. The video is still here.')
      await flush()
      await openLib(c.project)
    }
    set({ view: 'edit' })
    openComp(c.comp)
    shut()
  })
  const bad = making.bad[c.id]
  return (
    <Sheet title="Clip" onClose={done} wide>
      <div className="k1">
        <div className="k1-v" style={{ aspectRatio: `${c.w} / ${c.h}` }}>
          {url ? (
            <video src={url} controls playsInline poster={c.thumb} />
          ) : here ? (
            <div className="k1-w">
              <div className="ai-spin" />
              Making the video, {Math.round(making.done * 100)}%
            </div>
          ) : (
            <div className="k1-w">
              {bad ? (
                <>
                  <TriangleAlert size={22} />
                  {bad}
                </>
              ) : (
                'The video isn’t made yet.'
              )}
              <button className="c-b pri" onClick={() => void makeFiles([c.id])}>
                <RefreshCw size={15} />
                Make the video
              </button>
            </div>
          )}
        </div>
        <div className="k1-f">
          {c.score && (
            <p className="k1-s">
              <Score n={c.score} />
              <span>{c.why || 'The AI’s guess at how likely people are to keep watching.'}</span>
            </p>
          )}
          <label>
            Title
            <input className="c-in" value={c.title} maxLength={100} onChange={e => patchClip(c.id, { title: e.target.value })} />
          </label>
          <label>
            Caption
            <textarea
              className="c-in"
              rows={3}
              maxLength={4900}
              value={c.caption}
              placeholder="What it says under the video"
              onChange={e => patchClip(c.id, { caption: e.target.value })}
            />
          </label>
          {!c.posted && (
            <label>
              Posts at
              <span className="k1-at">
                <input
                  className="c-in"
                  type="datetime-local"
                  value={c.at ?? ''}
                  onChange={e => patchClip(c.id, { at: e.target.value || undefined, told: false })}
                />
                {c.at && (
                  <button className="c-b" onClick={() => patchClip(c.id, { at: undefined })}>
                    Clear
                  </button>
                )}
              </span>
            </label>
          )}
          {c.posted ? (
            <p className="k-ok">
              <Check size={15} />
              {state(c)}
              <button className="c-link" onClick={() => patchClip(c.id, { posted: undefined, told: true })}>
                Not posted after all
              </button>
            </p>
          ) : (
            <>
              <div className="k1-post">
                <h4>Post it</h4>
                {share ? (
                  <button className="c-b pri" disabled={!b || !!busy} onClick={hand()}>
                    <Send size={15} />
                    Share to an app
                  </button>
                ) : (
                  PLACES.map(([k, n]) => (
                    <button key={k} className="c-b" disabled={!b || !!busy} onClick={hand(k)}>
                      <ExternalLink size={14} />
                      {n}
                    </button>
                  ))
                )}
              </div>
              {asked ? (
                <div className="k1-ask">
                  <span>Did you post it?</span>
                  <button className="c-b" onClick={() => setAsked(false)}>
                    Not yet
                  </button>
                  <button
                    className="c-b pri"
                    onClick={() => {
                      patchClip(c.id, { posted: 'hand' })
                      setAsked(false)
                    }}
                  >
                    Yes
                  </button>
                </div>
              ) : (
                <p className="c-note">
                  {share
                    ? 'Your caption is copied, so you can paste it in.'
                    : 'Saves the video, copies your caption and opens the site’s upload page.'}
                </p>
              )}
              {can && yt === 'ready' && (
                <div className="k1-yt">
                  <h4>
                    <Video size={15} />
                    Send it to YouTube from here
                  </h4>
                  <div className="ai-row">
                    <select
                      className="c-in"
                      aria-label="Who can see it"
                      value={c.privacy ?? 'public'}
                      onChange={e => patchClip(c.id, { privacy: e.target.value as Clip['privacy'] })}
                    >
                      <option value="public">Public</option>
                      <option value="unlisted">Unlisted</option>
                      <option value="private">Private</option>
                    </select>
                    <label className="ai-mini">
                      <input type="checkbox" checked={!!c.kids} onChange={e => patchClip(c.id, { kids: e.target.checked })} />
                      Made for kids
                    </label>
                  </div>
                  <button
                    className="c-b pri"
                    disabled={!b || !!busy}
                    onClick={act('yt', async () => {
                      if (!on) {
                        patchClip(c.id, { wait: true })
                        return toast('It goes up by itself when you’re back online.')
                      }
                      await upload(c)
                      toast(
                        c.at && !late(c) && (c.privacy ?? 'public') === 'public'
                          ? `It’s on YouTube and goes public ${whenLabel(c.at)}.`
                          : 'It’s on YouTube.',
                      )
                    })}
                  >
                    <Upload size={15} />
                    {busy === 'yt'
                      ? 'Uploading…'
                      : c.at && !late(c) && (c.privacy ?? 'public') === 'public'
                        ? 'Upload and schedule'
                        : 'Upload'}
                  </button>
                  <p className="c-note">
                    By uploading you agree to{' '}
                    <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">
                      YouTube’s Terms
                    </a>
                    , and confirm you have the rights to this video.
                  </p>
                </div>
              )}
            </>
          )}
          <div className="k1-more">
            <button className="c-b" disabled={!!busy} onClick={edit}>
              <Scissors size={14} />
              Open the edit
            </button>
            <button className="c-b" disabled={!b || !!busy} onClick={act('save', () => saveClip(c, b!))}>
              <Download size={14} />
              Save video
            </button>
            <button className="c-b bad" onClick={() => setGone(true)}>
              <Trash2 size={14} />
              Delete
            </button>
          </div>
          {gone && (
            <div className="k1-ask">
              <span>Delete this clip? The edit stays in its project.</span>
              <button className="c-b" onClick={() => setGone(false)}>
                Keep it
              </button>
              <button
                className="c-b pri"
                onClick={() => {
                  dropClips([c.id])
                  done()
                }}
              >
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
    </Sheet>
  )
}

// ---- YouTube posting, once Google allows it ------------------------------------------------------------
const useCanUpload = () => {
  const o = useYouTube(s => s.open),
    a = useProfile(s => s.admin)
  return o || a
}
function useYt(can: boolean) {
  const [s, setS] = useState<'ready' | 'expired' | 'no'>('no')
  useEffect(() => {
    if (!can) return
    const look = () => void youtubeState().then(setS)
    look()
    const h = setInterval(look, 15000)
    return () => clearInterval(h)
  }, [can])
  return s
}
function YouTubeBar({ due }: { due: Clip[] }) {
  const can = useCanUpload(),
    open = useYouTube(s => s.open),
    admin = useProfile(s => s.admin),
    yt = useYt(can),
    on = useNet(s => s.on),
    [busy, setBusy] = useState('')
  if (!can || !me()) return null
  const all = async () => {
    const todo = due.filter(c => c.bytes)
    let n = 0
    try {
      for (const c of todo) {
        setBusy(`Uploading ${n + 1} of ${todo.length}`)
        await upload(c)
        n++
      }
      toast(`${n} ${n === 1 ? 'clip is' : 'clips are'} on YouTube. It releases each one at its time.`)
    } catch (e) {
      fail(e)
      if (n) toast(`${n} went up before it stopped.`)
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="k-yt">
      {yt === 'ready' ? (
        <>
          <span className="k-ok">
            <Video size={15} />
            YouTube connected
          </span>
          <button className="c-link" onClick={() => void disconnectYouTube().then(() => toast('YouTube is disconnected.'))}>
            Disconnect
          </button>
          <span className="sp" />
          {due.length > 0 && (
            <button className="c-b pri" disabled={!!busy || !on} onClick={() => void all()}>
              <Upload size={14} />
              {busy || `Upload all ${due.length}`}
            </button>
          )}
        </>
      ) : (
        <button
          className="c-b"
          disabled={!on}
          onClick={() => void connectYouTube().then(() => toast('Finishing the YouTube connection…'), fail)}
        >
          <Video size={15} />
          {yt === 'expired' ? 'Reconnect YouTube' : 'Connect YouTube'}
        </button>
      )}
      {admin && (
        <label className="ai-mini k-sw">
          <input type="checkbox" checked={open} onChange={e => void openYouTube(e.target.checked).catch(fail)} />
          <span>
            Everyone can connect YouTube
            <small>
              {open
                ? 'Turn this off if Google takes its approval back.'
                : 'Only you see this. Turn it on after Google approves EditApp. Until then YouTube locks every video uploaded from here as private, for good.'}
            </small>
          </span>
        </label>
      )}
    </div>
  )
}

// ---- the lists -----------------------------------------------------------------------------------------
export function ClipsView({ onFind }: { onFind: () => void }) {
  const { clips, ready } = useClips(),
    tab = ui(s => s.tab),
    making = useMaking(),
    on = useNet(s => s.on),
    [note, setNote] = useState(typeof Notification === 'undefined' ? 'none' : Notification.permission),
    [cal, setCal] = useState(() => {
      try {
        return localStorage.getItem('clips-cal') !== 'list'
      } catch {
        return true
      }
    }),
    phone = usePhoneReminders(),
    show = (v: boolean) => {
      setCal(v)
      try {
        localStorage.setItem('clips-cal', v ? 'cal' : 'list')
      } catch {
        /* only a preference */
      }
    }
  const plan = useMemo(() => clips.filter(c => c.at).sort((a, b) => a.at!.localeCompare(b.at!)), [clips]),
    open = plan.filter(c => !c.posted),
    done = plan.filter(c => c.posted).reverse(),
    free = clips.filter(c => !c.at && !c.posted),
    total = clips.reduce((n, c) => n + c.bytes, 0),
    now = clips.find(c => c.id === making.id)
  if (!ready) return <p className="c-note">Loading…</p>
  if (!clips.length)
    return (
      <div className="k-none">
        <Film size={28} />
        <p>
          Your clips are kept here. Find the best moments in a long video, or open an edit and choose <b>Save to my clips</b>.
        </p>
        <button className="c-b pri" disabled={!on} onClick={onFind}>
          <Scissors size={15} />
          Find clips with AI
        </button>
      </div>
    )
  let day = ''
  const row = (c: Clip) => {
    const d = dayLabel(c.at!),
      head = d !== day
    day = d
    return (
      <li key={c.id}>
        {head && <h4>{d}</h4>}
        <div className={cx('k-row', late(c) && 'late', c.posted && 'done')}>
          <button className="k-t" aria-label={`Open ${c.title}`} onClick={() => ui.setState({ one: c.id })}>
            {c.thumb ? <img src={c.thumb} alt="" /> : <Film size={18} />}
          </button>
          <button className="k-n" onClick={() => ui.setState({ one: c.id })}>
            <b>{c.title}</b>
            <span>
              {c.posted
                ? state(c)
                : late(c)
                  ? 'Time to post'
                  : c.wait
                    ? 'Goes up when you’re online'
                    : c.bytes
                      ? 'Ready'
                      : 'Video not made yet'}
            </span>
          </button>
          {c.posted ? (
            <Check size={16} className="k-ok" />
          ) : (
            <>
              <input
                className="c-in"
                type="datetime-local"
                aria-label={`When “${c.title}” posts`}
                value={c.at}
                onChange={e => {
                  if (e.target.value) patchClip(c.id, { at: e.target.value, told: false })
                }}
              />
              <button className="c-b" onClick={() => ui.setState({ one: c.id })}>
                Post
              </button>
            </>
          )}
        </div>
      </li>
    )
  }
  return (
    <div className="k">
      <div className="k-bar">
        <div className="m-seg" role="group" aria-label="Show">
          {(
            [
              ['all', 'All', clips.length],
              ['plan', 'Schedule', open.length],
            ] as const
          ).map(([k, t, n]) => (
            <button key={k} aria-pressed={tab === k} onClick={() => ui.setState({ tab: k })}>
              {t}
              {n > 0 && <em>{n}</em>}
            </button>
          ))}
        </div>
        <span className="sp" />
        {free.length > 0 && (
          <button className="c-b" onClick={() => ui.setState({ plan: free.map(c => c.id) })}>
            <CalendarClock size={15} />
            Plan posts
          </button>
        )}
        <button className="c-b" disabled={!on} onClick={onFind}>
          <Scissors size={15} />
          Find clips
        </button>
      </div>
      {making.id && (
        <div className="k-making" role="status">
          <div className="ai-spin" />
          <div>
            <b>Saving {now?.title ?? 'a clip'}</b>
            <span>{making.left > 1 ? `${making.left} to go. You can keep editing.` : 'You can keep editing.'}</span>
            <div className="pbar">
              <i style={{ width: `${making.done * 100}%` }} />
            </div>
          </div>
          <button className="c-b" onClick={stopMaking}>
            Stop
          </button>
        </div>
      )}
      {tab === 'all' ? (
        <ul className="k-grid">
          {clips.map(c => (
            <li key={c.id}>
              <button onClick={() => ui.setState({ one: c.id })} aria-label={`Open ${c.title}`}>
                <span className="k-pic">
                  {c.thumb ? (
                    <img src={c.thumb} alt="" loading="lazy" />
                  ) : making.id === c.id ? (
                    <em>{Math.round(making.done * 100)}%</em>
                  ) : (
                    <Film size={24} />
                  )}
                  {c.dur > 0 && <i>{len(c.dur)}</i>}
                  {c.posted ? (
                    <u>
                      <Check size={13} />
                    </u>
                  ) : c.score ? (
                    <Score n={c.score} />
                  ) : null}
                </span>
                <b>{c.title}</b>
                <span className={cx('k-s', late(c) && 'late', making.bad[c.id] && 'late')}>
                  {making.bad[c.id] ? 'Couldn’t be made' : c.bytes ? state(c) : making.id === c.id ? 'Saving' : 'Not made yet'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <YouTubeBar due={open} />
          {plan.length > 0 && (
            <div className="k-line">
              <div className="m-seg" role="group" aria-label="View">
                {(
                  [
                    [true, 'Month'],
                    [false, 'List'],
                  ] as const
                ).map(([v, n]) => (
                  <button key={n} aria-pressed={cal === v} onClick={() => show(v)}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!plan.length ? (
            <div className="k-none">
              <CalendarClock size={28} />
              <p>Nothing is planned yet. Pick when your clips post, or how far apart.</p>
              <button className="c-b pri" onClick={() => ui.setState({ plan: free.map(c => c.id) })}>
                <CalendarClock size={15} />
                Plan posts
              </button>
            </div>
          ) : (
            <>
              {cal ? <PostCalendar clips={clips} open={id => ui.setState({ one: id })} /> : <ul className="k-plan">{open.map(row)}</ul>}
              {!cal && done.length > 0 && (
                <details className="k-old">
                  <summary>Posted ({done.length})</summary>
                  <ul className="k-plan">
                    {done.slice(0, 60).map(c => {
                      day = dayLabel(c.at!)
                      return row(c)
                    })}
                  </ul>
                </details>
              )}
              {open.length > 0 && (
                <Reminders open={open} note={note} ask={() => void Notification.requestPermission().then(setNote)} phone={phone} />
              )}
            </>
          )}
        </>
      )}
      <p className="k-foot">
        {!on && (
          <>
            <CloudOff size={13} />
            You’re offline.{' '}
          </>
        )}
        {clips.length} {clips.length === 1 ? 'clip' : 'clips'}
        {total > 0 && `, ${mb(total)}`}, kept on this device
      </p>
    </div>
  )
}
/** How you hear that it's time. The Android app rings by itself; anywhere else your own calendar can. */
function Reminders({ open, note, ask, phone }: { open: Clip[]; note: string; ask: () => void; phone: PhoneReminders }) {
  const save = () => {
    const t = calendarFile(open.filter(c => !late(c)).map(c => ({ id: c.id, title: c.title, caption: c.caption, at: c.at! })))
    download('EditApp posts.ics', new Blob([t], { type: 'text/calendar' }))
    toast('Open the file to add these to your calendar. It reminds you, also with EditApp closed.')
  }
  if (phone.can)
    return (
      <div className="k-line">
        {phone.on ? (
          <span className="k-ok">
            <Bell size={15} />
            Your phone reminds you, also with EditApp closed
          </span>
        ) : (
          <button className="c-b" onClick={() => void phone.ask()}>
            <Bell size={14} />
            Remind me on this phone
          </button>
        )}
      </div>
    )
  return (
    <>
      <div className="k-line">
        <button className="c-b" onClick={save}>
          <CalendarClock size={14} />
          Add to my calendar
        </button>
        {note === 'default' && (
          <button className="c-link k-bell" onClick={ask}>
            <Bell size={14} />
            Show a notification when it’s time
          </button>
        )}
      </div>
      <p className="c-note">EditApp reminds you while it’s open. Your calendar can do it when it’s closed.</p>
    </>
  )
}
/** What opens on top: over the editor the whole list, and one clip or the planner from anywhere. */
export function Clips({ onFind }: { onFind: () => void }) {
  const { open, one, plan } = ui(),
    c = useClips(s => s.clips.find(x => x.id === one))
  return (
    <>
      {open && !c && !plan && (
        <Sheet title="My clips" onClose={shut} wide>
          <ClipsView
            onFind={() => {
              shut()
              onFind()
            }}
          />
        </Sheet>
      )}
      {c && <One key={c.id} c={c} done={() => ui.setState({ one: null })} />}
      {plan && !c && <PlanSheet ids={plan} done={() => ui.setState({ plan: null })} />}
    </>
  )
}
