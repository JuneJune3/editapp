/** Pure helpers for cleaning up the AI's chosen moments. No browser or network imports, so tests can load it. */
/** One moment the AI thinks would make a good short. Times are seconds into the source video. */
export interface Highlight {
  start: number
  end: number
  title: string
  reason?: string
  /** A ready-to-post social caption with a few hashtags. */
  caption?: string
  /** Caption lines, t in seconds from the clip's own start. */
  captions?: { t: number; text: string; end?: number; /** when each word is said, from the clip's start */ words?: [number, number][] }[]
  /** 1 to 99: how likely a stranger is to keep watching, in the AI's opinion */
  score?: number
}

export interface FindOpts {
  count: number
  minSec: number
  maxSec: number
  want: string
}
export type OnStage = (text: string) => void

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

/** Exposed for the offline test. */
export const sanitizeForTest = (raw: any[], dur: number, o: FindOpts) => sanitize(raw, dur, o)
export function sanitize(raw: any[], dur: number, o: FindOpts): Highlight[] {
  const out: Highlight[] = []
  for (const h of raw ?? []) {
    let s = Number(h.start),
      e = Number(h.end)
    if (!Number.isFinite(s) || !Number.isFinite(e)) continue
    s = clamp(s, 0, dur)
    e = clamp(e, 0, dur)
    if (e - s < 1) continue
    // keep lengths sane even if the model ignores the ask: trim long ones, stretch short ones
    if (e - s > o.maxSec * 1.5) e = s + o.maxSec
    if (e - s < o.minSec) {
      e = Math.min(dur, s + o.minSec)
      if (e - s < o.minSec) s = Math.max(0, e - o.minSec)
    }
    const caps = Array.isArray(h.captions)
      ? h.captions
          .map((c: any) => ({ t: clamp(Number(c.t) || 0, 0, e - s), text: String(c.text || '').trim() }))
          .filter((c: any) => c.text)
          .sort((a: any, b: any) => a.t - b.t)
      : undefined
    out.push({
      start: s,
      end: e,
      title: String(h.title || 'Clip')
        .trim()
        .slice(0, 100),
      reason: h.reason ? String(h.reason).slice(0, 200) : undefined,
      caption: h.caption ? String(h.caption).slice(0, 300) : undefined,
      captions: caps,
      score: Number(h.score) >= 1 ? Math.min(99, Math.round(Number(h.score))) : undefined,
    })
  }
  return out.sort((a, b) => a.start - b.start).slice(0, o.count)
}
