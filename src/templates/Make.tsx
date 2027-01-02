import { useEffect, useMemo, useState } from 'react'
import { Check, Film, Image as ImageIcon, LayoutTemplate, Music2, Plus, Shuffle, Upload } from 'lucide-react'
import { cx } from '../ui/bits'
import { fail, get, toast, useS } from '../ui/store'
import { confirmLeave } from '../ui/persist'
import { openShown, Thumb, useProjects } from '../ui/Projects'
import { useAcc } from '../cloud/supa'
import { useNet } from '../cloud/net'
import { openPanel } from '../cloud/Cloud'
import { keepOwn, publish, type Making } from './api'
import { spotsOf, wordsOf } from './doc'
import { again, leave, openTemplate, secs, Shell } from './shell'

/** Turn an edit into a template: name the spots, choose which words people can change, then share it with everyone or keep it. */
const KINDS = [
  ['edits', 'Edits'],
  ['photos', 'Photos'],
  ['words', 'Words'],
  ['vlog', 'Vlog'],
  ['gaming', 'Gaming & sports'],
  ['parties', 'Parties & love'],
  ['shop', 'Shop'],
] as const
const ICON = { audio: Music2, image: ImageIcon, video: Film }

/** No edit is open yet: pick one of yours. */
function Pick({ none }: { none: boolean }) {
  const all = useProjects(),
    [busy, setBusy] = useState(false),
    list = all?.filter(i => i.where !== 'account' && !i.photo)
  return (
    <Shell
      title="Make a template"
      back="feed"
      foot={
        <button
          className="c-b"
          onClick={() => {
            leave()
            toast('Make your edit first. Then choose “Make a template” in its menu.')
          }}
        >
          <Plus size={15} />
          Start a new edit
        </button>
      }
    >
      <p className="c-lead">
        {none
          ? 'This edit has no clips or photos yet, and those become the spots people fill. Pick another one:'
          : list && !list.length
            ? 'Any edit can be a template. You don’t have one on this device yet, so make one first.'
            : 'Which edit do you want to turn into one?'}
      </p>
      {list && list.length > 0 && (
        <div className="mk-pick">
          {list.slice(0, 24).map(i => (
            <button
              key={i.id}
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  if (await confirmLeave()) await openShown(i)
                } catch (e) {
                  fail(e)
                } finally {
                  setBusy(false)
                }
              }}
            >
              <span style={{ aspectRatio: '1' }}>
                <Thumb i={i} />
              </span>
              <b>{i.name}</b>
            </button>
          ))}
        </div>
      )}
    </Shell>
  )
}

export function Make() {
  const who = useAcc(s => s.me),
    on = useNet(s => s.on),
    project = useS(s => s.project),
    c = useS(s => s.project.comps[s.comp]),
    view = useS(s => s.view)
  const spots = useMemo(() => (view === 'edit' && c ? spotsOf(project, c.id) : []), [project, c, view]),
    words = useMemo(() => (view === 'edit' && c ? wordsOf(c, true) : []), [c, view]),
    clips = spots.filter(s => s.kind !== 'audio')
  const [name, setName] = useState(''),
    [about, setAbout] = useState(''),
    [kind, setKind] = useState(''),
    [names, setNames] = useState<Record<string, string>>({}),
    [fixed, setFixed] = useState<string[]>([]),
    [bare, setBare] = useState(false),
    [busy, setBusy] = useState<string | null>(null)
  // another edit starts over; captions are what someone said, so they start out as not for changing
  useEffect(() => {
    if (view === 'edit' && c) {
      setName(project.name === 'Untitled' ? '' : project.name)
      setNames({})
      setFixed(
        wordsOf(c, true)
          .filter(l => l.cap || l.fixed)
          .map(l => l.id),
      )
    }
  }, [project.id, c?.id, view])
  if (view !== 'edit' || !clips.length) return <Pick none={view === 'edit' && !!c?.layers.length} />
  const run = (share: boolean) => async () => {
    const m: Making = { name, about, tags: kind ? [kind] : [], names, fixed, bare }
    setBusy('Getting ready…')
    try {
      const t = share ? await publish(m, setBusy) : await keepOwn(m)
      again()
      toast(
        !share
          ? 'Saved on this device. It’s under Templates, Yours.'
          : t.hidden
            ? 'Shared. It needs a quick look before others can see it.'
            : 'Your template is up. Send people the link.',
      )
      openTemplate(t)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(null)
    }
  }
  if (busy)
    return (
      <Shell title="Making your template">
        <div className="ai-prog">
          <div className="ai-spin" />
          <p>{busy}</p>
        </div>
      </Shell>
    )
  return (
    <Shell
      title="Make a template"
      back="feed"
      foot={
        <>
          <button className="c-b" disabled={!name.trim()} onClick={run(false)}>
            Keep it for myself
          </button>
          {who || !on ? (
            <button className="c-b pri" disabled={!name.trim() || !on} onClick={run(true)}>
              <Upload size={15} />
              {on ? 'Share with everyone' : 'Offline'}
            </button>
          ) : (
            <button className="c-b pri" onClick={() => openPanel('signin')}>
              Sign in to share it
            </button>
          )}
        </>
      }
    >
      <p className="c-lead">People get your text, effects, timing and transitions, and put their own clips in.</p>
      <div className="ai-field">
        <label htmlFor="tp-name">Name</label>
        <input
          id="tp-name"
          className="c-in"
          maxLength={60}
          value={name}
          placeholder="What is it for?"
          onChange={e => setName(e.target.value)}
        />
      </div>
      <div className="ai-field">
        <span className="mk-l">Kind</span>
        <div className="mk-kinds" role="group" aria-label="Kind">
          {KINDS.map(([k, t]) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setKind(kind === k ? '' : k)}>
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="ai-field">
        <label htmlFor="tp-about">
          Description <span style={{ fontWeight: 400 }}>(optional)</span>
        </label>
        <textarea id="tp-about" className="c-in" rows={2} maxLength={300} value={about} onChange={e => setAbout(e.target.value)} />
      </div>
      <details className="mk-more" open={spots.length < 4}>
        <summary>
          <Film size={15} />
          {clips.length} {clips.length === 1 ? 'spot' : 'spots'} for clips{spots.length > clips.length ? ', and a song' : ''}
          <small>Say what goes where</small>
        </summary>
        <ul>
          {spots.map(s => {
            const Ic = ICON[s.kind as 'video']
            return (
              <li key={s.id}>
                <Ic size={15} />
                <input
                  className="c-in"
                  maxLength={40}
                  aria-label={`What goes in ${s.name}`}
                  placeholder={s.name}
                  value={names[s.id] ?? ''}
                  onChange={e => setNames({ ...names, [s.id]: e.target.value })}
                />
                <small>{secs(s.at)}</small>
              </li>
            )
          })}
        </ul>
      </details>
      {words.length > 0 && (
        <details className="mk-more" open={words.length < 4}>
          <summary>
            <LayoutTemplate size={15} />
            {words.length - fixed.length} of {words.length} {words.length === 1 ? 'text' : 'texts'} people can change
            <small>Untick the ones that stay</small>
          </summary>
          <ul>
            {words.map(l => (
              <li key={l.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={!fixed.includes(l.id)}
                    onChange={e => setFixed(e.target.checked ? fixed.filter(x => x !== l.id) : [...fixed, l.id])}
                  />
                  <span>{l.text!.text.replace(/\s*\n\s*/g, ' ') || 'Empty text'}</span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      )}
      <label className={cx('mk-show', !bare && 'on')}>
        <input type="checkbox" checked={!bare} onChange={e => setBare(!e.target.checked)} />
        <span>
          <b>Show my clips in the preview</b>
          {bare
            ? 'The preview shows plain colors where the clips go.'
            : 'Everyone who looks at the template sees them. They aren’t in the template itself.'}
        </span>
      </label>
      {get().project.from && (
        <p className="tp-remix">
          <Shuffle size={14} />
          It will say it’s a remix of “{get().project.from!.name}” by {get().project.from!.by}.
        </p>
      )}
      <p className="c-note">
        <Check size={13} /> It’s up as soon as you share it, with your name on it. Share only what you made yourself. Songs aren’t included:
        people add their own.
      </p>
    </Shell>
  )
}
