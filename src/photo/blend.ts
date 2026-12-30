import type { Blend } from './types'
/** Every blend mode as a shader function: `vec3 B(vec3 b, vec3 s)`, b underneath, s on top. */
const each = (e: string) => `float b1(float b,float s){ ${e} } vec3 B(vec3 b,vec3 s){ return vec3(b1(b.r,s.r),b1(b.g,s.g),b1(b.b,s.b)); }`
const LUM = `float Lm(vec3 c){ return dot(c,vec3(.3,.59,.11)); }
vec3 cc(vec3 c){ float l=Lm(c),n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b)); if(n<0.) c=l+(c-l)*l/(l-n+1e-6); if(x>1.) c=l+(c-l)*(1.-l)/(x-l+1e-6); return c; }
vec3 sl(vec3 c,float l){ return cc(c+(l-Lm(c))); } float St(vec3 c){ return max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)); }
vec3 ss(vec3 c,float s){ float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b)); return x>n?(c-n)*s/(x-n):vec3(0); }`
export const BGLSL: Record<Blend, string> = {
  pass: `vec3 B(vec3 b,vec3 s){ return s; }`,
  normal: `vec3 B(vec3 b,vec3 s){ return s; }`,
  dissolve: `vec3 B(vec3 b,vec3 s){ return s; }`,
  darken: `vec3 B(vec3 b,vec3 s){ return min(b,s); }`,
  multiply: `vec3 B(vec3 b,vec3 s){ return b*s; }`,
  colorburn: each('return b>=1.?1.:s<=0.?0.:1.-min(1.,(1.-b)/s);'),
  linearburn: `vec3 B(vec3 b,vec3 s){ return max(vec3(0),b+s-1.); }`,
  darkercolor: LUM + `vec3 B(vec3 b,vec3 s){ return Lm(s)<Lm(b)?s:b; }`,
  lighten: `vec3 B(vec3 b,vec3 s){ return max(b,s); }`,
  screen: `vec3 B(vec3 b,vec3 s){ return b+s-b*s; }`,
  colordodge: each('return b<=0.?0.:s>=1.?1.:min(1.,b/(1.-s));'),
  lineardodge: `vec3 B(vec3 b,vec3 s){ return min(vec3(1),b+s); }`,
  lightercolor: LUM + `vec3 B(vec3 b,vec3 s){ return Lm(s)>Lm(b)?s:b; }`,
  overlay: each('return b<=.5?2.*b*s:1.-2.*(1.-b)*(1.-s);'),
  softlight: each('return s<=.5?2.*b*s+b*b*(1.-2.*s):2.*b*(1.-s)+sqrt(b)*(2.*s-1.);'),
  hardlight: each('return s<=.5?2.*b*s:1.-2.*(1.-b)*(1.-s);'),
  vividlight: each('return s<=.5?(s<=0.?(b>=1.?1.:0.):1.-min(1.,(1.-b)/(2.*s))):(s>=1.?(b<=0.?0.:1.):min(1.,b/(2.*(1.-s))));'),
  linearlight: `vec3 B(vec3 b,vec3 s){ return clamp(b+2.*s-1.,0.,1.); }`,
  pinlight: each('return s<=.5?min(b,2.*s):max(b,2.*s-1.);'),
  hardmix: `vec3 B(vec3 b,vec3 s){ return step(vec3(.9999),b+s); }`,
  difference: `vec3 B(vec3 b,vec3 s){ return abs(b-s); }`,
  exclusion: `vec3 B(vec3 b,vec3 s){ return b+s-2.*b*s; }`,
  subtract: `vec3 B(vec3 b,vec3 s){ return max(vec3(0),b-s); }`,
  divide: each('return s<=0.?1.:min(1.,b/s);'),
  hue: LUM + `vec3 B(vec3 b,vec3 s){ return sl(ss(s,St(b)),Lm(b)); }`,
  saturation: LUM + `vec3 B(vec3 b,vec3 s){ return sl(ss(b,St(s)),Lm(b)); }`,
  color: LUM + `vec3 B(vec3 b,vec3 s){ return sl(s,Lm(b)); }`,
  luminosity: LUM + `vec3 B(vec3 b,vec3 s){ return sl(b,Lm(s)); }`,
}
/** What a layer's color fades to when its Fill goes down, for the modes where Fill and Opacity act differently. */
export const NEUTRAL: Partial<Record<Blend, number>> = {
  colorburn: 1,
  linearburn: 1,
  colordodge: 0,
  lineardodge: 0,
  vividlight: 0.5,
  linearlight: 0.5,
  hardmix: 0.5,
  difference: 0,
}

// ---- the same in plain code, for brushes. Values 0 to 1.
const lm = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b
const out: [number, number, number] = [0, 0, 0]
function setLum(r: number, g: number, b: number, l: number) {
  const d = l - lm(r, g, b)
  r += d
  g += d
  b += d
  const n = Math.min(r, g, b),
    x = Math.max(r, g, b)
  if (n < 0) {
    const k = l / (l - n + 1e-6)
    r = l + (r - l) * k
    g = l + (g - l) * k
    b = l + (b - l) * k
  }
  if (x > 1) {
    const k = (1 - l) / (x - l + 1e-6)
    r = l + (r - l) * k
    g = l + (g - l) * k
    b = l + (b - l) * k
  }
  out[0] = r
  out[1] = g
  out[2] = b
  return out
}
function setSat(r: number, g: number, b: number, s: number): [number, number, number] {
  const n = Math.min(r, g, b),
    x = Math.max(r, g, b)
  if (x <= n) return [0, 0, 0]
  const k = s / (x - n)
  return [(r - n) * k, (g - n) * k, (b - n) * k]
}
const ONE: Partial<Record<Blend, (b: number, s: number) => number>> = {
  darken: Math.min,
  multiply: (b, s) => b * s,
  colorburn: (b, s) => (b >= 1 ? 1 : s <= 0 ? 0 : 1 - Math.min(1, (1 - b) / s)),
  linearburn: (b, s) => Math.max(0, b + s - 1),
  lighten: Math.max,
  screen: (b, s) => b + s - b * s,
  colordodge: (b, s) => (b <= 0 ? 0 : s >= 1 ? 1 : Math.min(1, b / (1 - s))),
  lineardodge: (b, s) => Math.min(1, b + s),
  overlay: (b, s) => (b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)),
  softlight: (b, s) => (s <= 0.5 ? 2 * b * s + b * b * (1 - 2 * s) : 2 * b * (1 - s) + Math.sqrt(b) * (2 * s - 1)),
  hardlight: (b, s) => (s <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s)),
  vividlight: (b, s) =>
    s <= 0.5
      ? s <= 0
        ? b >= 1
          ? 1
          : 0
        : 1 - Math.min(1, (1 - b) / (2 * s))
      : s >= 1
        ? b <= 0
          ? 0
          : 1
        : Math.min(1, b / (2 * (1 - s))),
  linearlight: (b, s) => Math.max(0, Math.min(1, b + 2 * s - 1)),
  pinlight: (b, s) => (s <= 0.5 ? Math.min(b, 2 * s) : Math.max(b, 2 * s - 1)),
  hardmix: (b, s) => (b + s >= 0.9999 ? 1 : 0),
  difference: (b, s) => Math.abs(b - s),
  exclusion: (b, s) => b + s - 2 * b * s,
  subtract: (b, s) => Math.max(0, b - s),
  divide: (b, s) => (s <= 0 ? 1 : Math.min(1, b / s)),
}
/** Mix one color over another. Returns a shared array: read it before calling again. */
export function mix3(m: Blend, br: number, bg: number, bb: number, r: number, g: number, b: number): [number, number, number] {
  const f = ONE[m]
  if (f) {
    out[0] = f(br, r)
    out[1] = f(bg, g)
    out[2] = f(bb, b)
    return out
  }
  switch (m) {
    case 'hue': {
      const s = setSat(r, g, b, Math.max(br, bg, bb) - Math.min(br, bg, bb))
      return setLum(s[0], s[1], s[2], lm(br, bg, bb))
    }
    case 'saturation': {
      const s = setSat(br, bg, bb, Math.max(r, g, b) - Math.min(r, g, b))
      return setLum(s[0], s[1], s[2], lm(br, bg, bb))
    }
    case 'color':
      return setLum(r, g, b, lm(br, bg, bb))
    case 'luminosity':
      return setLum(br, bg, bb, lm(r, g, b))
    case 'darkercolor':
      if (lm(r, g, b) >= lm(br, bg, bb)) {
        r = br
        g = bg
        b = bb
      }
      break
    case 'lightercolor':
      if (lm(r, g, b) <= lm(br, bg, bb)) {
        r = br
        g = bg
        b = bb
      }
      break
  }
  out[0] = r
  out[1] = g
  out[2] = b
  return out
}
