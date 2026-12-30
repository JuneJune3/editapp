import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { Heart, Palette, Percent, Sparkles } from 'lucide-react'
import { openSignIn, Sheet } from '../cloud/Cloud'
import { me } from '../cloud/supa'
import { cx, Fan as Badge } from '../ui/bits'
import { fail } from '../ui/store'
import { ACCENTS, accentHex } from './accent'
import { fans, getPlus, loadPlus, money, sayThanks, usePlus, type Fan } from './plus'
import { loadProfile, useProfile } from './profile'
import { change, useSettings } from './settings'
import './account.css'

/** A one-time tip, and the thank-yous that come with it. Nothing here shows until the owner turns tips on. */
const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openSupport = () => (me() ? ui.setState({ open: true }) : openSignIn())
const shut = () => ui.setState({ open: false })

export function Colors() {
  const now = useSettings(s => s.accent)
  return (
    <div className="su-dots" role="radiogroup" aria-label="App color">
      {ACCENTS.map(([k, n]) => (
        <button
          key={k}
          role="radio"
          aria-checked={now === k}
          aria-label={n}
          title={n}
          style={{ background: accentHex(k) }}
          onClick={() => change({ accent: k })}
        />
      ))}
    </div>
  )
}

function Page() {
  const tips = usePlus(s => s.tips),
    p = useProfile(s => s.p),
    [amount, setAmount] = useState(500),
    [own, setOwn] = useState(''),
    [other, setOther] = useState(false),
    [busy, setBusy] = useState(false),
    [names, setNames] = useState<Fan[]>([])
  const load = () =>
    void fans()
      .then(setNames)
      .catch(() => {})
  useEffect(() => {
    void loadPlus().catch(() => {})
    void loadProfile().catch(() => {})
    load()
  }, [])
  useEffect(load, [p?.tipped, p?.thanks])
  if (!tips || !p)
    return (
      <Sheet title="Support EditApp" onClose={shut}>
        <div className="ai-prog">
          <div className="ai-spin" />
        </div>
      </Sheet>
    )
  const cents = other ? Math.round(Number(own.replace(/[^\d.]/g, '')) * 100) : amount,
    fine = cents >= 200 && cents <= 50000,
    had = p.tipped,
    off = had + (fine ? cents : 0) >= tips.off_from
  const give = async () => {
    setBusy(true)
    try {
      await getPlus({
        tip: cents,
        done: async () => {
          await loadProfile()
          return (useProfile.getState().p?.tipped ?? 0) > had
        },
      })
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      title="Support EditApp"
      onClose={shut}
      foot={
        tips.open ? (
          <button className="c-b pri" disabled={!fine || busy} onClick={() => void give()}>
            <Heart size={15} />
            {busy ? 'Opening…' : fine ? `Give ${money(cents)}` : 'Give'}
          </button>
        ) : undefined
      }
    >
      {p.supporter ? (
        <div className="su-thanks">
          <Badge s={22} />
          <div>
            <b>Thank you, {p.name}</b>
            <span>You’ve given {money(had)}.</span>
          </div>
        </div>
      ) : (
        <p className="c-lead">EditApp is free and has no ads. A tip helps pay for the servers and the AI.</p>
      )}
      {p.supporter && (
        <>
          <div className="su-row">
            <b>App color</b>
            <Colors />
          </div>
          {p.thanks !== 'hidden' && (
            <label className="ai-mini su-say">
              <input
                type="checkbox"
                checked={p.thanks === 'yes'}
                onChange={e => void sayThanks(e.target.checked).then(loadProfile).catch(fail)}
              />
              Show my name on the thank-you list
            </label>
          )}
        </>
      )}
      {tips.open && (
        <>
          <div className="su-pick" role="group" aria-label="How much">
            {[300, 500, 1000, 2500].map(c => (
              <button
                key={c}
                aria-pressed={!other && amount === c}
                onClick={() => {
                  setAmount(c)
                  setOther(false)
                }}
              >
                ${c / 100}
              </button>
            ))}
            <button aria-pressed={other} onClick={() => setOther(true)}>
              Other
            </button>
          </div>
          {other && (
            <label className="ch-f">
              Amount in dollars
              <input className="c-in" inputMode="decimal" autoFocus value={own} placeholder="15" onChange={e => setOwn(e.target.value)} />
              {own && !fine && <small>Between $2 and $500.</small>}
            </label>
          )}
          <ul className="su-gets">
            <li>
              <Heart size={16} />A heart next to your name, for good
            </li>
            <li>
              <Palette size={16} />
              Pick the app’s color
            </li>
            <li>
              <Sparkles size={16} />
              {fine ? Math.floor((cents * tips.credits) / 100).toLocaleString() : tips.credits} AI credits{fine ? '' : ' for every dollar'},
              and they never run out
            </li>
            <li className={cx(!off && 'not')}>
              <Percent size={16} />
              {tips.off}% off EditApp Plus{off ? ', every time' : ` once you’ve given ${money(tips.off_from).replace('.00', '')} in total`}
            </li>
          </ul>
          <p className="c-note">
            One payment, not a subscription. It’s a tip, not a charity donation, so it can’t be taken off your taxes.
          </p>
        </>
      )}
      {names.length > 0 && (
        <div className="su-list">
          <h4>Thank you</h4>
          <p>
            {names.map(n => (
              <span key={n.id}>{n.name}</span>
            ))}
          </p>
        </div>
      )}
    </Sheet>
  )
}
export const Support = () => (ui(s => s.open) ? <Page /> : null)

/** On your account page. */
export function SupportCard() {
  const tips = usePlus(s => s.tips),
    p = useProfile(s => s.p)
  if (!p || (!tips?.open && !p.supporter)) return null
  return (
    <section className="ac-card su-card">
      <header>
        <Heart size={17} fill={p.supporter ? 'currentColor' : 'none'} />
        <h4>{p.supporter ? 'You support EditApp' : 'Support EditApp'}</h4>
      </header>
      <p>
        {p.supporter
          ? 'Thank you! Pick your app color, or put your name on the thank-you list.'
          : `Give a one-time tip and get a heart by your name, your own app color, AI credits${tips?.off ? `, and ${tips.off}% off Plus` : ''}.`}
      </p>
      <div className="ac-btns">
        <button className={cx('c-b', !p.supporter && 'pri')} onClick={openSupport}>
          {p.supporter ? 'Open' : 'Give a tip'}
        </button>
      </div>
    </section>
  )
}
/** In settings: supporters pick a color, everyone else hears how to get it. */
export function useCanColor() {
  const tips = usePlus(s => s.tips),
    p = useProfile(s => s.p)
  return p?.supporter ? 'yes' : p && tips?.open ? 'ask' : 'no'
}
