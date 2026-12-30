import { create } from 'zustand'
import { AI_URL } from '../ai/builtin'
import { setting } from '../account/settings'
import { uid } from '../core/anim'
import { hangUp, leaving, me, supa } from './supa'

/**
 * Voice between up to 5 people. The sound goes straight from device to device (WebRTC) and is
 * encrypted; the backend only helps the devices find each other. Everyone connects to everyone.
 */
export interface Peer {
  id: string
  person: string
  name: string
  muted: boolean
  talking: boolean
  state: 'connecting' | 'on' | 'lost'
}
interface V {
  state: 'off' | 'starting' | 'on'
  topic: string
  peers: Peer[]
  muted: boolean
  talking: boolean
  since: number
}
const OFF: V = { state: 'off', topic: '', peers: [], muted: false, talking: false, since: 0 }
export const useVoice = create<V>(() => ({ ...OFF }))

interface Wire {
  pc: RTCPeerConnection
  el: HTMLAudioElement
  first: boolean
  queue: RTCIceCandidateInit[]
  meter?: () => number
  send: RTCIceCandidateInit[]
  timer?: ReturnType<typeof setTimeout>
  made: number
}
type Chan = ReturnType<ReturnType<typeof supa>['channel']>
let chan: Chan | null = null,
  mic: MediaStream | null = null,
  ctx: AudioContext | null = null,
  meters: ReturnType<typeof setInterval> | undefined,
  myMeter: (() => number) | undefined,
  my = '',
  servers: RTCIceServer[] = []
const wires = new Map<string, Wire>()
const STUN: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]

/** Helpers for devices that can't reach each other directly. Falls back to the plain ones. */
async function iceServers(): Promise<RTCIceServer[]> {
  try {
    const { data } = await supa().auth.getSession(),
      t = data.session?.access_token
    if (!t) return STUN
    const r = await fetch(AI_URL + '/ice', { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(4000) })
    const j = r.ok ? await r.json() : null
    return Array.isArray(j?.iceServers) && j.iceServers.length ? j.iceServers : STUN
  } catch {
    return STUN
  }
}
const put = (id: string, p: Partial<Peer>) => useVoice.setState(s => ({ peers: s.peers.map(x => (x.id === id ? { ...x, ...p } : x)) }))
const cast = (event: string, to: string, p: object) => {
  if (chan) void chan.send({ type: 'broadcast', event, payload: { from: my, to, ...p } })
}
const card = () => ({ person: me()?.id, name: me()?.name ?? 'Editor', muted: useVoice.getState().muted })

function meterOf(stream: MediaStream): (() => number) | undefined {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const a = ctx.createAnalyser()
    a.fftSize = 512
    ctx.createMediaStreamSource(stream).connect(a)
    const b = new Float32Array(512)
    return () => {
      a.getFloatTimeDomainData(b)
      let s = 0
      for (const x of b) s += x * x
      return Math.sqrt(s / b.length)
    }
  } catch {
    return undefined
  }
}
function micError(e: unknown): Error {
  const n = (e as { name?: string })?.name
  return new Error(
    n === 'NotAllowedError'
      ? 'EditApp isn’t allowed to use the microphone. Allow it in your browser or phone settings, then try again.'
      : n === 'NotFoundError'
        ? 'No microphone was found.'
        : n === 'NotReadableError'
          ? 'Another app is using the microphone.'
          : 'The microphone couldn’t be started.',
  )
}

/** Join a voice call. `topic` is only known to the people allowed in it. */
export async function joinVoice(topic: string) {
  if (useVoice.getState().topic === topic) return
  leaveVoice()
  my = uid('v')
  useVoice.setState({ ...OFF, state: 'starting', topic })
  const id = my
  try {
    const want: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(setting('mic') ? { deviceId: { ideal: setting('mic') } } : {}),
    }
    let got: MediaStream
    try {
      got = await navigator.mediaDevices.getUserMedia({ audio: want })
    } catch (e) {
      throw micError(e)
    }
    if (my !== id || useVoice.getState().topic !== topic) {
      got.getTracks().forEach(t => t.stop())
      return
    }
    mic = got
    myMeter = meterOf(mic)
    servers = await iceServers()
    if (my !== id) return
    for (let i = 0; leaving(topic) && i < 15; i++) await new Promise(r => setTimeout(r, 100))
    if (my !== id) return
    const c = supa().channel(topic, { config: { presence: { key: my }, broadcast: { self: false } } })
    chan = c
    const mine =
      (f: (p: any) => void) =>
      ({ payload }: any) => {
        if (chan === c && payload?.to === my) f(payload)
      }
    c.on(
      'broadcast',
      { event: 'sdp' },
      mine(p => void heard(p.from, p.d)),
    )
    c.on(
      'broadcast',
      { event: 'ice' },
      mine(p => {
        const w = wires.get(p.from)
        for (const x of p.c as RTCIceCandidateInit[])
          if (w?.pc.remoteDescription) void w.pc.addIceCandidate(x).catch(() => {})
          else if (w) w.queue.push(x)
      }),
    )
    c.on(
      'broadcast',
      { event: 'again' },
      mine(p => {
        const w = wires.get(p.from)
        if (w?.first) void offer(p.from, true)
      }),
    )
    c.on('presence', { event: 'sync' }, () => {
      if (chan === c) people(c.presenceState() as Record<string, any[]>)
    })
    await new Promise<void>((ok, no) => {
      const h = setTimeout(() => no(new Error('The call couldn’t be reached. Check your connection.')), 12_000)
      c.subscribe(s => {
        if (s === 'SUBSCRIBED') {
          clearTimeout(h)
          void c.track(card())
          ok()
        } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') {
          clearTimeout(h)
          no(new Error('The call couldn’t be reached. Check your connection.'))
        }
      })
    })
    if (chan !== c) return
    useVoice.setState({ state: 'on', since: Date.now() })
    clearInterval(meters)
    meters = setInterval(() => {
      const s = useVoice.getState(),
        t = !s.muted && (myMeter?.() ?? 0) > 0.018
      if (t !== s.talking) useVoice.setState({ talking: t })
      for (const p of s.peers) {
        const on = !p.muted && (wires.get(p.id)?.meter?.() ?? 0) > 0.018
        if (on !== p.talking) put(p.id, { talking: on })
      }
    }, 160)
  } catch (e) {
    if (useVoice.getState().topic === topic) leaveVoice()
    throw e
  }
}

/** Presence tells us who is here; connect to newcomers and tidy up after leavers. */
function people(st: Record<string, any[]>) {
  const now = new Map(
    Object.entries(st)
      .filter(([k]) => k !== my)
      .map(([k, v]) => [k, v[v.length - 1]]),
  )
  const old = useVoice.getState().peers
  useVoice.setState({
    peers: [...now].slice(0, 5).map(([id, v]) => {
      const o = old.find(p => p.id === id)
      return {
        id,
        person: v.person ?? id,
        name: v.name ?? 'Editor',
        muted: !!v.muted,
        talking: o?.talking ?? false,
        state: o?.state ?? 'connecting',
      }
    }),
  })
  for (const id of now.keys())
    if (!wires.has(id)) {
      const first = my < id
      wire(id, first)
      if (first) void offer(id)
    }
  for (const id of [...wires.keys()])
    if (!now.has(id)) {
      const w = wires.get(id)!
      clearTimeout(w.timer)
      w.timer = setTimeout(() => {
        if (!useVoice.getState().peers.some(p => p.id === id)) cut(id)
      }, 4000)
    }
}
function wire(id: string, first: boolean): Wire {
  const pc = new RTCPeerConnection({ iceServers: servers }),
    el = new Audio()
  el.autoplay = true
  const w: Wire = { pc, el, first, queue: [], send: [], made: Date.now() }
  wires.set(id, w)
  mic?.getTracks().forEach(t => pc.addTrack(t, mic!))
  pc.ontrack = e => {
    const s = e.streams[0] ?? new MediaStream([e.track])
    el.srcObject = s
    void el.play().catch(() => {})
    w.meter = meterOf(s)
  }
  pc.onicecandidate = e => {
    if (!e.candidate) return
    w.send.push(e.candidate.toJSON())
    if (w.send.length === 1)
      setTimeout(() => {
        cast('ice', id, { c: w.send })
        w.send = []
      }, 60)
  }
  pc.onconnectionstatechange = () => {
    if (wires.get(id) !== w) return
    if (pc.connectionState === 'connected') put(id, { state: 'on' })
    else if (pc.connectionState === 'failed') {
      put(id, { state: 'lost' })
      if (first) void offer(id, true)
      else cast('again', id, {})
    } else if (pc.connectionState === 'disconnected') put(id, { state: 'connecting' })
  }
  return w
}
async function offer(id: string, fresh = false) {
  const w = wires.get(id)
  if (!w) return
  try {
    await w.pc.setLocalDescription(await w.pc.createOffer({ iceRestart: fresh }))
    cast('sdp', id, { d: w.pc.localDescription })
  } catch (e) {
    console.warn(e)
  }
}
async function heard(from: string, d: RTCSessionDescriptionInit) {
  const w = wires.get(from) ?? wire(from, false)
  try {
    await w.pc.setRemoteDescription(d)
    for (const c of w.queue.splice(0)) await w.pc.addIceCandidate(c).catch(() => {})
    if (d.type === 'offer') {
      await w.pc.setLocalDescription(await w.pc.createAnswer())
      cast('sdp', from, { d: w.pc.localDescription })
    }
  } catch (e) {
    console.warn(e)
  }
}
function cut(id: string) {
  const w = wires.get(id)
  if (!w) return
  wires.delete(id)
  clearTimeout(w.timer)
  w.pc.onconnectionstatechange = null
  w.pc.close()
  w.el.srcObject = null
}

export function mute(on = !useVoice.getState().muted) {
  mic?.getAudioTracks().forEach(t => {
    t.enabled = !on
  })
  useVoice.setState({ muted: on, talking: false })
  if (chan) void chan.track(card())
}
export function leaveVoice() {
  const c = chan
  chan = null
  my = ''
  for (const id of [...wires.keys()]) cut(id)
  mic?.getTracks().forEach(t => t.stop())
  mic = null
  myMeter = undefined
  clearInterval(meters)
  void ctx?.close().catch(() => {})
  ctx = null
  if (c) {
    void c.untrack().catch(() => {})
    void hangUp(c)
  }
  useVoice.setState({ ...OFF })
}
/** Swap to another microphone in the middle of a call. */
export async function useMic(deviceId: string) {
  if (!mic) return
  const s = await navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
      })
      .catch(e => {
        throw micError(e)
      }),
    t = s.getAudioTracks()[0]
  t.enabled = !useVoice.getState().muted
  for (const w of wires.values()) for (const r of w.pc.getSenders()) if (r.track?.kind === 'audio') await r.replaceTrack(t)
  mic.getTracks().forEach(x => x.stop())
  mic = s
  myMeter = meterOf(s)
}
/** For the tests: the live connections, to see that sound really flows. */
export const wiresForTest = () => [...wires.values()].map(w => w.pc)
