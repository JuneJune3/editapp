import type { Asset } from '../core/types'
import { transcribeAsset, transcriptLines, type Seg } from './transcribe'
import { callAI, refreshCredits } from './builtin'
import { chunkCaptions } from './captions'
import { cutOut } from './words'
import { pickClips } from './local/think'
import { onDevice } from './local/use'

export { type FindOpts, type Highlight, type OnStage } from './pick'
import { sanitize, type FindOpts, type Highlight, type OnStage } from './pick'

/** On-screen caption lines for a clip, from the transcript, with the time of every word. */
function captionsFor(h: Highlight, segs: Seg[]): NonNullable<Highlight['captions']> {
  return chunkCaptions(cutOut(segs, [h.start, h.end]), 3).map(c => ({
    t: Math.max(0, c.t0 - h.start),
    end: Math.min(h.end, c.t1) - h.start,
    text: c.text,
    words: c.words?.map(([p, q]) => [Math.max(0, p - h.start), Math.max(0, q - h.start)] as [number, number]),
  }))
}

/** Listens to a video and picks the moments that would make good short clips. */
export async function findHighlights(a: Asset, o: FindOpts, on: OnStage): Promise<Highlight[]> {
  const segs = await transcribeAsset(a, on)
  if (!segs.length) throw new Error('No speech was found in this video.')
  on('Finding the best moments…')
  if (onDevice()) {
    const hs = sanitize(pickClips(segs, o, a.dur), a.dur, o)
    for (const h of hs) h.captions = captionsFor(h, segs)
    if (!hs.length) throw new Error('No clear moments were found. Try a video with more talking.')
    return hs
  }
  const r = await callAI<{ clips: any[] }>('/highlights', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transcript: transcriptLines(segs),
      count: o.count,
      minSec: o.minSec,
      maxSec: o.maxSec,
      want: o.want,
      dur: a.dur,
    }),
  })
  void refreshCredits()
  const hs = sanitize(r.clips ?? [], a.dur, o)
  for (const h of hs) h.captions = captionsFor(h, segs)
  if (!hs.length) throw new Error('The AI didn’t find any clear moments. Try a video with more talking, or raise the clip count.')
  return hs
}
