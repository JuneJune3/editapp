import { useEffect, useState } from 'react'
import {
  Calendar,
  ChevronDown,
  CircleUser,
  Ellipsis,
  FolderOpen,
  GraduationCap,
  LifeBuoy,
  AudioLines,
  SlidersHorizontal,
  Image as ImageIcon,
  LayoutTemplate,
  Plus,
  Scissors,
  Sparkles,
  Trophy,
  UserPlus,
  X,
} from 'lucide-react'
import { mkProject } from '../core/factory'
import { cx, popup } from '../ui/bits'
import { Mark } from '../ui/Dialogs'
import { openNew } from '../ui/library'
import { copyShown, openShown, removeShown, renameShown, styleFrom, Thumb, useProjects, Where } from '../ui/Projects'
import { openSample } from '../ui/example'
import { startPhoto } from '../photo/start'
import { usedFonts } from '../ui/persist'
import { getData, setData } from '../ui/platform'
import { set } from '../ui/store'
import { closeAccount, openAccount, useAccount } from '../account/Account'
import { startClipping } from '../ai/AI'
import { ClipsView, HomeTabs, openSchedule, useHomeTab } from '../ai/ClipsTab'
import { Face, NetBadge, openPanel, openSignIn, SharedHome } from '../cloud/Cloud'
import { unread, usePals } from '../cloud/friends'
import { useNet } from '../cloud/net'
import { useAcc } from '../cloud/supa'
import type { Shown } from '../cloud/sync'
import { openRecover } from '../ui/Recover'
import { startStudio } from '../studio/start'
import { arrange, useCustom } from '../account/custom'
import { BUTTONS } from '../account/buttons'
import { openCustomize } from '../account/Customize'
import { openBring } from '../bring/Import'
import { openChallenge } from '../community/Challenge'
import { openLook } from '../ideas/Look'
import { leave, ui as useTpl } from '../templates/shell'
import { makeTemplate, openTemplates, TemplateRow } from '../templates/Templates'
import { useAsk } from './ask'
import { setMode } from './Mobile'
import { FormatForm } from './Sheets'
import { UpdateCard } from './UpdateCard'

const length = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const example = () =>
  void openSample().then(() => {
    set({ pps: 60 })
    void usedFonts()
  })

/** The bar along the bottom of the home screen. */
function Nav() {
  const on = useNet(s => s.on),
    who = useAcc(s => s.me),
    ready = useAcc(s => s.ready),
    news = usePals(unread),
    tpl = useTpl(s => s.open && s.page),
    you = useAccount(s => s.open),
    at = tpl ? 'tpl' : you ? 'you' : 'edit'
  const tab = (
    k: string,
    name: string,
    icon: React.ReactNode,
    run: () => void,
    o: { off?: boolean; label?: string; cls?: string } = {},
  ) => (
    <button
      key={k}
      className={cx(at === k && 'on', o.cls)}
      aria-current={at === k ? 'page' : undefined}
      aria-label={o.label}
      disabled={o.off}
      onClick={run}
    >
      {icon}
      <span>{name}</span>
    </button>
  )
  return (
    <nav className="m-nav" aria-label="Home">
      {tab('edit', 'Edit', <Scissors size={22} />, () => {
        leave()
        closeAccount()
        document.querySelector('.m-home')?.scrollTo({ top: 0, behavior: 'smooth' })
      })}
      {tab('tpl', 'Templates', <LayoutTemplate size={22} />, () => openTemplates())}
      {tab('chal', 'Challenges', <Trophy size={22} />, openChallenge, { off: !on })}
      {ready &&
        tab(
          'you',
          who ? 'You' : 'Sign in',
          who ? (
            <span className="f">
              <Face id={who.id} name={who.name} size={24} />
              {news > 0 && <em>{news > 9 ? '9+' : news}</em>}
            </span>
          ) : (
            <CircleUser size={22} />
          ),
          () => (who ? openAccount() : openSignIn()),
          { cls: who ? 'c-acc' : 'c-you', label: who ? (news ? `Your account, ${news} new` : 'Your account') : undefined },
        )}
    </nav>
  )
}

const QUICKS = (on: boolean): [string, any, () => void, { off?: boolean; tag?: string }?][] => [
  ['Find clips', Scissors, startClipping, { tag: 'AI' }],
  ['Audio studio', AudioLines, startStudio],
  ['Edit a photo', ImageIcon, startPhoto],
  ['Learn an edit', GraduationCap, openLook],
  ['Schedule', Calendar, openSchedule],
  ['Join', UserPlus, () => openPanel('join'), { off: !on }],
  ['Import', FolderOpen, () => openBring()],
  ['Recover', LifeBuoy, openRecover],
  ['Templates', LayoutTemplate, () => openTemplates()],
  ['Customize', SlidersHorizontal, () => openCustomize()],
]
BUTTONS.quick = () => QUICKS(true).map(([id, icon]) => ({ id, icon }))
/** Things to start from, four at first. */
function Quick() {
  const on = useNet(s => s.on),
    [all, setAll] = useState(false)
  const cz = useCustom(),
    list = arrange('quick', QUICKS(on), x => x[0], cz)
  return (
    <>
      <div className="m-quickies">
        {(all ? list : list.slice(0, 4)).map(([n, I, f, o]) => (
          <button key={n} disabled={o?.off} onClick={f}>
            <i>
              <I size={22} />
              {o?.tag && <em>{o.tag}</em>}
            </i>
            <span>{n}</span>
          </button>
        ))}
      </div>
      <button
        className={cx('m-more', all && 'up')}
        aria-expanded={all}
        aria-label={all ? 'Show fewer' : 'Show more'}
        onClick={() => setAll(!all)}
      >
        <ChevronDown size={18} />
      </button>
    </>
  )
}

export function Home() {
  const items = useProjects(),
    tab = useHomeTab(),
    [fresh, setFresh] = useState(false),
    [v, setV] = useState<any>({ w: 1080, h: 1920, fps: 30, bg: [0, 0, 0] })
  useEffect(() => {
    void getData('mnew', v).then(setV)
  }, [])
  const create = () => {
    void setData('mnew', v)
    openNew(
      mkProject(new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' edit', {
        name: 'Main',
        ...v,
        dur: 0.5,
        work: [0, 0.5],
        auto: true,
      }),
    )
    set({ pps: 60 })
    setFresh(false)
  }
  const menu = (e: React.MouseEvent, i: Shown) => {
    e.stopPropagation()
    const b = e.currentTarget.getBoundingClientRect()
    popup(
      [
        {
          label: 'Rename',
          run: () => {
            useAsk.setState({ q: { title: 'Rename project', value: i.name, ok: 'Rename', run: n => void renameShown(i, n) } })
          },
        },
        i.where !== 'account' && { label: 'Duplicate', run: () => void copyShown(i) },
        !i.photo && !i.song && { label: 'Same style, new clips', run: () => void styleFrom(i) },
        !i.photo &&
          !i.song &&
          i.where !== 'account' && {
            label: 'Make a template',
            run: () =>
              void openShown(i).then(ok => {
                if (ok) makeTemplate()
              }),
          },
        '-',
        {
          label: 'Delete',
          run: () => {
            useAsk.setState({
              q: {
                title: `Delete “${i.name}”?`,
                text:
                  i.where === 'here'
                    ? 'You can bring it back for 30 days from Recover projects.'
                    : 'It goes from all your devices. You can bring it back for 30 days from Recover projects.',
                ok: 'Delete',
                run: () => void removeShown(i),
              },
            })
          },
        },
      ],
      Math.min(b.left, innerWidth - 220),
      b.bottom,
      200,
    )
  }
  const shape = (i: Shown) => (i.w && i.h ? (i.w === i.h ? 'Square' : i.w > i.h ? 'Wide' : 'Tall') : '')
  return (
    <>
      <main className="m-home">
        <header>
          <Mark s={28} />
          <h1>EditApp</h1>
          <NetBadge />
          <button
            aria-label="Menu"
            onClick={e => {
              const b = e.currentTarget.getBoundingClientRect()
              popup(
                [
                  { label: 'Import a project…', run: () => openBring() },
                  { label: 'Recover projects', run: openRecover },
                  { label: 'Explore the example', run: example },
                  { label: 'Make it yours', run: () => openCustomize() },
                  { label: 'Settings', run: () => openAccount('settings') },
                  '-',
                  { label: 'Switch to Pro style', run: () => setMode('pro') },
                ],
                b.right - 210,
                b.bottom,
                210,
              )
            }}
          >
            <Ellipsis size={20} />
          </button>
        </header>
        <button className="m-new" onClick={() => setFresh(true)}>
          <i>
            <Plus size={24} />
          </i>
          New project
        </button>
        <Quick />
        {items && items.length < 4 && <TemplateRow />}
        <SharedHome mobile />
        <UpdateCard />
        <HomeTabs projects={items?.length ?? 0} />
        {tab === 'clips' ? (
          <ClipsView onFind={startClipping} />
        ) : (
          items &&
          (items.length ? (
            <div className="m-projs">
              {items.map(i => (
                <div key={i.id} className="m-proj">
                  <button className="t" onClick={() => void openShown(i)} aria-label={`Open ${i.name}`}>
                    <Thumb i={i} />
                  </button>
                  <button className="n" onClick={() => void openShown(i)}>
                    <b>{i.name}</b>
                    <span>
                      {new Date(i.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      {!i.song && shape(i) && ` · ${shape(i)}`} <Where i={i} />
                    </span>
                    <span>{i.photo ? 'Photo' : i.song ? `Song, ${length(i.dur)}` : length(i.dur)}</span>
                  </button>
                  <button className="o" aria-label={`Options for ${i.name}`} onClick={e => menu(e, i)}>
                    <Ellipsis size={18} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="m-none">
              <p>Your projects show up here and save by themselves.</p>
              <button onClick={example}>
                <Sparkles size={16} />
                Explore the example
              </button>
            </div>
          ))
        )}
        {fresh && (
          <div
            className="m-veil"
            onClick={e => {
              if (e.target === e.currentTarget) setFresh(false)
            }}
          >
            <section className="m-sheet m-newp" role="dialog" aria-label="New project">
              <header>
                <button aria-label="Close" onClick={() => setFresh(false)}>
                  <X size={20} />
                </button>
                <h2>New project</h2>
                <span className="w" />
              </header>
              <div className="m-sb">
                <FormatForm v={v} on={o => setV({ ...v, ...o })} />
                <div className="m-btns lg">
                  <button className="pri" onClick={create}>
                    Create
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>
      <Nav />
    </>
  )
}
