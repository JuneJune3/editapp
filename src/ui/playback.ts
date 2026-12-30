import { useEffect, useRef, useState } from 'react'
import { Player } from '../engine/audio'
import { Renderer } from '../engine/renderer'
import { isPhone } from './platform'
import { limits } from '../engine/media'
import { useSettings } from '../account/settings'
import { Pace } from './pace'
import { comp, fail, get, set, useS } from './store'
if (isPhone) {
  limits.frames = 130 << 20
  limits.pcm = 160
}

/** Owns the preview: renders what the playhead shows, caches finished frames, and keeps picture locked to sound. */
class Preview {
  r: Renderer | null = null
  player = new Player()
  view: HTMLCanvasElement | null = null
  private cache = new Map<number, ImageBitmap>()
  /** cached pictures that were drawn smaller to keep up: fine for playing, not for looking at */
  private rough = new Set<number>()
  private pace = new Pace()
  /** how much smaller it's drawing right now, 1 when it isn't */
  eased = 1
  private bytes = 0
  private sig: unknown[] = []
  private busy = false
  private dirty = true
  fps = 0
  private shown = -1
  listeners = new Set<() => void>()
  budget = (isPhone ? 120 : 512) << 20

  attach(c: HTMLCanvasElement | null) {
    this.view = c
    if (c) {
      this.shown = -1
      this.kick()
    }
  }
  private renderer() {
    if (!this.r) this.r = new Renderer(new OffscreenCanvas(16, 16), 1280)
    return this.r
  }
  private frameOf(t: number) {
    return Math.floor(t * comp().fps + 1e-4)
  }
  /** Forget cached frames when anything that affects the picture changed. */
  private check() {
    const s = get(),
      c = comp(),
      now = [s.project.comps, s.project.assets, s.comp, s.quality, s.blur, c, this.rev]
    if (now.some((x, i) => x !== this.sig[i])) {
      this.sig = now
      for (const b of this.cache.values()) b.close()
      this.cache.clear()
      this.rough.clear()
      this.bytes = 0
      this.dirty = true
      this.shown = -1
      this.emit()
    }
  }
  rev = 0
  invalidate() {
    this.rev++
    this.kick()
  }
  has(f: number) {
    return this.cache.has(f)
  }
  private lose(f: number) {
    const o = this.cache.get(f)
    if (o) {
      this.bytes -= o.width * o.height * 4
      o.close()
      this.cache.delete(f)
    }
    this.rough.delete(f)
  }
  frames() {
    return [...this.cache.keys()].sort((a, b) => a - b)
  }
  private emit() {
    for (const l of this.listeners) l()
  }
  private paint(b: ImageBitmap) {
    const v = this.view
    if (!v) return
    if (v.width !== b.width || v.height !== b.height) {
      v.width = b.width
      v.height = b.height
    }
    const x = v.getContext('2d')!
    x.globalCompositeOperation = 'copy'
    x.drawImage(b, 0, 0)
  }
  private async draw(f: number): Promise<void> {
    const s = get(),
      c = comp(),
      ease = s.playing && useSettings.getState().ease
    if (!s.playing && this.rough.has(f)) this.lose(f)
    const hit = this.cache.get(f)
    if (hit) {
      if (this.shown !== f) this.paint(hit)
      this.shown = f
      return
    }
    const r = this.renderer(),
      sig = this.sig
    r.fp.setMaxDim(isPhone ? 960 : s.quality >= 1 ? 1920 : s.quality >= 0.5 ? 1280 : 960)
    // keep huge comps responsive while previewing; render a touch lighter while playing (especially on phones and full screen) so playback stays smooth, then sharpen when paused
    const play = (s.playing ? (isPhone ? 0.78 : 0.9) : 1) * (ease ? this.pace.scale : 1)
    const low = Math.min(s.quality, 200 / Math.min(c.w, c.h)),
      scale = Math.min(Math.max(low, s.quality * play), 2048 / Math.max(c.w, c.h))
    await r.render(s.project, s.comp, f / c.fps + 1e-6, { scale, samples: s.blur ? (s.playing ? (ease ? this.pace.blur : 6) : 10) : 1 })
    if (r.g.gl.isContextLost()) {
      this.r = null
      this.dirty = true
      return
    }
    const miss = [...r.missing]
    if (miss.join() !== s.missing.join()) set({ missing: miss })
    const b = (r.canvas as OffscreenCanvas).transferToImageBitmap()
    this.paint(b)
    this.shown = f
    if (sig !== this.sig || this.cache.has(f)) {
      b.close()
      return
    }
    this.cache.set(f, b)
    if (ease && this.pace.level) this.rough.add(f)
    this.bytes += b.width * b.height * 4
    while (this.bytes > this.budget) {
      // drop the frame furthest from the playhead
      let far = -1,
        d = -1
      for (const k of this.cache.keys()) {
        const q = k > f ? k - f : f - k + 1e6
        if (q > d) {
          d = q
          far = k
        }
      }
      this.lose(far)
    }
    this.emit()
  }
  /** Ask for the current frame to be redrawn; requests while busy collapse into one. */
  kick = () => {
    this.dirty = true
    if (this.busy || get().playing || get().view !== 'edit' || !this.view) return
    this.busy = true
    void (async () => {
      try {
        while (this.dirty && !get().playing) {
          this.dirty = false
          this.check()
          await this.draw(this.frameOf(get().time))
        }
      } catch (e) {
        console.error(e)
        fail(e)
      } finally {
        this.busy = false
      }
      if (this.dirty && !get().playing) this.kick()
    })()
  }
  async play() {
    if (get().playing) return
    const c = comp(),
      [a, b] = c.work
    let t = get().time
    if (t >= b - 1.5 / c.fps || t < a) t = a
    set({ playing: true, time: t })
    while (this.busy) await new Promise(r => setTimeout(r, 5))
    this.busy = true
    let n = 0,
      mark = performance.now(),
      tick = mark,
      gap = 1000 / 60,
      seen = -1
    this.pace.begin(mark)
    try {
      const src = () => ({ p: get().project, c: comp() })
      await this.player.start(src, t)
      while (get().playing) {
        await new Promise(r => requestAnimationFrame(r))
        {
          const m = performance.now(),
            d = m - tick
          tick = m
          if (d > 3) gap = Math.min(gap * 1.002, d)
        }
        if (!get().playing) break
        const k = comp(),
          end = k.work[1]
        let now = this.player.time()
        if (now >= end - 0.5 / k.fps) {
          if (!get().loop) {
            set({ playing: false, time: end - 1 / k.fps })
            break
          }
          now = k.work[0]
          await this.player.start(src, now)
        }
        const f = this.frameOf(now)
        this.check()
        if (f !== this.shown) {
          const had = this.cache.has(f),
            a = performance.now()
          await this.draw(f)
          n++
          // a screen that shows fewer pictures than the edit has isn't lag
          const b = performance.now(),
            per = 1000 / k.fps,
            each = Math.max(1, Math.round(gap / per))
          if (seen >= 0 && f > seen && useSettings.getState().ease) {
            if (had) this.pace.begin(b)
            else if (this.pace.frame(b, (f - seen) / each, b - a, per * each)) {
              this.eased = this.pace.scale
              this.emit()
            }
          }
          seen = f
          if (get().playing) set({ time: f / k.fps })
        }
        const m = performance.now()
        if (m - mark > 700) {
          this.fps = Math.round((n * 1000) / (m - mark))
          n = 0
          mark = m
          this.emit()
        }
      }
    } catch (e) {
      console.error(e)
      fail(e)
      set({ playing: false })
    } finally {
      this.player.stop()
      this.busy = false
      this.fps = 0
      this.shown = -1
      this.emit()
      this.kick()
    }
  }
  /** Forget how slow it was, for a new project or another setting. */
  fresh() {
    this.pace.reset()
    this.eased = 1
  }
  pause() {
    set({ playing: false })
    this.player.stop()
  }
  toggle() {
    if (get().playing) return this.pause()
    this.player.unlock()
    void this.play()
  }
  forget(id: string) {
    this.r?.forget(id)
    this.invalidate()
  }
  async still(): Promise<Blob> {
    const s = get(),
      c = comp(),
      cv = new OffscreenCanvas(16, 16),
      r = new Renderer(cv, 4096)
    try {
      await r.render(s.project, s.comp, s.time + 1e-6, { scale: 1, samples: 16 })
      const o = new OffscreenCanvas(c.w, c.h)
      o.getContext('2d')!.drawImage(cv, 0, 0, c.w, c.h)
      return await o.convertToBlob({ type: 'image/png' })
    } finally {
      r.dispose()
    }
  }
}
export const preview = new Preview()
useS.subscribe((s, p) => {
  if (s.quality !== p.quality || s.comp !== p.comp) preview.fresh()
  if (
    s.project !== p.project ||
    s.comp !== p.comp ||
    s.time !== p.time ||
    s.quality !== p.quality ||
    s.blur !== p.blur ||
    s.view !== p.view
  ) {
    if (!s.playing) preview.kick()
  }
})

/** Playhead time for panels: exact when paused, a few updates a second while playing. */
export function useTime() {
  const [t, setT] = useState(get().time),
    last = useRef(0)
  useEffect(() => {
    setT(get().time)
    return useS.subscribe((s, p) => {
      if (s.time === p.time && s.playing === p.playing) return
      const n = performance.now()
      if (!s.playing || n - last.current > 140) {
        last.current = n
        setT(s.time)
      }
    })
  }, [])
  return t
}
export function usePreviewTick() {
  const [, f] = useState(0)
  useEffect(() => {
    const l = () => f(x => x + 1)
    preview.listeners.add(l)
    return () => {
      preview.listeners.delete(l)
    }
  }, [])
}
