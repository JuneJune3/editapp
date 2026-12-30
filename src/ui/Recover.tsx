import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { ChevronDown, FileUp, Film, History, Image as ImageIcon, LifeBuoy, RotateCcw } from 'lucide-react'
import type { Project } from '../core/types'
import { uid } from '../core/anim'
import { Sheet } from '../cloud/Cloud'
import { dropFar, onProjects, openFar, syncing, useSync } from '../cloud/sync'
import { useNet } from '../cloud/net'
import { usedFonts, recover, recovery, check } from './persist'
import { bin, bringBack, erase, getMedia, KEEP_DAYS, list, openLib, openNew, putItem, type Gone, type Item } from './library'
import { readVersion, versions, type Version } from './history'
import { desktop, getData, idb, setData } from './platform'
import { fail, set, toast } from './store'
import { cx } from './bits'
import { openBring } from '../bring/Import'

/** One place for everything that can still be brought back. */
const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openRecover = () => ui.setState({ open: true })
const shut = () => ui.setState({ open: false })
const day = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
interface Lost {
  id: string
  p: Project
}
interface All {
  rec: Awaited<ReturnType<typeof recovery>>
  gone: Gone[]
  lost: Lost[]
  older: { it: Item; v: Version[] }[]
}

/** Projects still in storage that no list mentions, after a crash or a half-finished save. */
async function strays(known: Set<string>): Promise<Lost[]> {
  if (desktop) return []
  const out: Lost[] = []
  for (const k of await idb<IDBValidKey[]>('kv', 'readonly', s => s.getAllKeys())) {
    const id = String(k).match(/^proj-(.+)$/)?.[1]
    if (!id || known.has(id)) continue
    try {
      const p = check(await getData<Project | null>('proj-' + id, null))
      if (Object.values(p.comps).some(c => c.layers.length)) out.push({ id, p })
    } catch {
      /* nothing usable */
    }
  }
  return out
}
async function look(): Promise<All> {
  const [items, gone, rec] = [await list(), await bin(), await recovery()],
    older: All['older'] = []
  for (const it of items)
    if (!it.photo) {
      const v = await versions(it.id)
      if (v.length) older.push({ it, v })
    }
  return { rec, gone, lost: await strays(new Set([...items, ...gone].map(i => i.id))), older }
}
/** Open an earlier version as a project of its own, so the one there now isn't touched. */
async function copyOf(it: Item, v: Version) {
  const p = await readVersion(it.id, v.id)
  if (!p?.comps) throw new Error('That version can’t be opened.')
  const q: Project = { ...p, id: uid('p'), name: `${p.name} (${day(v.at)})` }
  await getMedia(q)
  openNew(q)
  void usedFonts()
}

function Row({
  pic,
  photo,
  name,
  note,
  act,
  on,
  more,
}: {
  pic?: string
  photo?: boolean
  name: string
  note: string
  act: string
  on(): void
  more?: { label: string; run(): void }
}) {
  return (
    <li>
      {pic ? <img src={pic} alt="" /> : <i>{photo ? <ImageIcon size={19} /> : <Film size={19} />}</i>}
      <div>
        <b>{name}</b>
        <span>{note}</span>
      </div>
      {more && (
        <button className="c-b rc-x" onClick={more.run}>
          {more.label}
        </button>
      )}
      <button className="c-b" onClick={on}>
        <RotateCcw size={14} />
        {act}
      </button>
    </li>
  )
}
function Page() {
  const [a, setA] = useState<All | null>(null),
    [open, setOpen] = useState(''),
    [sure, setSure] = useState(''),
    far = useSync(s => s.far),
    on = useNet(s => s.on)
  useEffect(() => {
    let live = true
    const f = () =>
      void look()
        .then(x => {
          if (live) setA(x)
        })
        .catch(fail)
    f()
    const off = onProjects(f)
    return () => {
      live = false
      off()
    }
  }, [])
  const run = (f: () => Promise<unknown>) => () => void f().catch(fail),
    left = (g: Gone) => Math.max(1, Math.ceil(KEEP_DAYS - (Date.now() - g.gone) / 864e5)),
    here = new Set([...(a?.gone ?? []).map(g => g.id), ...(a?.older ?? []).map(o => o.it.id)]),
    away = syncing() ? far.filter(f => f.gone_at && !here.has(f.id)) : []
  const none = a && !a.rec && !a.gone.length && !a.lost.length && !a.older.length && !away.length
  return (
    <Sheet
      title="Recover projects"
      onClose={shut}
      foot={
        <button
          className="c-b"
          onClick={() => {
            shut()
            openBring()
          }}
        >
          <FileUp size={15} />
          Open a project file
        </button>
      }
    >
      {!a ? (
        <p className="c-note">Looking…</p>
      ) : none ? (
        <div className="c-none">
          <LifeBuoy size={24} />
          <p>Nothing to recover. Deleted projects, unsaved work and earlier versions show up here.</p>
        </div>
      ) : (
        <div className="rc">
          {a.rec && (
            <section>
              <h3>Unsaved work</h3>
              <ul className="vs">
                <Row
                  name={a.rec.project.name}
                  note={`Wasn’t saved before the app closed, ${day(a.rec.at)}`}
                  act="Restore"
                  on={() => {
                    try {
                      recover(a.rec!)
                      shut()
                    } catch (e) {
                      fail(e)
                    }
                  }}
                  more={{
                    label: 'Discard',
                    run: run(async () => {
                      await setData('recovery', null)
                      setA(await look())
                    }),
                  }}
                />
              </ul>
            </section>
          )}
          {a.lost.length > 0 && (
            <section>
              <h3>Found on this device</h3>
              <p className="c-note">These weren’t in your list any more, but the edit is still here.</p>
              <ul className="vs">
                {a.lost.map(l => (
                  <Row
                    key={l.id}
                    name={l.p.name}
                    note={`${Object.values(l.p.comps).reduce((n, c) => n + c.layers.length, 0)} layers`}
                    act="Restore"
                    on={run(async () => {
                      await putItem(l.p, { id: l.id })
                      toast(`“${l.p.name}” is back in your projects.`)
                    })}
                  />
                ))}
              </ul>
            </section>
          )}
          {a.gone.length > 0 && (
            <section>
              <h3>Deleted</h3>
              <ul className="vs">
                {a.gone.map(g => (
                  <Row
                    key={g.id}
                    pic={g.thumb}
                    photo={g.photo}
                    name={g.name}
                    note={`Deleted ${day(g.gone)}. ${left(g)} ${left(g) === 1 ? 'day' : 'days'} left`}
                    act="Restore"
                    on={run(async () => {
                      await bringBack(g.id)
                      toast(`“${g.name}” is back in your projects.`, false, {
                        label: 'Open',
                        run: () => {
                          shut()
                          void openLib(g.id).then(() => {
                            set({ pps: 60 })
                            void usedFonts()
                          })
                        },
                      })
                    })}
                    more={{
                      label: sure === g.id ? 'Erase now?' : 'Erase',
                      run: () => (sure === g.id ? run(() => erase([g.id]))() : setSure(g.id)),
                    }}
                  />
                ))}
              </ul>
              <p className="c-note">
                They take up space until they’re erased.{' '}
                {a.gone.length > 1 && (
                  <button className="c-link" onClick={() => (sure === 'all' ? run(() => erase(a.gone.map(g => g.id)))() : setSure('all'))}>
                    {sure === 'all' ? 'Erase all of them for good?' : 'Erase all'}
                  </button>
                )}
              </p>
            </section>
          )}
          {away.length > 0 && (
            <section>
              <h3>Deleted from your account</h3>
              <ul className="vs">
                {away.map(f => (
                  <Row
                    key={f.id}
                    pic={f.thumb ?? undefined}
                    name={f.name}
                    note={`Last saved ${day(+new Date(f.saved_at))}${f.device ? ` on ${f.device}` : ''}`}
                    act={on ? 'Restore' : 'Offline'}
                    on={run(async () => {
                      if (!on) throw new Error('You’re offline. This one is in your account, so it needs a connection.')
                      await dropFar(f.id, true)
                      await openFar(f.id)
                      shut()
                      void usedFonts()
                    })}
                  />
                ))}
              </ul>
            </section>
          )}
          {a.older.length > 0 && (
            <section>
              <h3>Earlier versions</h3>
              <p className="c-note">An earlier version opens as a copy. The project itself stays as it is.</p>
              {a.older.map(({ it, v }) => (
                <div key={it.id} className="rc-p">
                  <button aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? '' : it.id)}>
                    <Film size={16} />
                    <b>{it.name}</b>
                    <span>
                      {v.length} {v.length === 1 ? 'version' : 'versions'}
                    </span>
                    <ChevronDown size={16} className={cx(open === it.id && 'up')} />
                  </button>
                  {open === it.id && (
                    <ul className="vs">
                      {v.map(x => (
                        <li key={x.id}>
                          {x.thumb ? (
                            <img src={x.thumb} alt="" />
                          ) : (
                            <i>
                              <History size={18} />
                            </i>
                          )}
                          <div>
                            <b>{day(x.at)}</b>
                            <span>
                              {x.why} · {x.layers} {x.layers === 1 ? 'layer' : 'layers'}
                            </span>
                          </div>
                          <button
                            className="c-b"
                            onClick={run(async () => {
                              await copyOf(it, x)
                              shut()
                            })}
                          >
                            Open copy
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </Sheet>
  )
}
export const Recover = () => (ui(s => s.open) ? <Page /> : null)
