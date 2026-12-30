import { askPlus, listed, plusHere, plusIn } from '../plus/gate'
import { plusKnown } from '../plus/pack'
import { countToday } from './streak'
import { useRef, useState } from 'react'
import { refreshCredits } from '../ai/builtin'
import { online } from '../cloud/net'
import { me, supa } from '../cloud/supa'
import { exportMp4, type ExportJob, type Writer } from '../engine/exporter'
import { exportPictures, type PicKind } from '../engine/pictures'
import { packProject } from '../bring/bundle'
import { loadFont, usedFonts } from './persist'
import { desktop, native, safeName } from './platform'
import { preview } from './playback'
import { plan } from './render'
import { saveVideo } from './save'
import { fail, get, toast } from './store'

export interface Want {
  comp: string
  height: number
  fps: number
  mbps: number
  range: [number, number]
  samples: number
  tall?: boolean
  ending?: boolean
  tag?: string
  /** something other than a video */ as?: PicKind | 'bundle'
  /** leave the background see-through */ clear?: boolean
}
export interface Done {
  name: string
  blob?: Blob
  uri?: string
  path?: string
  mime: string
  /** clips that couldn't be found, so they aren't in the package */ left?: string[]
}
const ENDS = {
  gif: ['.gif', 'image/gif'],
  png: [' frames.zip', 'application/zip'],
  jpeg: [' frames.zip', 'application/zip'],
  bundle: ['.editpack', 'application/octet-stream'],
  mp4: ['.mp4', 'video/mp4'],
}
/** One tap sizes for the three apps people post to. They all take the same file. */
export const QUICK = ['TikTok', 'Shorts', 'Reels'] as const
export const quick = (comp: string, c: { fps: number }, range: [number, number], ending: boolean, tag: string): Want => ({
  comp,
  height: 1080,
  fps: Math.min(60, Math.max(24, c.fps)),
  mbps: c.fps > 32 ? 18 : 12,
  range,
  samples: 16,
  tall: true,
  ending,
  tag,
})

/** Render, save where each device keeps videos, and offer to share. Both layouts draw their own buttons around it. */
export function useExport(box = 220) {
  const [st, setSt] = useState<{ d: number; n: number; f: number } | null>(null),
    [res, setRes] = useState<Done | null>(null),
    job = useRef<ExportJob | null>(null),
    cv = useRef<HTMLCanvasElement>(null)
  const start = async (o: Want, anyway = false): Promise<void> => {
    // better to hear it now than after a long export
    if (!anyway && o.as !== 'bundle' && plusIn(get().project, o.comp).length) {
      await plusKnown()
      const n = plusIn(get().project, o.comp)
      if (!plusHere() && n.length) return askPlus({ what: 'export', name: listed(n), go: () => void start(o, true) })
    }
    preview.pause()
    await usedFonts()
    if (o.ending) await loadFont('Figtree Variable', 700)
    const [end, mime] = ENDS[o.as ?? 'mp4'],
      name = safeName(get().project.name + (o.tag ? ` ${o.tag}` : '')) + end,
      box0 = { left: [] as string[] }
    let w: Awaited<ReturnType<NonNullable<typeof desktop>['writer']>> = null,
      lock: any = null
    try {
      if (desktop) {
        w = await desktop.writer(name)
        if (!w) return
      }
      setSt({ d: 0, n: 1, f: 0 })
      setRes(null)
      await native?.awake({ on: true })
      lock = await (navigator as any).wakeLock?.request('screen').catch(() => null)
      let last = 0
      const writer: Writer | undefined = w
        ? {
            write: (b, p) => desktop!.write(w!.id, b, p),
            close: () => desktop!.close(w!.id, true),
            abort: () => desktop!.close(w!.id, false),
          }
        : undefined
      const show = (d: number, n: number, f: number, src?: OffscreenCanvas) => {
        const t = performance.now()
        if (t - last < 140 && d < n) return
        last = t
        setSt({ d, n, f })
        const c = cv.current
        if (c && src) {
          const s = box / Math.max(src.width, src.height)
          c.width = src.width * s
          c.height = src.height * s
          c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
        }
      }
      if (o.as === 'bundle') job.current = bundle(writer, show, box0)
      else {
        const q = plan(get().project, o.comp, o)
        job.current = o.as
          ? exportPictures(
              q.p,
              { comp: q.comp, height: o.height, fps: o.fps, range: q.range, samples: o.samples },
              o.as,
              !!o.clear,
              show,
              writer,
            )
          : exportMp4(q.p, { comp: q.comp, height: o.height, fps: o.fps, mbps: o.mbps, range: q.range, samples: o.samples }, show, writer)
      }
      const r = await job.current.done
      if (!r.ok) return setSt(null)
      if (o.as !== 'bundle') countToday()
      if (native && r.blob) {
        setRes({ uri: (await saveVideo(name, r.blob)).uri, name, mime, left: box0.left })
      } else setRes({ blob: r.blob, path: w?.path, name, mime, left: box0.left })
      if (o.ending) void thanks()
    } catch (e) {
      fail(e)
      setSt(null)
    } finally {
      job.current = null
      void lock?.release?.()
      void native?.awake({ on: false })
    }
  }
  const file = res?.blob && new File([res.blob], res.name, { type: res.mime }),
    can = !!file && !!navigator.canShare?.({ files: [file] })
  const share = async () => {
    try {
      if (res?.uri) await native!.share({ uri: res.uri, mime: res.mime })
      else if (file) await navigator.share({ files: [file] })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') fail(e)
    }
  }
  const left = st && st.f ? Math.ceil((st.n - st.d) / st.f) : 0,
    wait = st
      ? `${Math.round((st.d / st.n) * 100)}%${st.d > 8 && left > 1 ? `, about ${left > 90 ? Math.round(left / 60) + ' min' : left + ' s'} left` : ''}`
      : ''
  return {
    st,
    res,
    cv,
    start,
    cancel: () => job.current?.cancel(),
    reset: () => {
      setSt(null)
      setRes(null)
    },
    share,
    can,
    wait,
  }
}
/** The project and its clips in one file, behaving like any other export. */
function bundle(w: Writer | undefined, show: (d: number, n: number, f: number) => void, out: { left: string[] }): ExportJob {
  let stop = false,
    at = 0
  const parts: Blob[] = []
  const done = (async () => {
    try {
      out.left = (
        await packProject(
          get().project,
          async b => {
            if (w) await w.write(b, at)
            else parts.push(new Blob([b]))
            at += b.length
          },
          (d, n) => show(d, n, 0),
          () => stop,
        )
      ).left
      await w?.close()
      show(1, 1, 0)
      return w ? { ok: true } : { ok: true, blob: new Blob(parts, { type: 'application/octet-stream' }) }
    } catch (e) {
      await w?.abort()
      if (stop) return { ok: false }
      throw e
    }
  })()
  return {
    cancel: () => {
      stop = true
    },
    done,
  }
}
/** Leaving the ending on earns a few credits, once a day. */
async function thanks() {
  if (!me() || !online()) return
  const { data } = await supa().rpc('claim_ending')
  if (data > 0) {
    toast(`Thanks for keeping the ending on. You got ${data} AI credits.`)
    void refreshCredits().catch(() => {})
  }
}
