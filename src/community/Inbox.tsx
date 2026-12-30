import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { BadgeCheck, Check, EyeOff, Flag, LayoutTemplate, Music2, Trophy } from 'lucide-react'
import { Sheet } from '../cloud/Cloud'
import { fans, hideFan, money, shop, tipsSeen, type Fan, type Shop } from '../account/plus'
import { review } from '../templates/api'
import { wipe } from '../sounds/api'
import { cx } from '../ui/bits'
import { fail, toast } from '../ui/store'
import { inbox, reviewEntry, setTheme, settle, type Held, type InboxT } from './api'
import { doors } from '../cloud/links'
import './community.css'

/** Only the app owner sees this: templates that were flagged or reported, people asking to be creators, challenge videos to check, and reports. */
const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openInbox = () => ui.setState({ open: true })

/** Turning EditApp Plus and tips on. The secret key never comes near the app: it goes into Cloudflare. */
function Money() {
  const [s, setS] = useState<Shop | null>(null),
    [err, setErr] = useState(''),
    [pk, setPk] = useState(''),
    [price, setPrice] = useState('5.99'),
    [week, setWeek] = useState('2.99'),
    [year, setYear] = useState('49.99'),
    [credits, setCredits] = useState('100'),
    [busy, setBusy] = useState(false),
    [seen, setSeen] = useState<{ people: number; cents: number } | null>(null),
    [names, setNames] = useState<Fan[]>([])
  const show = (x: Shop) => {
    setS(x)
    if (x.pk) setPk(x.pk)
    if (x.cents) {
      setPrice((x.cents / 100).toFixed(2))
      setWeek(x.week ? (x.week / 100).toFixed(2) : '')
      setYear(x.year ? (x.year / 100).toFixed(2) : '')
    }
    if (x.credits > 30) setCredits(String(x.credits))
  }
  const look = () => {
    void tipsSeen().then(setSeen)
    void fans()
      .then(setNames)
      .catch(() => {})
  }
  useEffect(() => {
    shop().then(show, e => setErr((e as Error).message))
    look()
  }, [])
  const save = async (v: Parameters<typeof shop>[0], say: string) => {
    setBusy(true)
    setErr('')
    try {
      show(await shop(v))
      toast(say)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!s)
    return err ? (
      <p className="ac-err" role="alert">
        {err}
      </p>
    ) : (
      <div className="ai-prog">
        <div className="ai-spin" />
      </div>
    )
  const test = s.live ? '' : ' This is a test: no real money moves.'
  return (
    <div className="ch-enter ch-pay">
      {!s.key ? (
        <p className="c-note">
          Plus and tips are off, and nobody sees them. To start, make a secret key in Stripe with custom permissions: write for Checkout
          Sessions, Customers, Subscriptions, Invoices, Products, Prices, Coupons, SetupIntents and Webhook Endpoints, and read for Charges.
          Then put it into Cloudflare: open the <b>editapp-ai</b> worker, then Settings, then Variables and Secrets, and add a secret named{' '}
          <b>STRIPE_KEY</b>. Never paste that key here.
        </p>
      ) : (
        <>
          {s.ready === false && (
            <p className="ac-err">Stripe can’t take payments for you yet. Finish the steps in your Stripe dashboard first.</p>
          )}
          <label className="ch-f">
            Publishable key
            <input
              className="c-in"
              value={pk}
              placeholder="pk_live_…"
              spellCheck={false}
              autoComplete="off"
              onChange={e => setPk(e.target.value)}
            />
          </label>
          {err && (
            <p className="ac-err" role="alert">
              {err}
            </p>
          )}
          <section className="pay-plus">
            <h4>EditApp Plus</h4>
            <p className="c-note">
              {s.on
                ? `For sale: ${[s.week && `${money(s.week)} a week`, `${money(s.cents)} a month`, s.year && `${money(s.year)} a year`].filter(Boolean).join(', ')}.${test}`
                : 'Not for sale. Once you start selling, the AI comes with Plus and the 30 free credits a day stop. Leave a week or a year empty to not offer it.'}
            </p>
            <div className="ch-two">
              <label className="ch-f">
                Price a week, in dollars
                <input
                  className="c-in"
                  inputMode="decimal"
                  value={week}
                  placeholder="Not offered"
                  onChange={e => setWeek(e.target.value)}
                />
              </label>
              <label className="ch-f">
                Price a month
                <input className="c-in" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} />
              </label>
              <label className="ch-f">
                Price a year
                <input
                  className="c-in"
                  inputMode="decimal"
                  value={year}
                  placeholder="Not offered"
                  onChange={e => setYear(e.target.value)}
                />
              </label>
              <label className="ch-f">
                AI credits a day
                <input className="c-in" inputMode="numeric" value={credits} onChange={e => setCredits(e.target.value)} />
              </label>
            </div>
            <div className="ac-btns">
              {s.on && (
                <button
                  className="c-b"
                  disabled={busy}
                  onClick={() => void save({ on: false }, 'Plus isn’t for sale any more. People who have it keep it.')}
                >
                  Stop selling
                </button>
              )}
              <button
                className="c-b pri"
                disabled={busy || !pk.trim()}
                onClick={() =>
                  void save(
                    {
                      on: true,
                      pk: pk.trim(),
                      cents: Math.round(Number(price) * 100),
                      week: Math.round(Number(week) * 100),
                      year: Math.round(Number(year) * 100),
                      credits: Number(credits),
                    },
                    'Plus is for sale.',
                  )
                }
              >
                {busy ? 'Saving…' : s.on ? 'Save' : 'Start selling'}
              </button>
            </div>
          </section>
          <section className="pay-tips">
            <h4>Tips</h4>
            <p className="c-note">
              {s.tips ? `On.${test} ` : 'Off. Nobody sees them until you turn them on here. '}
              {seen && seen.people > 0 && `${seen.people} ${seen.people === 1 ? 'person has' : 'people have'} given ${money(seen.cents)}.`}
            </p>
            <div className="ac-btns">
              {s.tips ? (
                <button
                  className="c-b"
                  disabled={busy}
                  onClick={() => void save({ tips: false }, 'Tips are off. Supporters keep their thank-yous.')}
                >
                  Turn tips off
                </button>
              ) : (
                <button
                  className="c-b pri"
                  disabled={busy || !pk.trim()}
                  onClick={() => void save({ tips: true, pk: pk.trim() }, 'Tips are on.')}
                >
                  Turn tips on
                </button>
              )}
            </div>
            {names.length > 0 && (
              <ul className="pay-fans">
                {names.map(n => (
                  <li key={n.id}>
                    <span>{n.name}</span>
                    <button
                      className="c-link"
                      onClick={() =>
                        void hideFan(n.id)
                          .then(look)
                          .then(() => toast('That name is off the thank-you list.'))
                          .catch(fail)
                      }
                    >
                      Take off the list
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}

const held = (t: Held) =>
  t.flag === 'reported'
    ? `Reported${t.why ? `: ${t.why}` : ''}`
    : t.flag === 'words'
      ? `Held back because it says “${t.word ?? '…'}”`
      : t.flag === 'link'
        ? 'Held back because its name or description has a link'
        : t.flag === 'before'
          ? 'Held back because one of theirs was taken down before'
          : 'Hidden'

type Tab = 'templates' | 'sounds' | 'entries' | 'creators' | 'reports' | 'theme' | 'money'
function Page() {
  const [box, setBox] = useState<InboxT | null>(null),
    [at, setTab] = useState<Tab | null>(null),
    [title, setTitle] = useState(''),
    [about, setAbout] = useState('')
  const load = () =>
    inbox()
      .then(setBox)
      .catch(e => {
        fail(e)
        setBox({ creators: [], entries: [], reports: [], templates: [] })
      })
  useEffect(() => {
    void load()
  }, [])
  const act = (f: () => Promise<unknown>, say: string) => async () => {
    try {
      await f()
      toast(say)
      void load()
    } catch (e) {
      fail(e)
    }
  }
  const n = {
      templates: box?.templates?.length ?? 0,
      sounds: box?.sounds?.length ?? 0,
      entries: box?.entries.length ?? 0,
      creators: box?.creators.length ?? 0,
      reports: box?.reports.length ?? 0,
      theme: 0,
      money: 0,
    },
    tab: Tab = at ?? (['templates', 'sounds', 'entries', 'creators', 'reports'] as const).find(k => n[k] > 0) ?? 'templates'
  return (
    <Sheet title="Things to review" onClose={() => ui.setState({ open: false })} wide>
      <div className="tp-tabs" role="tablist">
        {(
          [
            ['templates', 'Templates'],
            ['sounds', 'Sounds'],
            ['entries', 'Challenge videos'],
            ['creators', 'Creators'],
            ['reports', 'Reports'],
            ['theme', 'Next theme'],
            ['money', 'Payments'],
          ] as const
        ).map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={cx(tab === k && 'on')} onClick={() => setTab(k)}>
            {t}
            {n[k] > 0 && ` (${n[k]})`}
          </button>
        ))}
      </div>
      {!box ? (
        <div className="ai-prog">
          <div className="ai-spin" />
        </div>
      ) : tab === 'templates' ? (
        n.templates ? (
          <ul className="ch-list">
            {box.templates.map(t => (
              <li key={t.id}>
                <div className="ch-clip" style={{ aspectRatio: `${t.w || 9} / ${t.h || 16}` }}>
                  {t.preview && <video src={t.preview} poster={t.thumb ?? undefined} controls playsInline preload="none" />}
                </div>
                <div>
                  <span>
                    <b>{t.name}</b>
                    <small>{t.by}</small>
                  </span>
                  <button
                    className="c-link"
                    onClick={() => {
                      ui.setState({ open: false })
                      doors.template?.(t.id)
                    }}
                  >
                    Open
                  </button>
                </div>
                <p className="ch-why">{held(t)}</p>
                {t.about && <p className="ch-why">{t.about}</p>}
                <div className="ac-btns">
                  <button className="c-b" onClick={act(() => settle({ kind: 'template', target: t.id }, true), 'It’s down.')}>
                    <EyeOff size={15} />
                    Take it down
                  </button>
                  <button className="c-b pri" onClick={act(() => settle({ kind: 'template', target: t.id }, false), 'It’s up.')}>
                    <Check size={15} />
                    {t.flag === 'reported' ? 'Keep it up' : 'Let it up'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ch-tip">
            <LayoutTemplate size={20} />
            Nothing to look at. Templates go up on their own. Only ones that get flagged or reported wait here, hidden from everyone.
          </p>
        )
      ) : tab === 'sounds' ? (
        n.sounds ? (
          <ul className="tp-apps">
            {box.sounds!.map(x => (
              <li key={x.id}>
                <b>{x.name}</b>
                <small>
                  {x.by} · {x.tags.join(', ')}
                </small>
                <audio src={x.file} controls preload="none" />
                <p>
                  {x.flag === 'reported'
                    ? `Reported${x.why ? `: ${x.why}` : ''}`
                    : x.flag === 'before'
                      ? 'Held back because one of theirs was taken down before'
                      : x.flag === 'link'
                        ? 'Held back because its name or tags have a link'
                        : 'Held back because of a word in its name or tags'}
                </p>
                <div>
                  <button
                    className="c-b"
                    onClick={act(async () => {
                      await settle({ kind: 'sound', target: x.id }, true)
                      await wipe(x)
                    }, 'It’s down.')}
                  >
                    <EyeOff size={15} />
                    Take it down
                  </button>
                  <button className="c-b pri" onClick={act(() => settle({ kind: 'sound', target: x.id }, false), 'It’s up.')}>
                    <Check size={15} />
                    {x.flag === 'reported' ? 'Keep it up' : 'Let it up'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ch-tip">
            <Music2 size={20} />
            Nothing to listen to. Sounds go up on their own. Only ones that get flagged or reported wait here, hidden from everyone.
          </p>
        )
      ) : tab === 'entries' ? (
        box.entries.length ? (
          <ul className="ch-list">
            {box.entries.map(e => (
              <li key={e.id}>
                <div className="ch-clip" style={{ aspectRatio: `${e.w || 9} / ${e.h || 16}` }}>
                  <video src={e.video} poster={e.thumb ?? undefined} controls playsInline preload="none" />
                </div>
                <div>
                  <span>
                    <b>{e.title || 'Untitled'}</b>
                    <small>{e.person_name}</small>
                  </span>
                </div>
                <div className="ac-btns">
                  <button className="c-b" onClick={act(() => reviewEntry(e.id, false), 'Kept out.')}>
                    <EyeOff size={15} />
                    No
                  </button>
                  <button className="c-b pri" onClick={act(() => reviewEntry(e.id, true), 'It’s in the challenge now.')}>
                    <Check size={15} />
                    Show it
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ch-tip">
            <Trophy size={20} />
            No videos waiting. Nobody can see a new entry until you say yes here.
          </p>
        )
      ) : tab === 'creators' ? (
        box.creators.length ? (
          <ul className="tp-apps">
            {box.creators.map(c => (
              <li key={c.person}>
                <b>{c.name}</b>
                <p>{c.about}</p>
                {c.links && <small>{c.links}</small>}
                <div>
                  <button className="c-b" onClick={act(() => review(c.person, false), 'Turned down.')}>
                    Turn down
                  </button>
                  <button className="c-b pri" onClick={act(() => review(c.person, true), 'Approved.')}>
                    <Check size={15} />
                    Approve
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ch-tip">
            <BadgeCheck size={20} />
            Nobody is waiting to become a creator.
          </p>
        )
      ) : tab === 'reports' ? (
        box.reports.length ? (
          <ul className="tp-apps">
            {box.reports.map(r => (
              <li key={r.kind + r.target}>
                <b>{r.name}</b>
                <p>
                  {r.kind === 'template'
                    ? 'Template'
                    : r.kind === 'entry'
                      ? 'Challenge video'
                      : r.kind === 'comment'
                        ? 'Comment'
                        : r.kind === 'battle'
                          ? 'Clip battle (you can watch it under Challenges, Battles)'
                          : 'Person'}
                  , reported by {r.n}
                  {r.why ? `: ${r.why}` : ''}
                </p>
                <div>
                  <button className="c-b" onClick={act(() => settle(r, false), 'Kept.')}>
                    {r.kind === 'person' ? 'Dismiss' : 'Keep it up'}
                  </button>
                  {r.kind !== 'person' && (
                    <button className="c-b pri" onClick={act(() => settle(r, true), 'Hidden.')}>
                      <EyeOff size={15} />
                      Hide it
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ch-tip">
            <Flag size={20} />
            No reports. Challenge videos and battles are hidden once three people report them. A reported comment is hidden right away and
            waits here. A reported template waits under Templates.
          </p>
        )
      ) : tab === 'money' ? (
        <Money />
      ) : (
        <div className="ch-enter">
          <p className="c-note">Themes change by themselves every Monday. To pick next week’s yourself, write it here.</p>
          <input
            className="c-in"
            value={title}
            maxLength={60}
            placeholder="Theme"
            aria-label="Theme"
            onChange={e => setTitle(e.target.value)}
          />
          <input
            className="c-in"
            value={about}
            maxLength={300}
            placeholder="One line about it"
            aria-label="About the theme"
            onChange={e => setAbout(e.target.value)}
          />
          <button
            className="c-b pri"
            disabled={!title.trim()}
            onClick={act(
              () =>
                setTheme(title, about, true).then(() => {
                  setTitle('')
                  setAbout('')
                }),
              'Next week’s theme is set.',
            )}
          >
            Use for next week
          </button>
        </div>
      )}
    </Sheet>
  )
}
export const Inbox = () => (ui(s => s.open) ? <Page /> : null)
