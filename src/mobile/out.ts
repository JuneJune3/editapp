import { create } from 'zustand'
import { setting, useSettings } from '../account/settings'
import { four } from '../engine/renderer'
import { END } from '../ui/render'
import { useS } from '../ui/store'

export const HEIGHTS = [480, 720, 1080],
  RATES = [24, 30, 60],
  QUALITY = ['Small', 'High', 'Best']
interface Kept {
  id: string
  h?: number
  fps?: number
  q: number
}
const kept = create<Kept>(() => ({ id: '', q: 1 }))
/** How the video will come out. The pill at the top and the export panel both use it, and it follows the project until someone picks. */
export function useOut() {
  const c = useS(s => s.project.comps[s.comp]),
    k = kept(),
    end = useSettings(s => s.ending),
    mine = k.id === c.id,
    short = Math.min(c.w, c.h),
    res0 = setting('res'),
    def = setting('out')
  const h = (mine && k.h) || (res0 ? Math.min(res0, Math.max(720, short)) : HEIGHTS.reduce((a, v) => (v <= short ? v : a), 480)),
    fps = (mine && k.fps) || def?.fps || c.fps,
    q = mine ? k.q : (def?.q ?? k.q)
  const W = four((c.w * h) / short),
    H = four((c.h * h) / short),
    mbps = Math.max(1, Math.round((W * H * fps * [0.07, 0.13, 0.24][q]) / 1e5) / 10),
    len = c.dur + (end ? END : 0)
  return {
    c,
    h,
    fps,
    q,
    W,
    H,
    mbps,
    len,
    end,
    mb: Math.max(1, Math.round(((mbps + 0.25) * len) / 8)),
    put: (o: Partial<Pick<Kept, 'h' | 'fps' | 'q'>>) =>
      kept.setState(s => ({ ...(s.id === c.id ? s : { q: def?.q ?? s.q, h: undefined, fps: undefined }), id: c.id, ...o })),
  }
}
