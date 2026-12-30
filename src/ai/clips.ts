import type { Comp, Layer, Lit, Project } from '../core/types'
import { stylize, type TextPreset } from '../core/textPresets'
import { lightUp } from './captions'
import { keepIn } from './stick'
import type { Spot } from './track'
import { fitScale, layerFromAsset, mkComp, mkLayer, pr } from '../core/factory'
import type { Highlight } from './providers'

export interface ClipOpts {
  vertical: boolean
  captions: boolean
  fps: number
  /** where the speaker's face is through each clip, to keep them in the frame; times count from the clip's start */
  follow?: (Spot[] | null)[]
  /** how captions light up */
  lit?: Lit | null
  look?: TextPreset
  /** things to add to every clip, like a logo */
  extra?: (c: Comp) => Layer[]
}

/**
 * Turn the AI's chosen moments into real comps. Each clip becomes its own
 * comp holding the source video, trimmed to the moment and reframed, plus
 * caption layers. Pure: it mutates the project and returns the new comp ids,
 * so it can be tested without any of the app around it.
 */
export function buildClips(p: Project, assetId: string, highlights: Highlight[], o: ClipOpts): string[] {
  const a = p.assets[assetId]
  if (!a) throw new Error('That video is no longer in the project.')
  const ids: string[] = []
  for (const h of highlights) {
    const dur = Math.max(0.5, Math.round((h.end - h.start) * 100) / 100)
    const [w, hgt] = o.vertical ? [1080, 1920] : [a.w || 1920, a.h || 1080]
    const clip: Comp = mkComp({ name: h.title || 'Clip', w, h: hgt, fps: o.fps, dur, bg: [0, 0, 0], auto: false })

    // the source video, windowed so comp time 0 shows source time h.start
    const v = layerFromAsset(a, clip, 0)
    v.start = -h.start
    v.in = 0
    v.out = dur
    const s = fitScale(clip, a.w || clip.w, a.h || clip.h, true)
    if (a.kind !== 'audio') v.p.scale = pr([s, s, 100])
    clip.layers.push(v)

    const spots = o.follow?.[ids.length]
    if (o.vertical && spots?.length && a.w / a.h > (clip.w / clip.h) * 1.05)
      keepIn(
        clip,
        v,
        spots.map(x => ({ ...x, t: Math.min(dur, x.t) })),
        { w: a.w, h: a.h },
      )

    if (o.captions && h.captions?.length) {
      const caps = h.captions.filter(c => c.t < dur).slice(0, 160)
      caps.forEach((c, i) => {
        const inT = Math.max(0, Math.min(dur - 0.2, c.t)),
          next = caps[i + 1]?.t ?? dur
        const outT = Math.min(dur, next, c.end ?? inT + 2.5)
        if (outT - inT < 0.15) return
        const t = mkLayer('text', clip, { name: c.text.slice(0, 24), in: inT, start: inT, out: outT })
        t.text!.text = c.text
        if (o.look) stylize(t, o.look)
        else {
          t.text!.weight = 800
          t.text!.caps = true
          t.p.fill = pr([1, 1, 1])
          t.p.stroke = pr([0, 0, 0])
          t.p.strokeW = pr(Math.max(2, Math.round(clip.w / 220)))
        }
        t.text!.animIn = 'Rise'
        t.text!.animInDur = Math.min(0.25, (outT - inT) * 0.4)
        t.text!.animOut = 'None'
        t.p.pos = pr([clip.w / 2, Math.round(clip.h * 0.78), 0])
        t.p.size = pr(Math.round(Math.min(clip.w, clip.h) / 13))
        lightUp(t, { t0: c.t, t1: outT, text: c.text, words: c.words }, o.lit, x => x)
        clip.layers.unshift(t)
      })
    }
    if (o.extra) clip.layers.unshift(...o.extra(clip))
    p.comps[clip.id] = clip
    p.order.push(clip.id)
    ids.push(clip.id)
  }
  return ids
}
