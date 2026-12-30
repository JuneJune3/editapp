import { useEffect, useState } from 'react'
import { Check, Link2, Plus, Trash2, Users } from 'lucide-react'
import { Face } from '../cloud/Cloud'
import { DiscordMark, GoogleMark } from '../cloud/marks'
import { connect, me, useLinked, ways, type Provider, type Way } from '../cloud/supa'
import { cx } from '../ui/bits'
import { fail, toast } from '../ui/store'
import { addProfile, dropProfile, MOST_PROFILES, switchProfile, useMine, useProfile } from './profile'

function NewProfile({ done }: { done: () => void }) {
  const [name, setName] = useState(''),
    [user, setUser] = useState(''),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    setErr('')
    try {
      await addProfile(name.trim(), user)
      done()
      toast(`You’re now ${name.trim()}.`)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="ac-form in"
      onSubmit={e => {
        e.preventDefault()
        void save()
      }}
    >
      <label>
        Name
        <input className="c-in" value={name} maxLength={60} autoFocus onChange={e => setName(e.target.value)} />
      </label>
      <label>
        Username
        <span className="ac-at">
          <i>@</i>
          <input
            className="c-in"
            value={user}
            maxLength={20}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            onChange={e => setUser(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
          />
        </span>
      </label>
      {err && (
        <p className="ac-err" role="alert">
          {err}
        </p>
      )}
      <div className="ac-btns">
        <button type="button" className="c-b" onClick={done}>
          Cancel
        </button>
        <button className="c-b pri" disabled={busy || !name.trim() || user.length < 3}>
          {busy ? 'Making it…' : 'Make profile'}
        </button>
      </div>
    </form>
  )
}

/** Several names under one sign-in. */
export function Profiles() {
  const l = useMine(s => s.l),
    p = useProfile(s => s.p),
    [add, setAdd] = useState(false),
    [sure, setSure] = useState(''),
    [busy, setBusy] = useState(false)
  if (!l || !p) return null
  const act = async (f: () => Promise<unknown>, say: string) => {
    setBusy(true)
    try {
      await f()
      setSure('')
      toast(say)
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const going = l.find(x => x.id === sure)
  return (
    <section className="ac-card">
      <header>
        <Users size={17} />
        <h4>Profiles</h4>
      </header>
      <p>
        Use another name without signing out. Each profile has its own name, username and templates. Friends, messages, credits and Plus are
        shared.
      </p>
      {l.length > 0 && (
        <ul className="ac-pros">
          {l.map(x => (
            <li key={x.id} className={cx(x.on && 'on')}>
              <Face id={x.first ? me()!.id : x.id} name={x.name} size={34} />
              <span>
                <b>{x.name}</b>
                <small>
                  @{x.username}
                  {x.templates > 0 && ` · ${x.templates} ${x.templates === 1 ? 'template' : 'templates'}`}
                </small>
              </span>
              {x.on ? (
                <em>
                  <Check size={14} />
                  Using
                </em>
              ) : (
                <>
                  <button className="c-b" disabled={busy} onClick={() => void act(() => switchProfile(x.id), `You’re now ${x.name}.`)}>
                    Use
                  </button>
                  <button className="x" disabled={busy} aria-label={`Delete ${x.name}`} onClick={() => setSure(sure === x.id ? '' : x.id)}>
                    <Trash2 size={16} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {going && (
        <div className="ac-sure">
          <p>
            Delete the profile {going.name}?{going.templates > 0 && ' Its templates move to the profile you’re using.'} Its username becomes
            free for anyone.
          </p>
          <div className="ac-btns">
            <button className="c-b" onClick={() => setSure('')}>
              Keep it
            </button>
            <button className="c-b pri bad" disabled={busy} onClick={() => void act(() => dropProfile(going.id), 'Profile deleted.')}>
              Delete profile
            </button>
          </div>
        </div>
      )}
      {add ? (
        <NewProfile done={() => setAdd(false)} />
      ) : (
        l.length < MOST_PROFILES && (
          <div className="ac-btns">
            <button className="c-b" onClick={() => setAdd(true)}>
              <Plus size={15} />
              New profile
            </button>
          </div>
        )
      )}
    </section>
  )
}

const BOTH: [Provider, string, () => React.ReactNode][] = [
  ['google', 'Google', GoogleMark],
  ['discord', 'Discord', DiscordMark],
]
/** Google and Discord, both on this account. */
export function Connected() {
  const n = useLinked(s => s.n),
    [l, setL] = useState<Way[] | null>(null),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    void ways()
      .then(w => live && setL(w))
      .catch(() => {})
    // the sign-in page opens in another window from the apps, so look again when this one is back
    const back = () => setBusy(false)
    addEventListener('focus', back)
    return () => {
      live = false
      removeEventListener('focus', back)
    }
  }, [n])
  if (!l) return null
  const act = async (f: () => Promise<unknown>, say = '') => {
    setBusy(true)
    try {
      await f()
      if (say) {
        setBusy(false)
        toast(say)
      }
    } catch (e) {
      setBusy(false)
      fail(e)
    }
  }
  return (
    <section className="ac-card">
      <header>
        <Link2 size={17} />
        <h4>Ways to sign in</h4>
      </header>
      <p>Connect both, and either one opens this account.</p>
      <ul className="ac-pros">
        {BOTH.map(([k, name, Mark]) => {
          const w = l.find(x => x.provider === k)
          return (
            <li key={k}>
              <i className="ac-mark">
                <Mark />
              </i>
              <span>
                <b>{name}</b>
                <small>{w ? w.email || 'Connected' : 'Not connected'}</small>
              </span>
              {!w ? (
                <button className="c-b pri" disabled={busy} onClick={() => void act(() => connect(k))}>
                  Connect
                </button>
              ) : (
                l.length > 1 && (
                  <button className="c-b" disabled={busy} onClick={() => void act(w.drop, `${name} is disconnected.`)}>
                    Disconnect
                  </button>
                )
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
