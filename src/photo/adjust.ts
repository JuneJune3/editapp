import type { Uni } from '../engine/gl'
import type { Adjust, AdjustKind, Curve, Gradient, Param, RGB } from './types'
import { curveLut, gradLut } from './paint'
import { num, yes, color } from './filters/kit'
import { LOOKS } from './presets/looks'

/** Color adjustments: `A` in the shader changes one color. The same code runs for adjustment layers and for Image > Adjustments. */
export interface AdjDef {
  k: AdjustKind
  name: string
  /** plain settings; the others have their own panel */ params?: Param[]
  d: () => Record<string, any>
  glsl: string
  /** 256 colors in a row */ lut?: (v: any) => Uint8Array
  /** a color cube as a flat picture of n*n by n */ cube?: (v: any) => { n: number; px: Uint8Array }
  uni?: (v: any) => Record<string, Uni>
  presets?: [string, Record<string, any>][]
}
const LUT3 = `uniform sampler2D lut; vec3 A(vec3 c){ ivec3 i=ivec3(c*255.+.5); return vec3(texelFetch(lut,ivec2(i.r,0),0).r,texelFetch(lut,ivec2(i.g,0),0).g,texelFetch(lut,ivec2(i.b,0),0).b); }`
const lm = `float LL(vec3 c){ return dot(c,vec3(.3,.59,.11)); } vec3 kl(vec3 c,float l){ c+=l-LL(c); float n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b)); if(n<0.) c=l+(c-l)*l/(l-n+1e-6); if(x>1.) c=l+(c-l)*(1.-l)/(x-l+1e-6); return c; }`
const same = (f: (x: number) => number) => {
  const o = new Uint8Array(1024)
  for (let i = 0; i < 256; i++) {
    const y = Math.round(Math.max(0, Math.min(1, f(i / 255))) * 255)
    o[i * 4] = o[i * 4 + 1] = o[i * 4 + 2] = y
    o[i * 4 + 3] = 255
  }
  return o
}
const per = (f: ((x: number) => number)[]) => {
  const o = new Uint8Array(1024)
  for (let i = 0; i < 256; i++) {
    for (let k = 0; k < 3; k++) o[i * 4 + k] = Math.round(Math.max(0, Math.min(1, f[k](i / 255))) * 255)
    o[i * 4 + 3] = 255
  }
  return o
}
/** One channel of Levels: black in, gamma, white in, black out, white out. */
export type Lv = [number, number, number, number, number]
const lev = (l: Lv) => (x: number) => {
  const t = Math.max(0, Math.min(1, (x * 255 - l[0]) / Math.max(1, l[2] - l[0])))
  return (l[3] + (l[4] - l[3]) * Math.pow(t, 1 / l[1])) / 255
}
const LV0 = (): Lv => [0, 1, 255, 0, 255]
const CV0 = (): Curve => [
  [0, 0],
  [255, 255],
]
export const RANGES = ['reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas'] as const
export const SELRANGES = [...RANGES, 'whites', 'neutrals', 'blacks'] as const
const flat = (o: any, ks: readonly string[], n: number) => ks.flatMap(k => o[k] ?? Array(n).fill(0)) as number[]
const HS = (m: number[], r: Partial<Record<(typeof RANGES)[number], number[]>> = {}, c?: number[]) => ({
  master: m,
  ...Object.fromEntries(RANGES.map(k => [k, r[k] ?? [0, 0, 0]])),
  colorize: !!c,
  col: c ?? [0, 25, 0],
})
export const ADJUST: AdjDef[] = [
  {
    k: 'brightness',
    name: 'Brightness/Contrast',
    params: [num('b', 'Brightness', -150, 150, 0), num('c', 'Contrast', -50, 100, 0), yes('legacy', 'Simple math')],
    d: () => ({ b: 0, c: 0, legacy: false }),
    glsl: LUT3,
    lut: v =>
      same(
        v.legacy
          ? x => (x - 0.5) * (v.c >= 0 ? 1 + v.c / 25 : 1 + v.c / 50) + 0.5 + v.b / 255
          : x => {
              let y = Math.pow(x, Math.pow(2, -v.b / 75))
              const k = v.c / 100,
                s = 1 / (1 + Math.exp(-9 * (y - 0.5))),
                s0 = 1 / (1 + Math.exp(4.5)),
                S = (s - s0) / (1 - 2 * s0)
              y = k >= 0 ? y + (S - y) * k : 0.5 + (y - 0.5) * (1 + k)
              return y
            },
      ),
  },
  {
    k: 'levels',
    name: 'Levels',
    d: () => ({ rgb: LV0(), r: LV0(), g: LV0(), b: LV0() }),
    glsl: LUT3,
    lut: v => {
      const m = lev(v.rgb)
      return per(
        [v.r, v.g, v.b].map(l => {
          const f = lev(l)
          return (x: number) => m(f(x))
        }),
      )
    },
    presets: [
      ['Default', {}],
      ['Darker', { rgb: [15, 1, 255, 0, 255] }],
      ['Increase Contrast 1', { rgb: [10, 1, 245, 0, 255] }],
      ['Increase Contrast 2', { rgb: [20, 1, 235, 0, 255] }],
      ['Increase Contrast 3', { rgb: [30, 1, 225, 0, 255] }],
      ['Lighten Shadows', { rgb: [0, 1.6, 255, 0, 255] }],
      ['Lighter', { rgb: [0, 1, 230, 0, 255] }],
      ['Midtones Brighter', { rgb: [0, 1.25, 255, 0, 255] }],
      ['Midtones Darker', { rgb: [0, 0.75, 255, 0, 255] }],
    ],
  },
  {
    k: 'curves',
    name: 'Curves',
    d: () => ({ rgb: CV0(), r: CV0(), g: CV0(), b: CV0() }),
    glsl: LUT3,
    lut: v => {
      const m = curveLut(v.rgb),
        c = [v.r, v.g, v.b].map(curveLut)
      return per(c.map(l => (x: number) => m[l[Math.round(x * 255)]] / 255))
    },
    presets: [
      ['Default', {}],
      [
        'Color Negative',
        {
          r: [
            [0, 255],
            [255, 14],
          ],
          g: [
            [0, 255],
            [255, 30],
          ],
          b: [
            [0, 255],
            [255, 50],
          ],
        },
      ],
      [
        'Cross Process',
        {
          r: [
            [0, 0],
            [88, 47],
            [170, 188],
            [221, 249],
            [255, 255],
          ],
          g: [
            [0, 0],
            [65, 57],
            [184, 208],
            [255, 255],
          ],
          b: [
            [0, 29],
            [255, 226],
          ],
        },
      ],
      [
        'Darker',
        {
          rgb: [
            [0, 0],
            [130, 101],
            [255, 255],
          ],
        },
      ],
      [
        'Increase Contrast',
        {
          rgb: [
            [0, 0],
            [64, 48],
            [192, 210],
            [255, 255],
          ],
        },
      ],
      [
        'Lighter',
        {
          rgb: [
            [0, 0],
            [120, 149],
            [255, 255],
          ],
        },
      ],
      [
        'Linear Contrast',
        {
          rgb: [
            [0, 0],
            [64, 56],
            [192, 200],
            [255, 255],
          ],
        },
      ],
      [
        'Medium Contrast',
        {
          rgb: [
            [0, 0],
            [58, 44],
            [190, 206],
            [255, 255],
          ],
        },
      ],
      [
        'Negative',
        {
          rgb: [
            [0, 255],
            [255, 0],
          ],
        },
      ],
      [
        'Strong Contrast',
        {
          rgb: [
            [0, 0],
            [58, 34],
            [128, 128],
            [196, 222],
            [255, 255],
          ],
        },
      ],
      [
        'Faded',
        {
          rgb: [
            [0, 34],
            [64, 70],
            [190, 200],
            [255, 240],
          ],
        },
      ],
    ],
  },
  {
    k: 'exposure',
    name: 'Exposure',
    params: [
      num('ev', 'Exposure', -20, 20, 0, { step: 0.01, curve: true }),
      num('off', 'Offset', -0.5, 0.5, 0, { step: 0.0001 }),
      num('gamma', 'Gamma Correction', 0.01, 9.99, 1, { step: 0.01, curve: true }),
    ],
    d: () => ({ ev: 0, off: 0, gamma: 1 }),
    glsl: LUT3,
    lut: v => same(x => Math.pow(Math.max(0, Math.pow(x, 2.2) * 2 ** v.ev + v.off), 1 / 2.2 / v.gamma)),
  },
  {
    k: 'vibrance',
    name: 'Vibrance',
    params: [num('vib', 'Vibrance', -100, 100, 0), num('sat', 'Saturation', -100, 100, 0)],
    d: () => ({ vib: 0, sat: 0 }),
    glsl:
      lm +
      `uniform float vib,sat; vec3 A(vec3 c){ float x=max(c.r,max(c.g,c.b)),n=min(c.r,min(c.g,c.b)),s=x>0.?(x-n)/x:0.,l=LL(c); float skin=smoothstep(0.,.25,c.r-c.b)*smoothstep(0.,.1,c.r-c.g)*step(c.b,c.g+.05); float k=vib>=0.?vib*(1.-s)*(1.-s)*(1.-.55*skin)*1.6:vib*(1.-.35*s); c=l+(c-l)*(1.+k); l=LL(c); c=l+(c-l)*(1.+(sat>0.?sat*1.4:sat)); return clamp(c,0.,1.); }`,
    uni: v => ({ vib: v.vib / 100, sat: v.sat / 100 }),
  },
  {
    k: 'huesat',
    name: 'Hue/Saturation',
    d: () => HS([0, 0, 0]),
    glsl: `uniform float hs[21]; uniform vec3 colz; uniform float con; float tri(float h,float c){ float d=abs(mod(h-c+180.,360.)-180.); return clamp((45.-d)/30.,0.,1.); }
vec3 A(vec3 c){ vec3 q=rgb2hsl(c); float L; if(con>.5){ L=dot(c,vec3(.3,.59,.11)); L=colz.z>0.?mix(L,1.,colz.z):L*(1.+colz.z); return clamp(hsl2rgb(vec3(colz.x/360.,colz.y,L)),0.,1.); }
 float h=q.x*360.; vec3 m=vec3(hs[0],hs[1],hs[2]); float ch=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)); float g=smoothstep(0.,.04,ch);
 for(int i=0;i<6;i++){ float w=tri(h,float(i)*60.)*g; m+=w*vec3(hs[3+i*3],hs[4+i*3],hs[5+i*3]); }
 h=fract((h+m.x)/360.+1.); float s=m.y/100.; q.y=s>=0.?(s>=1.?step(.001,q.y):min(1.,q.y/(1.-s*.999))):q.y*(1.+s); vec3 r=hsl2rgb(vec3(h,clamp(q.y,0.,1.),q.z)); float l=clamp(m.z/100.,-1.,1.); return clamp(l>0.?mix(r,vec3(1),l):r*(1.+l),0.,1.); }`,
    uni: v => ({ hs: [...v.master, ...flat(v, RANGES, 3)], colz: [v.col[0], v.col[1] / 100, v.col[2] / 100], con: v.colorize }),
    presets: [
      ['Default', {}],
      ['Cyanotype', HS([0, 0, 0], {}, [215, 25, 0])],
      ['Sepia', HS([0, 0, 0], {}, [35, 25, 0])],
      ['Increase Saturation', HS([0, 15, 0])],
      ['Increase Saturation More', HS([0, 30, 0])],
      ['Old Style', HS([0, -40, 5])],
      ['Red Boost', HS([0, 0, 0], { reds: [0, 30, 0] })],
      ['Yellow Boost', HS([0, 0, 0], { yellows: [0, 35, 0] })],
    ],
  },
  {
    k: 'balance',
    name: 'Color Balance',
    d: () => ({ sh: [0, 0, 0], mid: [0, 0, 0], hi: [0, 0, 0], keep: true }),
    glsl:
      lm +
      `uniform vec3 sh,md,hg; uniform float keep; vec3 A(vec3 c){ float l=LL(c); vec3 r=c; float a=.25,b=.333,k=.7; float ws=clamp((l-b)/-a+.5,0.,1.)*k,wh=clamp((l+b-1.)/a+.5,0.,1.)*k,wm=clamp((l-b)/a+.5,0.,1.)*clamp((l+b-1.)/-a+.5,0.,1.)*k; r=clamp(c+sh*ws+md*wm+hg*wh,0.,1.); return keep>.5?clamp(kl(r,l),0.,1.):r; }`,
    uni: v => ({
      sh: v.sh.map((x: number) => x / 100),
      md: v.mid.map((x: number) => x / 100),
      hg: v.hi.map((x: number) => x / 100),
      keep: v.keep,
    }),
  },
  {
    k: 'bw',
    name: 'Black & White',
    params: [
      num('r', 'Reds', -200, 300, 40, { unit: '%' }),
      num('y', 'Yellows', -200, 300, 60, { unit: '%' }),
      num('g', 'Greens', -200, 300, 40, { unit: '%' }),
      num('c', 'Cyans', -200, 300, 60, { unit: '%' }),
      num('b', 'Blues', -200, 300, 20, { unit: '%' }),
      num('m', 'Magentas', -200, 300, 80, { unit: '%' }),
      yes('tint', 'Tint'),
      color('tc', 'Tint color', [0.88, 0.83, 0.7]),
    ],
    d: () => ({ r: 40, y: 60, g: 40, c: 60, b: 20, m: 80, tint: false, tc: [0.88, 0.83, 0.7] }),
    glsl:
      lm +
      `uniform float bw[6]; uniform vec3 tc; uniform float tint; vec3 A(vec3 c){ float x=max(c.r,max(c.g,c.b)),n=min(c.r,min(c.g,c.b)),m=c.r+c.g+c.b-x-n; float p=c.r==x?bw[0]:c.g==x?bw[2]:bw[4]; float s=c.b==n?bw[1]:c.r==n?bw[3]:bw[5]; float g=clamp(n+(x-m)*p+(m-n)*s,0.,1.); return tint>.5?clamp(kl(tc,g),0.,1.):vec3(g); }`,
    uni: v => ({ bw: [v.r, v.y, v.g, v.c, v.b, v.m].map(x => x / 100), tc: v.tc, tint: v.tint }),
    presets: [
      ['Default', {}],
      ['Blue Filter', { r: 0, y: 0, g: 0, c: 110, b: 110, m: 110 }],
      ['Darker', { r: 25, y: 45, g: 25, c: 45, b: 5, m: 65 }],
      ['Green Filter', { r: 10, y: 110, g: 110, c: 110, b: 0, m: 0 }],
      ['High Contrast Red Filter', { r: 120, y: 120, g: -10, c: -50, b: -50, m: 120 }],
      ['Infrared', { r: -40, y: 235, g: 144, c: -68, b: -3, m: -107 }],
      ['Lighter', { r: 60, y: 80, g: 60, c: 80, b: 40, m: 100 }],
      ['Maximum Black', { r: 0, y: 0, g: 0, c: 0, b: 0, m: 0 }],
      ['Maximum White', { r: 100, y: 100, g: 100, c: 100, b: 100, m: 100 }],
      ['Neutral Density', { r: 128, y: 128, g: 100, c: 100, b: 128, m: 100 }],
      ['Red Filter', { r: 120, y: 110, g: -10, c: -50, b: 0, m: 120 }],
      ['Yellow Filter', { r: 120, y: 110, g: 40, c: -30, b: 0, m: 70 }],
    ],
  },
  {
    k: 'photofilter',
    name: 'Photo Filter',
    params: [
      color('c', 'Color', [0.925, 0.541, 0]),
      num('den', 'Density', 1, 100, 25, { unit: '%' }),
      yes('keep', 'Preserve Luminosity', true),
    ],
    d: () => ({ c: [0.925, 0.541, 0], den: 25, keep: true }),
    glsl:
      lm + `uniform vec3 pf; uniform float den,keep; vec3 A(vec3 c){ vec3 r=mix(c,c*pf,den); return keep>.5?clamp(kl(r,LL(c)),0.,1.):r; }`,
    uni: v => ({ pf: v.c, den: v.den / 100, keep: v.keep }),
    presets: [
      ['Warming (85)', { c: [0.925, 0.541, 0] }],
      ['Warming (81)', { c: [0.92, 0.694, 0.075] }],
      ['Cooling (80)', { c: [0, 0.427, 1] }],
      ['Cooling (82)', { c: [0, 0.71, 1] }],
      ['Red', { c: [0.92, 0.1, 0.1] }],
      ['Orange', { c: [0.955, 0.518, 0.09] }],
      ['Yellow', { c: [0.976, 0.89, 0.11] }],
      ['Green', { c: [0.1, 0.79, 0.1] }],
      ['Cyan', { c: [0.114, 0.796, 0.918] }],
      ['Blue', { c: [0.114, 0.208, 0.918] }],
      ['Violet', { c: [0.608, 0.114, 0.918] }],
      ['Magenta', { c: [0.89, 0.094, 0.89] }],
      ['Sepia', { c: [0.675, 0.478, 0.2] }],
      ['Underwater', { c: [0, 0.76, 0.69] }],
    ].map(([n, v]) => [n as string, { den: 25, keep: true, ...(v as object) }]),
  },
  {
    k: 'mixer',
    name: 'Channel Mixer',
    d: () => ({ r: [100, 0, 0, 0], g: [0, 100, 0, 0], b: [0, 0, 100, 0], mono: false, gray: [40, 40, 20, 0] }),
    glsl: `uniform vec4 mr,mg,mb; vec3 A(vec3 c){ vec4 q=vec4(c,1.); return clamp(vec3(dot(q,mr),dot(q,mg),dot(q,mb)),0.,1.); }`,
    uni: v => {
      const f = (a: number[]) => a.map(x => x / 100)
      return v.mono ? { mr: f(v.gray), mg: f(v.gray), mb: f(v.gray) } : { mr: f(v.r), mg: f(v.g), mb: f(v.b) }
    },
    presets: [
      ['Default', {}],
      ['Black & White Infrared', { mono: true, gray: [-70, 200, -30, 0] }],
      ['Black & White with Blue Filter', { mono: true, gray: [0, 0, 100, 0] }],
      ['Black & White with Green Filter', { mono: true, gray: [0, 100, 0, 0] }],
      ['Black & White with Orange Filter', { mono: true, gray: [50, 50, 0, 0] }],
      ['Black & White with Red Filter', { mono: true, gray: [100, 0, 0, 0] }],
      ['Black & White with Yellow Filter', { mono: true, gray: [34, 66, 0, 0] }],
      ['Swap Red and Blue', { r: [0, 0, 100, 0], b: [100, 0, 0, 0] }],
    ],
  },
  {
    k: 'lookup',
    name: 'Color Lookup',
    d: () => ({ look: LOOKS[0]?.id ?? '', amt: 100 }),
    cube: v => cubeOf(v),
    uni: v => ({ amt: (v.amt ?? 100) / 100 }),
    glsl: `uniform sampler2D cube; uniform float cn,amt; vec3 cf(vec3 q){ return texelFetch(cube,ivec2(int(q.r+q.b*cn),int(q.g)),0).rgb; }
vec3 A(vec3 c){ vec3 p=c*(cn-1.),a=min(floor(p),vec3(cn-2.)),f=p-a,d=a+1.; vec3 r=mix(mix(mix(cf(a),cf(vec3(d.r,a.gb)),f.r),mix(cf(vec3(a.r,d.g,a.b)),cf(vec3(d.rg,a.b)),f.r),f.g),mix(mix(cf(vec3(a.rg,d.b)),cf(vec3(d.r,a.g,d.b)),f.r),mix(cf(vec3(a.r,d.gb)),cf(d),f.r),f.g),f.b); return mix(c,r,amt); }`,
  },
  { k: 'invert', name: 'Invert', params: [], d: () => ({}), glsl: `vec3 A(vec3 c){ return 1.-c; }` },
  {
    k: 'posterize',
    name: 'Posterize',
    params: [num('n', 'Levels', 2, 255, 4, { curve: true })],
    d: () => ({ n: 4 }),
    glsl: LUT3,
    lut: v => same(x => Math.min(v.n - 1, Math.floor(x * v.n)) / (v.n - 1)),
  },
  {
    k: 'threshold',
    name: 'Threshold',
    params: [num('t', 'Threshold Level', 1, 255, 128)],
    d: () => ({ t: 128 }),
    glsl: lm + `uniform float th; vec3 A(vec3 c){ return vec3(step(th,LL(c)+.001)); }`,
    uni: v => ({ th: v.t / 255 }),
  },
  {
    k: 'gradmap',
    name: 'Gradient Map',
    d: () => ({
      grad: {
        stops: [
          { at: 0, c: [0, 0, 0] },
          { at: 1, c: [1, 1, 1] },
        ],
        alpha: [
          { at: 0, a: 1 },
          { at: 1, a: 1 },
        ],
      },
      rev: false,
    }),
    glsl: lm + `uniform sampler2D lut; vec3 A(vec3 c){ return texelFetch(lut,ivec2(int(clamp(LL(c),0.,1.)*255.+.5),0),0).rgb; }`,
    lut: v => gradLut(v.grad as Gradient, v.rev, 256),
  },
  {
    k: 'selective',
    name: 'Selective Color',
    d: () => ({ ...Object.fromEntries(SELRANGES.map(k => [k, [0, 0, 0, 0]])), abs: false }),
    glsl: `uniform float sc[36]; uniform float ab; vec3 A(vec3 c){ float x=max(c.r,max(c.g,c.b)),n=min(c.r,min(c.g,c.b)),m=c.r+c.g+c.b-x-n; float w[9]; for(int i=0;i<9;i++) w[i]=0.; float p=x-m,s=m-n;
 if(c.r==x) w[0]=p; else if(c.g==x) w[2]=p; else w[4]=p; if(c.b==n) w[1]=s; else if(c.r==n) w[3]=s; else w[5]=s; w[6]=max(0.,2.*n-1.); w[8]=max(0.,1.-2.*x); w[7]=1.-(abs(x-.5)+abs(n-.5)); vec3 d=vec3(0);
 for(int i=0;i<9;i++){ vec3 q=vec3(sc[i*4],sc[i*4+1],sc[i*4+2]); float k=sc[i*4+3]; vec3 t=-(q+k+q*k); t=ab>.5?t:t*(1.-c); d+=clamp(t,-c,1.-c)*w[i]; } return clamp(c+d,0.,1.); }`,
    uni: v => ({ sc: flat(v, SELRANGES, 4).map(x => x / 100), ab: v.abs }),
  },
]
export const adjDef = (k: AdjustKind) => ADJUST.find(a => a.k === k)!
export const mkAdjust = (k: AdjustKind, v: Record<string, any> = {}): Adjust => ({ k, v: { ...adjDef(k).d(), ...v } })
const N = 24,
  cubes = new Map<string, { n: number; px: Uint8Array }>()
/** A look as a cube of colors laid out flat. Files with their own cube carry it along in the settings. */
function cubeOf(v: any): { n: number; px: Uint8Array } {
  if (v.cube) return v.cube
  let c = cubes.get(v.look)
  if (c) return c
  const f = LOOKS.find(l => l.id === v.look)?.f ?? ((r: number, g: number, b: number): RGB => [r, g, b]),
    px = new Uint8Array(N * N * N * 4)
  for (let b = 0; b < N; b++)
    for (let g = 0; g < N; g++)
      for (let r = 0; r < N; r++) {
        const q = f(r / (N - 1), g / (N - 1), b / (N - 1)),
          i = (g * N * N + b * N + r) * 4
        for (let k = 0; k < 3; k++) px[i + k] = Math.round(Math.max(0, Math.min(1, q[k])) * 255)
        px[i + 3] = 255
      }
  cubes.set(v.look, (c = { n: N, px }))
  return c
}
/** Read a .cube color table. */
export function readCube(t: string): { n: number; px: Uint8Array } | null {
  const n = +(t.match(/LUT_3D_SIZE\s+(\d+)/)?.[1] ?? 0)
  if (n < 2 || n > 65) return null
  const px = new Uint8Array(n * n * n * 4)
  let i = 0
  for (const l of t.split('\n')) {
    const m = l.trim().match(/^([\d.eE+-]+)\s+([\d.eE+-]+)\s+([\d.eE+-]+)$/)
    if (!m || i >= n * n * n) continue
    const r = i % n,
      g = Math.floor(i / n) % n,
      b = Math.floor(i / n / n),
      o = (g * n * n + b * n + r) * 4
    for (let k = 0; k < 3; k++) px[o + k] = Math.round(Math.max(0, Math.min(1, +m[k + 1])) * 255)
    px[o + 3] = 255
    i++
  }
  return i === n * n * n ? { n, px } : null
}
