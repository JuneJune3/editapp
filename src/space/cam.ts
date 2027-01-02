import { create } from 'zustand'
import { LINEAR, mkKey, setKey } from '../core/anim'
import { mkLayer } from '../core/factory'
import type { Comp, Ease, Key, Layer } from '../core/types'
import { camOf, round } from './move'
import { aim, len, thin, turn, type Hand, type Pose, type Shot } from './pose'
import { camPose, live } from '../engine/renderer'
import { preview } from '../ui/playback'
import { comp, editComp, editLayers, endMerge, fail, get, set, toast } from '../ui/store'

export const GLIDES: { id: string; name: string; e: Ease | 'hold' }[] = [
  { id: 'smooth', name: 'Smooth', e: [0.45, 0, 0.55, 1] },
  { id: 'steady', name: 'Steady', e: LINEAR },
  { id: 'snappy', name: 'Snappy', e: [0.8, 0, 0.1, 1] },
  { id: 'cut', name: 'Jump', e: 'hold' },
]
export const useCam = create<{ hand: Hand; glide: string; rec: false | 'wait' | 'on'; left: number; tilt: boolean }>(() => ({
  hand: 'around',
  glide: 'smooth',
  rec: false,
  left: 0,
  tilt: false,
}))

const MARK = 0.5
/** Whether there's anything for a camera to move. */
export const anyThree = (c: Comp) => c.layers.some(l => l.threeD && l.type !== 'null')
/** The comp's camera. Makes one that covers the whole edit when there isn't one yet. */
export function theCam(): Layer {
  const c = comp(),
    had = camOf(c)
  if (had) {
    if (had.in <= 1e-3 && had.out >= c.dur - 1e-3 && had.visible) return had
    if (!had.p.pos.k?.length || !had.visible) {
      editLayers('Camera', [had.id], l => {
        l.visible = true
        if (!had.p.pos.k?.length) {
          l.in = l.start = 0
          l.out = c.dur
        }
      })
    }
    return camOf(comp())!
  }
  const l = mkLayer('camera', c, { name: 'Camera', in: 0, start: 0, out: c.dur, arc: true })
  editComp('Add camera', k => {
    k.layers.unshift(l)
  })
  return camOf(comp())!
}
export const poseNow = (): Pose => {
  const l = theCam()
  return structuredClone(camPose(l, get().time - l.start, comp().w))
}
const ease = (): Pick<Key, 'e' | 'hold'> => {
  const g = GLIDES.find(x => x.id === useCam.getState().glide)!
  return g.e === 'hold' ? { e: [...LINEAR], hold: true } : { e: [...g.e] as Ease }
}
/** Writes a pose down. With `key`, or once the camera has keyframes, it's kept at the playhead. */
function keep(p: Pose, key = false, merge = '') {
  const l = theCam(),
    t = Math.round((get().time - l.start) * 1e4) / 1e4
  editLayers(
    key ? 'Save view' : 'Move camera',
    [l.id],
    x => {
      const moving = !!x.p.pos.k?.length || !!x.p.poi.k?.length
      for (const [n, v] of [
        ['pos', round(p.pos)],
        ['poi', round(p.poi)],
        ['zoom', Math.round(p.zoom)],
        ['roll', Math.round(p.roll * 10) / 10],
      ] as const) {
        const q = x.p[n]
        if (n === 'pos' || n === 'poi' ? !(key || moving) : !q.k?.length) {
          q.v = v as never
          continue
        }
        const had = q.k?.some(k => Math.abs(k.t - t) < 1e-3)
        x.p[n] = setKey(q as never, t, v as never)
        if (!had)
          Object.assign(
            x.p[n].k!.find(k => Math.abs(k.t - t) < 1e-3)!,
            ease(),
          )
      }
    },
    merge,
  )
}
/** Shows a pose without writing anything, which is light enough to follow a finger. */
function show(p: Pose) {
  live.cam = { id: theCam().id, ...p }
  preview.invalidate()
}
const settle = () => {
  live.cam = null
  preview.invalidate()
}

// ---- moving it ------------------------------------------------------------
/** What's moving the camera right now: a finger, the phone itself, or both. */
let base: Pose | null = null,
  want: Pose | null = null
const recording = () => useCam.getState().rec === 'on'
/** Takes hold of the camera. Everything until `drop` is one step to undo. */
export const grab = () => {
  if (get().playing && !recording()) preview.pause()
  base = recording() && want ? want : live.cam ? { ...live.cam } : poseNow()
  return base
}
export const moveTo = (p: Pose) => {
  want = p
  if (!recording()) show(p)
}
export const drop = (merge = '') => {
  if (!base || recording()) return
  base = null
  if (want && !useCam.getState().tilt) {
    keep(want, false, merge)
    want = null
    settle()
    if (!merge) endMerge()
  }
}
/** Lets go without keeping where it got to. */
export function letGo() {
  stopTilt()
  base = want = null
  if (live.cam) settle()
}

// ---- views ----------------------------------------------------------------
/** The moments with a saved view, in comp time. */
export const viewsOf = (c: Comp) => {
  const l = camOf(c)
  return l?.p.pos.k?.map(k => k.t + l.start) ?? []
}
export function saveView() {
  const p = live.cam && want ? want : poseNow(),
    t = get().time
  preview.pause()
  keep(p, true)
  endMerge()
  const n = viewsOf(comp()).length
  if (!useCam.getState().tilt) {
    want = null
    if (live.cam) settle()
  }
  toast(
    n < 2 ? 'View saved. Move the playhead, move the camera, and it glides there.' : `View saved at ${t.toFixed(1)} s.`,
    false,
    undefined,
    'view',
  )
}
export function dropView(t: number) {
  editLayers('Remove view', [theCam().id], l => {
    for (const n of ['pos', 'poi', 'zoom', 'roll']) {
      const q = l.p[n],
        k = q.k?.filter(x => Math.abs(x.t + l.start - t) > MARK / comp().fps)
      if (!q.k) continue
      // the last one leaves the camera standing where it was
      if (!k!.length) l.p[n] = { v: q.k[0].v }
      else q.k = k
    }
  })
}
export function setGlide(id: string) {
  useCam.setState({ glide: id })
  const l = camOf(comp())
  if (!l?.p.pos.k?.length) return
  const g = ease()
  editLayers('Camera glide', [l.id], x => {
    for (const n of ['pos', 'poi', 'zoom', 'roll'])
      for (const k of x.p[n].k ?? []) {
        k.e = [...g.e] as Ease
        if (g.hold) k.hold = true
        else delete k.hold
      }
  })
}
/** Back to the front, where everything looks like it does without a camera. */
export function frontView() {
  const c = comp(),
    z = c.w * 1.3889
  want = null
  live.cam = null
  keep({ pos: [c.w / 2, c.h / 2, -z], poi: [c.w / 2, c.h / 2, 0], zoom: z, roll: 0 })
  endMerge()
}
/** The layers a camera doesn't move yet. */
export const flatOnes = (c: Comp) => c.layers.filter(l => !l.threeD && !['audio', 'camera', 'adjust', 'null'].includes(l.type))
export const allThree = () => {
  const ids = flatOnes(comp()).map(l => l.id)
  editLayers('Make it 3D', ids, l => {
    l.threeD = true
  })
  toast('The camera moves everything now.')
}

// ---- recording ------------------------------------------------------------
let stop: (() => void) | null = null
export const endRecord = () => stop?.()
/** Plays the edit while the camera follows your hand, and writes the whole move down. */
export async function record() {
  if (useCam.getState().rec) return endRecord()
  preview.pause()
  const cam = theCam(),
    c = comp(),
    loop = get().loop,
    from = get().time >= c.work[1] - 0.3 ? c.work[0] : Math.max(get().time, c.work[0]),
    shots: Shot[] = []
  let at: Pose = live.cam ? { ...live.cam } : poseNow(),
    off = false
  want = at
  stop = () => {
    off = true
    preview.pause()
  }
  set({ time: from, loop: false })
  show(at)
  try {
    for (let n = 3; n > 0 && !off; n--) {
      useCam.setState({ rec: 'wait', left: n })
      await new Promise(r => setTimeout(r, 700))
    }
    if (off) return
    useCam.setState({ rec: 'on', left: 0 })
    void preview.play()
    let was = performance.now(),
      seen = -1
    while (!off && (get().playing || seen < 0)) {
      const now = await new Promise<number>(r => requestAnimationFrame(r)),
        k = 1 - Math.exp(-Math.max(0, now - was) / 90),
        to: Pose = want ?? at,
        mix = (a: number[], b: number[]) => a.map((v, i) => v + (b[i] - v) * k)
      was = now
      // a little behind the hand, which takes the shaking out
      at = { pos: mix(at.pos, to.pos), poi: mix(at.poi, to.poi), zoom: to.zoom, roll: to.roll }
      live.cam = { id: cam.id, ...at }
      const t = get().time
      if (get().playing && t > seen) {
        seen = t
        shots.push({ t, v: [...at.pos, ...at.poi] })
      } else if (!get().playing && seen < 0 && now - was > 5000) break
    }
  } catch (e) {
    fail(e)
  } finally {
    stop = null
    useCam.setState({ rec: false, left: 0 })
    preview.pause()
    set({ loop })
    const tilt = useCam.getState().tilt
    base = null
    if (!tilt) {
      want = null
      live.cam = null
    }
    if (shots.length > 3) {
      const a = shots[0].t - cam.start,
        b = shots.at(-1)!.t - cam.start,
        size = len(shots[0].v.slice(0, 3).map((v, i) => v - shots[0].v[i + 3])),
        keys = thin(shots, size * 0.004)
      if (Math.max(...shots.map(s => len(s.v.map((v, i) => v - shots[0].v[i])))) < size * 0.01 + 1)
        toast('The camera didn’t move. Press record again and drag the picture while it plays.')
      else {
        editLayers('Record camera', [cam.id], l => {
          for (const [n, i] of [
            ['pos', 0],
            ['poi', 3],
          ] as const) {
            const q = l.p[n],
              old = (q.k ?? []).filter(k => k.t < a - 1e-3 || k.t > b + 1e-3),
              add = keys.map(s => mkKey(Math.round((s.t - cam.start) * 1e4) / 1e4, round(s.v.slice(i, i + 3))))
            l.p[n] = { v: q.v, k: [...old, ...add].sort((x, y) => x.t - y.t) }
          }
          l.arc = true
        })
        toast('Your camera move is recorded. Press play to see it.')
      }
      set({ time: from })
    }
    preview.invalidate()
  }
}

// ---- tilting the phone ----------------------------------------------------
let untilt: (() => void) | null = null
export const canTilt = () => typeof DeviceOrientationEvent !== 'undefined' && matchMedia('(pointer: coarse)').matches
export async function startTilt() {
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission
  if (ask && (await ask.call(DeviceOrientationEvent).catch(() => 'denied')) !== 'granted')
    return toast('Your phone didn’t let EditApp feel how it’s held. Close and open the app, then try again.', true)
  let last: [number, number] | null = null,
    got = false
  const on = (e: DeviceOrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return
    got = true
    const now = aim(e.alpha, e.beta, e.gamma)
    if (last && get().view === 'edit' && (!get().playing || recording())) {
      let yaw = now[0] - last[0]
      if (yaw > Math.PI) yaw -= Math.PI * 2
      if (yaw < -Math.PI) yaw += Math.PI * 2
      // a hand is never quite still
      if (Math.abs(yaw) + Math.abs(now[1] - last[1]) < 0.0015) return
      const h = useCam.getState().hand
      // looking around it turns with the phone; going around something it stays pointed at it, like walking past with a real one
      const s = h === 'look' ? 1 : -1
      moveTo(turn(want ?? poseNow(), -yaw * s, (now[1] - last[1]) * s, h === 'slide' ? 'around' : h))
      base = null
    }
    last = now
  }
  addEventListener('deviceorientation', on)
  untilt = () => removeEventListener('deviceorientation', on)
  useCam.setState({ tilt: true })
  setTimeout(() => {
    if (!got && useCam.getState().tilt) {
      stopTilt()
      toast('This device can’t feel how it’s held. Drag the picture instead.')
    }
  }, 1500)
}
/** Stops following the phone. Where it got to is kept. */
export function stopTilt() {
  untilt?.()
  untilt = null
  if (!useCam.getState().tilt) return
  useCam.setState({ tilt: false })
  if (want && !useCam.getState().rec) {
    keep(want)
    endMerge()
    want = null
    settle()
  }
}
