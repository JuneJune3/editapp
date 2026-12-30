import { useEffect, useState } from 'react'
import { Cloud as CloudI, CloudCheck, Film, Image as ImageIcon, Music2, Users } from 'lucide-react'
import { useNet } from '../cloud/net'
import type { Project } from '../core/types'
import { dropFar, everything, farDoc, onProjects, openFar, syncing, type Shown } from '../cloud/sync'
import { useAcc } from '../cloud/supa'
import { duplicate, openLib, remove, rename } from './library'
import { usedFonts } from './persist'
import { getData } from './platform'
import { fail, set, toast } from './store'

/** Everything there is to open: on this device, or waiting in the account. Both home screens use it. */
export function useProjects(): Shown[] | null {
  const [items, setItems] = useState<Shown[] | null>(null)
  useEffect(() => {
    let live = true
    const f = () =>
      void everything().then(l => {
        if (live) setItems(l)
      })
    f()
    const off = onProjects(f)
    return () => {
      live = false
      off()
    }
  }, [])
  return items
}
export async function openShown(i: Shown) {
  try {
    if (i.where === 'account') {
      if (!useNet.getState().on)
        return toast('You’re offline. This project hasn’t been opened on this device yet, so it needs a connection the first time.')
      set({ busy: 'Opening' })
      await openFar(i.id)
      toast('Your edit is here. The clips are still on your other device: add them again to see them.')
    } else if (!(await openLib(i.id))) return
    set({ pps: 60 })
    void usedFonts()
    return true
  } catch (e) {
    fail(e)
  } finally {
    set({ busy: null })
  }
}
export const removeShown = (i: Shown) => (i.where === 'account' ? dropFar(i.id) : remove(i.id)).catch(fail)
export const renameShown = (i: Shown, n: string) =>
  (i.where === 'account'
    ? openFar(i.id)
        .then(() => set({ view: 'home' }))
        .then(() => rename(i.id, n))
    : rename(i.id, n)
  ).catch(fail)
/** Same edit, new clips. */
export async function styleFrom(i: Shown) {
  try {
    const p = i.where === 'account' ? await farDoc(i.id) : await getData<Project | null>('proj-' + i.id, null)
    if (!p?.comps) throw new Error('That project can’t be opened.')
    await (await import('../templates/api')).copyStyle(p)
  } catch (e) {
    fail(e)
  }
}
export const copyShown = (i: Shown) => duplicate(i.id).catch(fail)
/** A small sign for where a project lives. Nothing is shown for ones that are only here and aren't meant to sync. */
export function Where({ i }: { i: Shown }) {
  const who = useAcc(s => s.me)
  if (i.room)
    return (
      <span className="pj-w" title={`Shared lobby, code ${i.room.code}`}>
        <Users size={12} />
        Lobby
      </span>
    )
  if (!who || !syncing()) return null
  return i.where === 'account' ? (
    <span className="pj-w far" title="In your account. Opens here with one tap; add the clips again.">
      <CloudI size={13} />
      {i.device || 'Other device'}
    </span>
  ) : i.where === 'both' ? (
    <span className="pj-w" title="On this device and in your account">
      <CloudCheck size={13} />
    </span>
  ) : null
}
export const Thumb = ({ i, size = 26 }: { i: Shown; size?: number }) =>
  i.thumb ? (
    <img src={i.thumb} alt="" loading="lazy" />
  ) : i.photo ? (
    <ImageIcon size={size} />
  ) : i.song ? (
    <Music2 size={size} />
  ) : (
    <Film size={size} />
  )
