import { TEXT_ANIMS } from './textAnims'
import type { TextPreset } from './textPresets'
import { FX } from './effects'
import type { Val } from './types'
import { isPlusFx, PLUS_ANIMS } from '../plus/list'

/** A text look as part of a link: short, and read back strictly, because anyone can write a link. */
const BLENDS = ['normal', 'difference', 'exclusion', 'screen', 'overlay'],
  BY = ['char', 'word', 'line'],
  V = 1
const b64 = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const un = (s: string) =>
  new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))
const hex = (c?: number[]) =>
  c
    ? c
        .slice(0, 3)
        .map(v =>
          Math.round(Math.max(0, Math.min(1, v)) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    : 0
const col = (v: unknown) =>
  typeof v === 'string' && /^[0-9a-f]{6}$/.test(v)
    ? [0, 2, 4].map(i => Math.round((parseInt(v.slice(i, i + 2), 16) / 255) * 1000) / 1000)
    : undefined
const num = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d)
const cleanName = (s: unknown) =>
  String(s ?? '')
    .replace(/[\p{C}<>]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30) || 'Text look'

export function packLook(p: TextPreset): string {
  return b64(
    JSON.stringify([
      V,
      cleanName(p.name),
      p.font,
      p.weight,
      (p.caps ? 1 : 0) | (p.italic ? 2 : 0) | (p.gloss ? 4 : 0) | (p.motionBlur ? 8 : 0) | (p.mirror ? 16 : 0),
      hex(p.fill),
      hex(p.fillB),
      hex(p.stroke),
      p.strokeW ?? 0,
      p.fx === 'dglow' ? 1 : p.fx === 'shadow' ? 2 : 0,
      hex(p.glow),
      BLENDS.indexOf(p.blend ?? 'normal'),
      p.tilt ?? 0,
      p.animIn,
      p.animInDur,
      p.animOut ?? 'None',
      p.animOutDur ?? 0.4,
      BY.indexOf(p.animBy),
      ...(p.plate ? [hex(p.plate.c), p.plate.o] : p.x?.length ? [0, 0] : []),
      ...(p.x?.length
        ? [
            p.x.map(f => [
              f.type,
              ...FX[f.type].params.map(q => (q.kind === 'color' ? hex((f.p[q.id] ?? q.def) as number[]) : (f.p[q.id] ?? q.def))),
            ]),
          ]
        : []),
    ]),
  )
}
/** The Plus effects in a look, each a name and then its settings in order. Anything out of range is put back in it. */
function readFx(a: unknown): TextPreset['x'] {
  if (!Array.isArray(a)) return undefined
  const out = a.slice(0, 2).flatMap(f => {
    const d = Array.isArray(f) && typeof f[0] === 'string' && isPlusFx(f[0]) && Object.hasOwn(FX, f[0]) ? FX[f[0]] : null
    return d
      ? [
          {
            type: d.type,
            p: Object.fromEntries(
              d.params.map((q, i) => {
                const v = f[i + 1],
                  [x, y] = Array.isArray(v) ? v : [],
                  D = q.def as number[]
                return [
                  q.id,
                  q.kind === 'color'
                    ? (col(v) ?? q.def)
                    : q.kind === 'point'
                      ? [num(x, -500, 500, D[0]), num(y, -500, 500, D[1])]
                      : q.kind === 'bool'
                        ? !!v
                        : q.kind === 'select'
                          ? Math.round(num(v, 0, (q.options?.length ?? 1) - 1, q.def as number))
                          : num(v, q.min ?? -1e4, q.max ?? 1e4, q.def as number),
                ]
              }),
            ) as Record<string, Val>,
          },
        ]
      : []
  })
  return out.length ? out : undefined
}
/** Null for anything that isn't a look. Fonts and animations have to be ones we have; numbers are kept in range. */
export function readLook(s: string, fonts: string[]): TextPreset | null {
  if (!/^[\w-]{20,1600}$/.test(s)) return null
  let a: unknown
  try {
    a = JSON.parse(un(s))
  } catch {
    return null
  }
  if (!Array.isArray(a) || a[0] !== V || a.length < 18) return null
  const [, name, font, weight, flags, fill, fillB, stroke, sw, fx, glow, blend, tilt, ain, aind, aout, aoutd, by, plate, solid, xs] =
      a as any[],
    f = num(flags, 0, 31, 0),
    F = col(fill)
  if (!F) return null
  const anim = (x: unknown) => (TEXT_ANIMS.includes(x as string) ? (x as string) : 'None'),
    B = col(fillB),
    S = col(stroke),
    G = col(glow),
    w = num(sw, 0, 60, 0),
    T = num(tilt, 0, 80, 0),
    P = col(plate),
    X = readFx(xs)
  return {
    id: '',
    name: cleanName(name),
    cat: 'Yours',
    ...(X ? { x: X } : {}),
    ...(X || PLUS_ANIMS.includes(ain) || PLUS_ANIMS.includes(aout) ? { plus: true } : {}),
    font: fonts.includes(font) ? font : 'Montserrat',
    weight: Math.round(num(weight, 100, 900, 700) / 100) * 100,
    caps: !!(f & 1),
    italic: !!(f & 2),
    fill: F,
    ...(B ? { fillB: B, gloss: !!(f & 4) } : {}),
    ...(w ? { stroke: S ?? [0, 0, 0], strokeW: w } : {}),
    ...(fx === 1 ? { fx: 'dglow' as const, glow: G ?? F } : fx === 2 ? { fx: 'shadow' as const } : {}),
    motionBlur: !!(f & 8),
    blend: BLENDS[num(blend, 0, 4, 0) | 0] as TextPreset['blend'],
    mirror: !!(f & 16),
    ...(P ? { plate: { c: P, o: Math.round(num(solid, 0, 100, 100)) } } : {}),
    ...(T > 1 ? { tilt: T } : {}),
    animIn: anim(ain),
    animInDur: num(aind, 0, 5, 0.5),
    animOut: anim(aout),
    animOutDur: num(aoutd, 0, 5, 0.4),
    animBy: BY[num(by, 0, 2, 0) | 0] as TextPreset['animBy'],
  }
}
