import type { RT, Tex } from '../../engine/gl'
import { angle, num, pick, type FilterDef } from './kit'
import { smear } from './blur'
import { def, dir, LIB, type Work } from './tools'

const CROSS = (k: number, edge = false) =>
  `${LIB} void main(){ vec2 e=1./res; vec4 c=textureLod(tex,uv,0.); vec3 q=un(c).rgb,m=vec3(0); float w=0.,lo=9.,hi=-9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) if(x!=0||y!=0){ vec4 z=un(textureLod(tex,uv+vec2(x,y)*e,0.)); float g=(x==0||y==0?2.:1.)*step(.01,z.a); m+=z.rgb*g; w+=g; if(z.a>.01){ float l=lum(z.rgb); lo=min(lo,l); hi=max(hi,l); } } if(w<1.){ o=c; return; } vec3 d=(q-m/w)*${k.toFixed(2)}; ${edge ? 'd*=smoothstep(.10,.30,hi-lo);' : ''} o=vec4(clamp(q+d,0.,1.)*c.a,c.a); }`
/** Adds back what a blur took away. `th` leaves out small differences, `lim` holds back halos (0 to 1). */
const UNSHARP = `${LIB} uniform sampler2D b; uniform float k,th; void main(){ vec4 c=textureLod(tex,uv,0.),z=textureLod(b,uv,0.); vec3 q=un(c).rgb,d=q-un(z).rgb; if(z.a<.004) d=vec3(0); d*=smoothstep(th*.8,th*1.2+.0005,max(abs(d.r),max(abs(d.g),abs(d.b)))); o=vec4(clamp(q+d*k,0.,1.)*c.a,c.a); }`

/** The largest or smallest value within `r` pixels. Works up from a small brush to a big one, so any size stays quick. */
function spread(t: Work, src: RT, r: number, most: boolean, round: boolean, hdr = src.hdr): RT {
  const m = most ? 'max' : 'min',
    start = 'textureLod(tex,uv,0.)'
  let cur: Tex = src
  const step = (f: string, u: Record<string, any>) => {
    const n = t.p(cur, f, u, { hdr })
    if (cur !== src) t.drop(cur)
    cur = n
  }
  if (!round) {
    const F = `uniform vec2 d; uniform float n; void main(){ vec4 a=${start}; for(int i=1;i<=24;i++){ if(float(i)>n) break; vec2 e=d*float(i); a=${m}(a,${m}(textureLod(tex,uv+e,0.),textureLod(tex,uv-e,0.))); } o=a; }`
    for (const ax of [
      [1, 0],
      [0, 1],
    ]) {
      let done = 0
      while (done < r) {
        const left = r - done,
          st = Math.max(1, done * 2 + 1 > left ? Math.min(done * 2 + 1, Math.max(1, Math.ceil(left))) : done * 2 + 1),
          n = Math.min(24, Math.max(1, Math.floor(left / st))),
          s = Math.min(st, left / n)
        step(F, { d: [(ax[0] * s) / src.w, (ax[1] * s) / src.h], n })
        done += n * s
      }
    }
  } else {
    // a disc of discs: each round adds a ring of the size reached so far
    const F = `const float GA=2.39996323; uniform float r; void main(){ vec4 a=${start}; for(int i=0;i<60;i++){ float x=float(i),g=x<24.?x*2.*PI/24.:x*GA,l=x<24.?r:r*sqrt((x-23.5)/36.); a=${m}(a,textureLod(tex,uv+vec2(cos(g),sin(g))*l/res,0.)); } o=a; }`
    const steps: number[] = []
    let left = r
    while (left > 4) {
      const a = left * 0.78
      steps.unshift(a)
      left -= a
    }
    if (left > 0.05) steps.unshift(left)
    for (const a of steps) step(F, { r: a })
  }
  return cur === src ? t.p(src, `void main(){ o=${start}; }`, {}, { hdr }) : (cur as RT)
}

export const SHARPEN: FilterDef[] = [
  def('sharpen', 'Sharpen', 'Sharpen', [], (t, _p, src) => t.out(src, CROSS(0.7)), { also: 'crisp detail' }),
  def('sharpenmore', 'Sharpen More', 'Sharpen', [], (t, _p, src) => t.out(src, CROSS(1.9)), { also: 'crisp detail' }),
  def('sharpenedges', 'Sharpen Edges', 'Sharpen', [], (t, _p, src) => t.out(src, CROSS(1.4, true)), { also: 'crisp outline' }),
  def(
    'smartsharpen',
    'Smart Sharpen',
    'Sharpen',
    [
      num('a', 'Amount', 1, 500, 150, { step: 1, unit: '%', curve: true }),
      num('r', 'Radius', 0.1, 64, 1.4, { step: 0.1, unit: 'px', curve: true }),
      num('nr', 'Reduce Noise', 0, 100, 10, { unit: '%' }),
      pick('md', 'Remove', 'lens', ['gauss', 'Gaussian Blur'], ['lens', 'Lens Blur'], ['motion', 'Motion Blur']),
      angle('an', 'Angle', 0),
    ],
    (t, p, src) => {
      // guesses the sharp picture by blurring the guess and correcting it, twice, without going far past the values around
      const K = (i: Tex) =>
        p.md === 'gauss'
          ? t.blur(i, p.r)
          : p.md === 'motion'
            ? smear(t, i, dir(p.an, p.r * 2.2), true)
            : t.p(
                i,
                `const float GA=2.39996323; uniform float r; void main(){ vec4 a=textureLod(tex,uv,0.); for(int i=0;i<40;i++){ float x=float(i); a+=textureLod(tex,uv+vec2(cos(x*GA),sin(x*GA))*sqrt((x+.5)/40.)*r/res,0.); } o=a/41.; }`,
                { r: Math.max(0.5, p.r * 1.3) },
                { hdr: true },
              )
      const F = `${LIB} uniform sampler2D og,b; uniform float k,nz,lim; void main(){ vec4 x=textureLod(tex,uv,0.),y=textureLod(og,uv,0.),z=textureLod(b,uv,0.); vec3 d=y.rgb-z.rgb; float e=max(abs(d.r),max(abs(d.g),abs(d.b))); d*=nz>0.?smoothstep(nz*.25,nz,e):1.; vec3 lo=vec3(9),hi=vec3(-9); for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec3 g=textureLod(og,uv+vec2(i,j)/res,0.).rgb; lo=min(lo,g); hi=max(hi,g); } vec3 m=(hi-lo)*lim+.012*lim; vec3 r=x.rgb+d*k; r=mix(r,clamp(r,lo-m,hi+m),.85); o=vec4(clamp(r,0.,y.a),y.a); }`
      const a = p.a / 100,
        nz = (p.nr / 100) * 0.07,
        lim = 0.25 + a * 0.22,
        b1 = K(src),
        x1 = t.p(src, F, { og: src, b: b1, k: a * 0.75, nz, lim }, { hdr: true }),
        b2 = K(x1)
      t.drop(b1)
      return t.out(x1, F, { og: src, b: b2, k: a * 0.55, nz, lim })
    },
    { also: 'deblur crisp detail focus' },
  ),
  def(
    'unsharp',
    'Unsharp Mask',
    'Sharpen',
    [
      num('a', 'Amount', 1, 500, 100, { step: 1, unit: '%', curve: true }),
      num('r', 'Radius', 0.1, 1000, 1.5, { step: 0.1, unit: 'px', curve: true }),
      num('t', 'Threshold', 0, 255, 0, { step: 1 }),
    ],
    (t, p, src) => {
      const s = t.p(src, `void main(){ o=textureLod(tex,uv,0.); }`, {}, { hdr: true }),
        b = t.blur(s, p.r)
      t.drop(s)
      return t.out(src, UNSHARP, { b, k: p.a / 100, th: p.t / 255 })
    },
    { also: 'crisp detail local contrast' },
  ),
]

export const OTHER: FilterDef[] = [
  def(
    'custom',
    'Custom',
    'Other',
    [
      ...['Top Left', 'Top', 'Top Right', 'Left', 'Middle', 'Right', 'Bottom Left', 'Bottom', 'Bottom Right'].map((n, i) =>
        num('k' + i, n, -99, 99, [0, -1, 0, -1, 5, -1, 0, -1, 0][i], { step: 1 }),
      ),
      num('sc', 'Scale', 1, 999, 1, { step: 1, curve: true }),
      num('of', 'Offset', -255, 255, 0, { step: 1 }),
    ],
    (t, p, src) =>
      t.out(
        src,
        `${LIB} uniform mat3 k; uniform float sc,of; void main(){ vec4 c=textureLod(tex,uv,0.); vec3 a=vec3(0); for(int y=0;y<3;y++) for(int x=0;x<3;x++){ vec4 q=un(textureLod(tex,uv+vec2(x-1,y-1)/res,0.)); a+=mix(un(c).rgb,q.rgb,step(.004,q.a))*k[y][x]; } o=vec4(clamp(a/sc+of,0.,1.)*c.a,c.a); }`,
        { k: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => p['k' + i]), sc: p.sc || 1, of: p.of / 255 },
      ),
    { also: 'kernel matrix convolution' },
  ),
  def(
    'highpass',
    'High Pass',
    'Other',
    [num('r', 'Radius', 0.1, 1000, 10, { step: 0.1, unit: 'px', curve: true })],
    (t, p, src) => {
      const s = t.p(src, `void main(){ o=textureLod(tex,uv,0.); }`, {}, { hdr: true }),
        b = t.blur(s, p.r)
      t.drop(s)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; void main(){ vec4 c=textureLod(tex,uv,0.); vec4 z=textureLod(b,uv,0.); o=vec4(clamp(un(c).rgb-(z.a>.004?z.rgb/z.a:vec3(0))+.5,0.,1.)*c.a,c.a); }`,
        { b },
      )
    },
    { also: 'detail sharpen' },
  ),
  def(
    'maximum',
    'Maximum',
    'Other',
    [
      num('r', 'Radius', 1, 500, 3, { step: 1, unit: 'px', curve: true }),
      pick('sh', 'Preserve', 'square', ['square', 'Squareness'], ['round', 'Roundness']),
    ],
    (t, p, src) => spread(t, src, p.r, true, p.sh === 'round'),
    { grow: p => Math.ceil(p.r) + 1, also: 'dilate grow lighter spread' },
  ),
  def(
    'minimum',
    'Minimum',
    'Other',
    [
      num('r', 'Radius', 1, 500, 3, { step: 1, unit: 'px', curve: true }),
      pick('sh', 'Preserve', 'square', ['square', 'Squareness'], ['round', 'Roundness']),
    ],
    (t, p, src) => {
      // the darkest color around, while clear parts don't count as black
      const a = t.p(
          src,
          `${LIB} void main(){ vec4 c=textureLod(tex,uv,0.); o=vec4(mix(vec3(1),un(c).rgb,smoothstep(.03,.25,c.a)),c.a); }`,
          {},
          { hdr: src.hdr },
        ),
        m = spread(t, a, p.r, false, p.sh === 'round')
      return t.out(m, `uniform sampler2D og; void main(){ float a=textureLod(og,uv,0.).a; o=vec4(textureLod(tex,uv,0.).rgb*a,a); }`, {
        og: src,
      })
    },
    { also: 'erode shrink darker choke' },
  ),
  def(
    'offset',
    'Offset',
    'Other',
    [
      num('h', 'Horizontal', -4000, 4000, 100, { step: 1, unit: 'px' }),
      num('v', 'Vertical', -4000, 4000, 100, { step: 1, unit: 'px' }),
      pick('edge', 'Undefined Areas', 'wrap', ['wrap', 'Wrap Around'], ['repeat', 'Repeat Edge Pixels'], ['clear', 'Leave Clear']),
    ],
    (t, p, src) =>
      t.out(
        src,
        `uniform vec2 k; uniform float e; void main(){ ivec2 n=ivec2(res),p=ivec2(floor(uv*res))-ivec2(k); if(e<.5) p=((p%n)+n)%n; else if(e>1.5&&(p.x<0||p.y<0||p.x>=n.x||p.y>=n.y)){ o=vec4(0); return; } o=texelFetch(tex,clamp(p,ivec2(0),n-1),0); }`,
        { k: [Math.round(p.h), Math.round(p.v)], e: { wrap: 0, repeat: 1, clear: 2 }[p.edge as string] ?? 0 },
      ),
    { also: 'shift move tile seamless' },
  ),
]
