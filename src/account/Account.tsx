import { askPlus } from '../plus/gate'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import {
  ArrowLeft,
  BadgeCheck,
  ChevronRight,
  CircleUser,
  Eye,
  EyeOff,
  Gift,
  Inbox,
  KeyRound,
  LogOut,
  Settings as Gear,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { refreshCredits, useCredits } from '../ai/builtin'
import { loadSwitches } from '../ai/youtube'
import { CopyBtn, Face, openSignIn, shareLink } from '../cloud/Cloud'
import { unread, usePals } from '../cloud/friends'
import { SITE } from '../cloud/linkparse'
import { doors } from '../cloud/links'
import { leaveRoom } from '../cloud/room'
import { justProved, MIN_PASSWORD, setPassword, signOut, useAcc } from '../cloud/supa'
import { openChallenge } from '../community/Challenge'
import { openInbox } from '../community/Inbox'
import { inbox } from '../community/api'
import { openTemplates } from '../templates/Templates'
import { cx, Fan } from '../ui/bits'
import { fail, toast } from '../ui/store'
import { Friends } from './Friends'
import { deleteAccount, loadMine, loadProfile, saveProfile, useMine, useProfile, type Profile } from './profile'
import { getPlus, loadPlus, startTrial, stopPlus, trialEnds, usePlus, type Every } from './plus'
import { Gets, PlanPick, useLess } from '../plus/PlusSheet'
import { SupportCard } from './Support'
import { change, useSettings } from './settings'
import { SettingsPage } from './SettingsPage'
import { Connected, Profiles } from './Profiles'
import './account.css'

/** Your account: who you are, your friends, and how the app behaves. */
export type AccountTab = 'me' | 'friends' | 'settings'
export const useAccount = create<{ open: boolean; tab: AccountTab; add: string; pw: boolean }>(() => ({
  open: false,
  tab: 'me',
  add: '',
  pw: false,
}))
export const openAccount = (tab: AccountTab = 'me', add = '') => useAccount.setState({ open: true, tab, add })
export const closeAccount = () => useAccount.setState({ open: false, add: '', pw: false })
doors.password = () => useAccount.setState({ open: true, tab: 'me', add: '', pw: true })

function EditProfile({ p, done }: { p: Profile; done: () => void }) {
  const [name, setName] = useState(p.name),
    [user, setUser] = useState(p.username),
    [bio, setBio] = useState(p.bio),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    setErr('')
    try {
      await saveProfile({ name: name.trim(), username: user, bio: bio.trim() })
      done()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="ac-form"
      onSubmit={e => {
        e.preventDefault()
        void save()
      }}
    >
      <label>
        Name
        <input className="c-in" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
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
        <small>Friends use this to find you.</small>
      </label>
      <label>
        About you
        <textarea
          className="c-in"
          rows={2}
          value={bio}
          maxLength={160}
          placeholder="What do you edit?"
          onChange={e => setBio(e.target.value)}
        />
        <small>{160 - bio.length} left</small>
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
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}

/** Add a password to an account that came from Google or Discord, or change it. */
function Password({ p, done }: { p: Profile; done: () => void }) {
  const [next, setNext] = useState(''),
    [old, setOld] = useState(''),
    [see, setSee] = useState(false),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    [proved, setProved] = useState<boolean | null>(null)
  useEffect(() => {
    void justProved().then(setProved)
  }, [])
  const ask = p.password && proved === false
  const save = async () => {
    setBusy(true)
    setErr('')
    try {
      await setPassword(next, p.email!, ask ? old : undefined)
      await loadProfile()
      done()
      toast(p.password ? 'Your password is changed.' : `Done. You can now sign in with ${p.email} and your password too.`)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="ac-form"
      onSubmit={e => {
        e.preventDefault()
        void save()
      }}
    >
      <h4>{p.password ? 'Change your password' : 'Add a password'}</h4>
      <p>
        {p.password ? (
          'You can always sign in with Google or Discord too.'
        ) : (
          <>
            Then you can sign in with <b>{p.email}</b> and this password. Google or Discord keeps working too.
          </>
        )}
      </p>
      <input type="email" name="email" autoComplete="username" value={p.email ?? ''} readOnly hidden />
      {ask && (
        <label>
          Current password
          <input className="c-in" type="password" autoComplete="current-password" value={old} onChange={e => setOld(e.target.value)} />
          <small>Forgot it? Sign out, sign in with Google or Discord, and come back here.</small>
        </label>
      )}
      <label>
        New password
        <span className="ac-see">
          <input
            className="c-in"
            type={see ? 'text' : 'password'}
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            maxLength={72}
            value={next}
            onChange={e => setNext(e.target.value)}
          />
          <button type="button" className="x" aria-label={see ? 'Hide password' : 'Show password'} onClick={() => setSee(!see)}>
            {see ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
        <small>At least {MIN_PASSWORD} characters. Don’t reuse one from another site.</small>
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
        <button className="c-b pri" disabled={busy || proved === null || next.length < MIN_PASSWORD || (ask && !old)}>
          {busy ? 'Saving…' : 'Save password'}
        </button>
      </div>
    </form>
  )
}

/** Only there when Plus is for sale, free to try, or already yours. */
function Plus() {
  const { offer, plan, trial } = usePlus(),
    less = useLess(),
    [every, setEvery] = useState<Every>('month'),
    [busy, setBusy] = useState(false),
    [sure, setSure] = useState(false)
  const has = plan?.status === 'active' || plan?.status === 'late' || !!plan?.gift
  const ends = has ? 0 : trialEnds(plan),
    can = !has && !ends && !!trial?.can
  if (!offer || (!offer.sale && !has && !ends && !can)) return null
  const act =
    (f: () => Promise<unknown>, say = '') =>
    async () => {
      setBusy(true)
      try {
        await f()
        setSure(false)
        if (say) toast(say)
      } catch (e) {
        fail(e)
      } finally {
        setBusy(false)
      }
    }
  const day = plan?.until ? new Date(plan.until).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : ''
  return (
    <section className="ac-card ac-plus">
      <header>
        <Zap size={17} />
        <h4>EditApp Plus</h4>
        {(plan?.status === 'active' || plan?.gift) && <b>On</b>}
        {!!ends && <b>Free trial</b>}
      </header>
      {plan?.status === 'late' ? (
        <>
          <p>Your last payment didn’t go through, so Plus is paused. Add a card that works and it comes back on.</p>
          <div className="ac-btns">
            <button className="c-b" disabled={busy} onClick={() => setSure(true)}>
              Cancel Plus
            </button>
            <button className="c-b pri" disabled={busy} onClick={act(() => getPlus())}>
              Update card
            </button>
          </div>
        </>
      ) : plan?.status === 'active' ? (
        <>
          <p>
            {plan.ending
              ? `Cancelled. You keep the Plus effects and ${offer.credits} AI credits a day until ${day}.`
              : `All Plus effects and ${offer.credits} AI credits every day.${plan.every ? ` You pay every ${plan.every}.` : ''} Renews on ${day}.`}
          </p>
          <div className="ac-btns">
            {plan.ending ? (
              <button className="c-b pri" disabled={busy} onClick={act(() => stopPlus(false), 'Plus stays on.')}>
                Keep Plus
              </button>
            ) : (
              !sure && (
                <button className="c-b" disabled={busy} onClick={() => setSure(true)}>
                  Cancel Plus
                </button>
              )
            )}
          </div>
        </>
      ) : plan?.gift ? (
        <p>All Plus effects and {offer.credits} AI credits every day, for free. It doesn’t run out and there’s nothing to pay.</p>
      ) : ends && !offer.sale ? (
        <p>
          All Plus effects, free until{' '}
          {new Date(ends).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}. It ends by
          itself, so there’s nothing to cancel.
        </p>
      ) : can ? (
        <>
          <Gets trial />
          <div className="ac-btns">
            <small>No card needed. It ends by itself and never charges you.</small>
            <button className="c-b pri" disabled={busy} onClick={act(startTrial, 'Plus is on. Have fun.')}>
              {busy ? 'Starting…' : `Try it free for ${trial!.days} days`}
            </button>
          </div>
          {offer.sale && (
            <button className="c-link" onClick={() => askPlus({ what: 'look', name: '' })}>
              Or see the plans
            </button>
          )}
        </>
      ) : (
        <>
          {ends ? (
            <p>
              All Plus effects, free until{' '}
              {new Date(ends).toLocaleString(undefined, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}. It ends by
              itself. To keep them, pick a plan.
            </p>
          ) : (
            <Gets />
          )}
          <PlanPick v={every} on={setEvery} />
          {less > 0 && <p>Your supporter discount takes {less}% off, every time.</p>}
          <div className="ac-btns">
            <small>Renews by itself. Cancel any time.</small>
            <button className="c-b pri" disabled={busy} onClick={act(() => getPlus({ every }))}>
              {busy ? 'Opening…' : 'Get Plus'}
            </button>
          </div>
        </>
      )}
      {sure && has && (
        <div className="ac-sure">
          <p>
            {plan?.status === 'late'
              ? 'Cancel Plus? You won’t be charged again.'
              : `Cancel Plus? You won’t be charged again, and you keep it until ${day}.`}
          </p>
          <div className="ac-btns">
            <button className="c-b" onClick={() => setSure(false)}>
              Go back
            </button>
            <button className="c-b pri" disabled={busy} onClick={act(() => stopPlus(true), 'Plus is cancelled.')}>
              Cancel Plus
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function Me() {
  const who = useAcc(s => s.me),
    { p, admin } = useProfile(),
    credits = useCredits(s => s.c),
    ending = useSettings(s => s.ending),
    [edit, setEdit] = useState(false),
    [bye, setBye] = useState(false),
    [busy, setBusy] = useState(false),
    pw = useAccount(s => s.pw),
    setPw = (v: boolean) => useAccount.setState({ pw: v })
  useEffect(() => {
    if (who) {
      void loadProfile().catch(() => {})
      void loadMine().catch(() => {})
      void refreshCredits().catch(() => {})
      void loadPlus().catch(() => {})
      void loadSwitches().catch(() => {})
    }
  }, [who?.id])
  const shown = useMine(s => s.l?.find(x => x.on))
  const [todo, setTodo] = useState(0)
  useEffect(() => {
    if (admin)
      void inbox()
        .then(b => setTodo(b.creators.length + b.entries.length + b.reports.length + b.templates.length + (b.sounds?.length ?? 0)))
        .catch(() => {})
  }, [admin])
  if (!who)
    return (
      <div className="ac-out">
        <CircleUser size={40} />
        <h3>You're not signed in</h3>
        <p>
          Everything on this device works without an account. Sign in to edit with friends, call and text them, use templates and free AI
          credits, and open your projects anywhere.
        </p>
        <button className="c-b pri" onClick={openSignIn}>
          Sign in
        </button>
      </div>
    )
  const invite = p ? `${SITE}/hi/${p.invite}` : ''
  return (
    <>
      <section className="ac-who">
        <Face id={shown && !shown.first ? shown.id : who.id} name={p?.name ?? who.name} size={64} />
        <div>
          <h3>
            {p?.name ?? who.name}
            {p?.supporter && <Fan s={16} />}
          </h3>
          <span>{p ? '@' + p.username : ' '}</span>
          {p?.bio && <p>{p.bio}</p>}
        </div>
        {!edit && p && (
          <button className="c-b" onClick={() => setEdit(true)}>
            Edit
          </button>
        )}
      </section>
      {edit && p && <EditProfile key={shown?.id} p={p} done={() => setEdit(false)} />}
      <Profiles />
      <section className="ac-card">
        <header>
          <Sparkles size={17} />
          <h4>AI credits</h4>
          <b>{credits ? credits.daily + credits.earned : '–'}</b>
        </header>
        {credits && (
          <p>
            {credits.per_day
              ? `${credits.daily} of today's ${credits.per_day}, and ${credits.earned} earned.`
              : `${credits.daily ? `${credits.daily} left from today, and ` : ''}${credits.earned} earned. New ones every day come with Plus.`}{' '}
            Earned credits never run out.
          </p>
        )}
        <ul className="ac-ways">
          <li>
            <Users size={15} />
            <span>Invite a friend</span>
            <em>+20 each</em>
          </li>
          <li>
            <Trophy size={15} />
            <button
              className="c-link"
              onClick={() => {
                closeAccount()
                openChallenge()
              }}
            >
              Win the weekly challenge
            </button>
            <em>up to +50</em>
          </li>
          <li>
            <BadgeCheck size={15} />
            <button
              className="c-link"
              onClick={() => {
                closeAccount()
                openTemplates('creator')
              }}
            >
              Become a creator and make templates
            </button>
            <em>+2 per person</em>
          </li>
          <li>
            <Gift size={15} />
            <label>
              <input type="checkbox" checked={ending} onChange={e => change({ ending: e.target.checked })} />
              Add the “Made with EditApp” ending
            </label>
            <em>+3 a day</em>
          </li>
        </ul>
      </section>
      <Plus />
      <SupportCard />
      {p && (
        <section className="ac-card">
          <header>
            <Users size={17} />
            <h4>Invite friends</h4>
          </header>
          <p>
            You and a new friend both get 20 credits when they sign up with your link.
            {p.joined > 0 ? ` ${p.joined} ${p.joined === 1 ? 'person has' : 'people have'} joined with it.` : ''}
          </p>
          <div className="ac-link">
            <code>{invite.replace('https://', '')}</code>
            <CopyBtn text={invite} label="Copy" />
            <button className="c-b pri" onClick={() => void shareLink('Edit videos with me on EditApp', invite)}>
              Share
            </button>
          </div>
        </section>
      )}
      <Connected />
      {pw && p?.email && <Password p={p} done={() => setPw(false)} />}
      <section className="ac-list">
        {p?.email && !pw && (
          <button onClick={() => setPw(true)}>
            <KeyRound size={17} />
            {p.password ? 'Change your password' : 'Add a password'}
            <ChevronRight size={16} />
          </button>
        )}
        {admin && (
          <button
            onClick={() => {
              closeAccount()
              openInbox()
            }}
          >
            <Inbox size={17} />
            Things to review{todo > 0 && <em className="ac-n">{todo}</em>}
            <ChevronRight size={16} />
          </button>
        )}
        <button
          onClick={async () => {
            await leaveRoom(false)
            await signOut()
            closeAccount()
            toast('Signed out. Your projects are still on this device.')
          }}
        >
          <LogOut size={17} />
          Sign out
        </button>
        <button className="bad" onClick={() => setBye(!bye)}>
          <Trash2 size={17} />
          Delete my account
        </button>
      </section>
      {bye && (
        <section className="ac-card bad">
          <h4>Delete your account?</h4>
          <p>
            This removes your profile, friends, messages, lobbies you own, templates, challenge videos, credits and the projects kept in
            your account, for good. EditApp Plus is cancelled right away. Projects on this device stay.
          </p>
          <div className="ac-btns">
            <button className="c-b" onClick={() => setBye(false)}>
              Keep it
            </button>
            <button
              className="c-b pri bad"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await deleteAccount()
                  closeAccount()
                  toast('Your account is deleted.')
                } catch (e) {
                  fail(e)
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy ? 'Deleting…' : 'Delete everything'}
            </button>
          </div>
        </section>
      )}
    </>
  )
}

export function Account() {
  const { open, tab } = useAccount(),
    who = useAcc(s => s.me),
    news = usePals(unread),
    talking = usePals(s => s.open)
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeAccount()
      }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [open])
  if (!open) return null
  const TABS: [AccountTab, string, any][] = [
    ['me', 'You', CircleUser],
    ['friends', 'Friends', Users],
    ['settings', 'Settings', Gear],
  ]
  return (
    <div
      className="c-veil ac-veil"
      onPointerDown={e => {
        if (e.target === e.currentTarget) closeAccount()
      }}
    >
      <div
        className={cx('ac', tab === 'friends' && talking && 'chatting')}
        role="dialog"
        aria-modal="true"
        aria-label="Your account"
        onKeyDown={e => e.stopPropagation()}
      >
        <nav role="tablist" aria-label="Account">
          {TABS.map(([k, n, I]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => openAccount(k)}>
              <I size={18} />
              <span>{n}</span>
              {k === 'friends' && news > 0 && <em>{news}</em>}
            </button>
          ))}
        </nav>
        <header>
          <button className="x back" aria-label="Close" onClick={closeAccount}>
            <ArrowLeft size={20} />
          </button>
          <h2>{TABS.find(t => t[0] === tab)![1]}</h2>
          <button className="x" aria-label="Close" onClick={closeAccount}>
            <X size={18} />
          </button>
        </header>
        <div className={cx('ac-page', tab)}>
          {tab === 'me' ? <Me /> : tab === 'friends' ? who ? <Friends /> : <Me /> : <SettingsPage />}
        </div>
      </div>
    </div>
  )
}
