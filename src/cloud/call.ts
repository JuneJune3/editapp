import { create } from 'zustand'
import { blip, hush, ring } from '../account/sounds'
import { fail, toast } from '../ui/store'
import { notify, pal, whenCalled, type CallRow } from './friends'
import { plain } from './net'
import { showVoice, useRoom } from './room'
import { me, supa } from './supa'
import { joinVoice, leaveVoice, useVoice } from './voice'

/** Calling a friend: ring, answer, talk, hang up. Lobby calls have no ringing; you just join. */
interface C {
  id: string | null
  who: { id: string; name: string } | null
  state: 'idle' | 'calling' | 'ringing' | 'on'
}
const IDLE: C = { id: null, who: null, state: 'idle' }
export const useCall = create<C>(() => ({ ...IDLE }))
let giveUp: ReturnType<typeof setTimeout> | undefined
const tell = (id: string, s: string) =>
  supa()
    .rpc('set_call', { c: id, s })
    .then(({ error }) => {
      if (error) console.warn(error.message)
    })
const over = (say?: string) => {
  hush()
  clearTimeout(giveUp)
  useCall.setState({ ...IDLE })
  if (useVoice.getState().topic.startsWith('call:')) {
    leaveVoice()
    blip(false)
  }
  if (say) toast(say)
}
const talk = async (id: string) => {
  hush()
  clearTimeout(giveUp)
  useCall.setState({ state: 'on' })
  try {
    await joinVoice('call:' + id)
    blip(true)
  } catch (e) {
    void tell(id, 'ended')
    over()
    fail(e)
  }
}

export async function callFriend(who: { id: string; name: string }) {
  if (useCall.getState().state !== 'idle') return toast('You’re already in a call.')
  if (useVoice.getState().state !== 'off') leaveLobbyVoice()
  useCall.setState({ id: null, who, state: 'calling' })
  ring('out')
  try {
    const { data, error } = await supa().from('calls').insert({ callee: who.id }).select('*').single()
    if (error) throw plain(/row-level/i.test(error.message) ? new Error('You can only call friends.') : error)
    if (useCall.getState().who?.id !== who.id) {
      void tell(data.id, 'missed')
      return
    }
    useCall.setState({ id: data.id })
    giveUp = setTimeout(() => {
      if (useCall.getState().state === 'calling') {
        void tell(data.id, 'missed')
        over(`${who.name} didn’t answer. Messages and calls only come through while they have EditApp open.`)
      }
    }, 35_000)
  } catch (e) {
    over()
    fail(e)
  }
}
export async function answerCall(yes: boolean) {
  const c = useCall.getState()
  if (c.state !== 'ringing' || !c.id) return
  if (!yes) {
    void tell(c.id, 'declined')
    return over()
  }
  if (useVoice.getState().state !== 'off') leaveLobbyVoice()
  await tell(c.id, 'on')
  await talk(c.id)
}
export function hangUp() {
  const c = useCall.getState()
  if (c.id) void tell(c.id, c.state === 'on' ? 'ended' : 'missed')
  over()
}

function changed(r: CallRow, fresh: boolean) {
  const c = useCall.getState(),
    mine = r.caller === me()?.id
  if (fresh && r.state === 'ringing' && !mine) {
    if (c.id === r.id) return
    const p = pal(r.caller)
    if (c.state !== 'idle') return void tell(r.id, 'declined') // busy
    useCall.setState({ id: r.id, who: { id: r.caller, name: p?.name ?? 'A friend' }, state: 'ringing' })
    ring('in')
    notify(`${p?.name ?? 'A friend'} is calling`, 'Open EditApp to answer.')
    clearTimeout(giveUp)
    giveUp = setTimeout(() => {
      if (useCall.getState().state === 'ringing') over()
    }, 40_000)
    return
  }
  if (c.id !== r.id) return
  if (r.state === 'on') {
    if (mine && c.state === 'calling') void talk(r.id)
    else if (!mine && c.state === 'ringing') over()
  } // answered on another device
  else if (r.state === 'declined') over(mine ? `${c.who?.name} can’t talk right now.` : undefined)
  else if (r.state === 'missed') over(!mine && c.state === 'ringing' ? `You missed a call from ${c.who?.name}.` : undefined)
  else if (r.state === 'ended') over(c.state === 'on' ? 'Call ended.' : undefined)
}

// ---- the lobby's voice call -----------------------------------------------------------------------
export async function joinLobbyVoice() {
  const r = useRoom.getState()
  if (!r.id) return
  if (useCall.getState().state !== 'idle') hangUp()
  try {
    await joinVoice('voice:' + r.id)
    showVoice(true)
    blip(true)
  } catch (e) {
    fail(e)
  }
}
export function leaveLobbyVoice() {
  if (useVoice.getState().topic.startsWith('voice:')) {
    leaveVoice()
    showVoice(false)
    blip(false)
  }
}
export function startCalls() {
  whenCalled(changed)
  // leaving the lobby leaves its call; and when the other side vanishes from a friend call, it's over
  useRoom.subscribe((a, b) => {
    if (b.id && a.id !== b.id) leaveLobbyVoice()
  })
  let alone: ReturnType<typeof setTimeout> | undefined
  useVoice.subscribe((a, b) => {
    if (!a.topic.startsWith('call:')) return
    clearTimeout(alone)
    if (!a.peers.length && b.peers.length)
      alone = setTimeout(() => {
        if (!useVoice.getState().peers.length) hangUp()
      }, 6000)
  })
  addEventListener('pagehide', () => {
    const c = useCall.getState()
    if (c.id) hangUp()
    leaveLobbyVoice()
  })
}
