import type { RT, Tex, Uni } from '../../engine/gl'
import { angle, num, pick, point, yes, type FCtx, type FilterDef } from './kit'
import { clamp, def, dir, LIB, rad, side, spot, type Work } from './tools'

const THREE = (n: number) =>
  `void main(){ vec2 e=${n.toFixed(2)}/res; vec4 a=vec4(0); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) a+=textureLod(tex,uv+vec2(x,y)*e,0.)*(x==0&&y==0?4.:x==0||y==0?2.:1.); o=a/16.; }`
const BOX = `uniform vec2 d; uniform float r;
void main(){ vec4 a=textureLod(tex,uv,0.); float w=1.; for(int i=0;i<32;i++){ float k=float(i)*2.+1.,x=clamp(r-k+1.,0.,1.),y=clamp(r-k,0.,1.),g=x+y; if(g<=0.) break; vec2 e=d*(k+y/g); a+=(textureLod(tex,uv+e,0.)+textureLod(tex,uv-e,0.))*g; w+=2.*g; } o=a/w; }`
/** Plain average over a square, any size. */
function box(t: Work, i: Tex, r: number, hdr = false): RT {
  let f = 1
  while (r / f > 60) f *= 2
  const s = f > 1 ? t.small(i, f, true) : i,
    a = t.p(s, BOX, { d: [1 / s.w, 0], r: r / f }, { hdr: true }),
    b = t.p(a, BOX, { d: [0, 1 / s.h], r: r / f }, { hdr: f > 1 || hdr })
  if (s !== i) t.drop(s)
  t.drop(a)
  return f > 1 ? t.up(b, hdr) : b
}
const LINE = `uniform vec2 d; uniform float n; void main(){ vec4 a=vec4(0); for(int i=0;i<64;i++){ if(float(i)>=n) break; a+=textureLod(tex,uv+d*((float(i)+.5)/n-.5),0.); } o=a/n; }`
/** Even smear along a line of `v` pixels. Long ones are a short smear first and then a wide comb, so no steps show. */
export function smear(t: Work, i: Tex, v: number[], hdr?: boolean): RT {
  const L = Math.hypot(v[0], v[1]),
    d = [v[0] / i.w, v[1] / i.h],
    o = { hdr: hdr ?? (i as RT).hdr }
  if (L <= 64) return t.p(i, LINE, { d, n: Math.max(1, Math.ceil(L)) }, o)
  const a = t.p(i, LINE, { d: d.map(x => x / 64), n: clamp(Math.ceil(L / 64), 1, 64) }, { hdr: true }),
    b = t.p(a, LINE, { d, n: 64 }, o)
  t.drop(a)
  return b
}

// ---- lens blur: light is added up the way a lens does it, so bright spots turn into discs
/** Light brighter than white turns white slowly, keeping its color as long as it can. */
const TAME = `vec3 tame(vec3 c){ float m=max(c.r,max(c.g,c.b)); return m>1.?mix(c/m,vec3(1),1.-exp((1.-m)*.45)):c; }
`
const OPEN = `${LIB} uniform float hi,thr; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=lin(q.rgb); float l=lum(q.rgb); c*=1.+hi*16.*pow(smoothstep(thr-.1,1.03,l),2.); o=vec4(c*q.a,q.a); }`
const LENS = `${LIB} uniform float r,n,cv,ro;
void main(){ vec4 a=vec4(0); float w=0.; for(int i=0;i<60;i++){ float x=float(i),l=sqrt((x+.5)/60.),g=x*GA; float k=2.*PI/n,q=mod(g,k)-k*.5,m=mix(cos(k*.5)/cos(q),1.,cv); a+=textureLod(tex,uv+vec2(cos(g+ro),sin(g+ro))*l*r*m/res,0.)*m*m; w+=m*m; } o=a/w; }`
const SHUT = `${LIB}${TAME} uniform float nz,gs,mono; uniform vec2 sd; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=gam(tame(q.rgb)); vec2 d=floor(uv*res+org)+sd; if(nz>0.){ vec3 h=h23(d); if(mono>.5) h=vec3(h.x); if(gs>.5){ vec3 g=mono>.5?vec3(h23(d+317.).x):h23(d+317.); h=.5+.22*sqrt(-2.*log(max(h,1e-4)))*cos(6.2831853*g); } c+=(h-.5)*nz; } o=vec4(clamp(c,0.,1.)*min(q.a,1.),min(q.a,1.)); }`

/** Keeps edges: only pixels of a similar color join in. */
const NEAR = `${LIB} uniform float r,tr,hard,ph; void main(){ vec4 c0=textureLod(tex,uv,0.); vec3 q=un(c0).rgb; vec3 a=q*.02,w=vec3(.02); for(int i=0;i<48;i++){ float x=float(i),l=sqrt((x+.5)/48.)*r; vec4 s0=un(textureLod(tex,uv+vec2(cos(x*GA+ph),sin(x*GA+ph))*l/res,0.)); vec3 e=abs(s0.rgb-q),g=hard>.5?vec3(1.-smoothstep(tr*.8,tr*1.2,max(e.r,max(e.g,e.b)))):max(vec3(0),1.-e/(2.5*tr)); g*=s0.a; a+=s0.rgb*g; w+=g; } o=vec4(a/w*c0.a,c0.a); }`
export function similar(t: Work, i: Tex, r: number, tr: number, hard = false, hdr = (i as RT).hdr): RT {
  let cur = i
  for (const [k, ph] of [
    [1, 0],
    [0.42, 1.3],
    [0.17, 2.9],
  ]) {
    if (r * k < 0.5 && cur !== i) break
    const n = t.p(cur, NEAR, { r: Math.max(0.6, r * k), tr: Math.max(0.002, tr), hard, ph }, { hdr })
    if (cur !== i) t.drop(cur)
    cur = n
  }
  return cur as RT
}

// ---- the blur gallery: how much each spot is blurred comes from a formula, `amt`, in pixels of radius
function gallery(t: Work, src: RT, amt: string, u: Record<string, Uni>, max: number, light: number, shape = 'return v;'): RT {
  const f = max > 110 ? 4 : max > 44 ? 2 : 1,
    F = `${LIB}${TAME} uniform float R,fs; ${amt} vec2 shape(vec2 v,vec2 p){ ${shape} }`
  let cur = t.p(src, OPEN, { hi: light, thr: 0.8 }, { hdr: true })
  if (f > 1) {
    const n = t.small(cur, f)
    t.drop(cur)
    cur = n
  }
  // wide first, then two finer ones to fill the gaps
  for (const [k, ph] of [
    [0.98, 0],
    [0.2, 1.1],
    [0.045, 2.3],
  ]) {
    if (k * max < 0.4) break
    const n = t.p(
      cur,
      `${F} uniform float ph; void main(){ vec2 p=uv*res*fs; float r=amt(p)*R; vec4 c=textureLod(tex,uv,0.); if(r<.3*fs){ o=c; return; } vec4 a=c*.05; float w=.05; for(int i=0;i<56;i++){ float x=float(i),l=sqrt((x+.5)/56.)*r; vec2 q=p+shape(vec2(cos(x*GA+ph),sin(x*GA+ph))*l,p); float g=clamp((amt(q)*R-l*.8)/fs+1.,0.,1.); a+=textureLod(tex,q/fs/res,0.)*g; w+=g; } o=a/w; }`,
      { ...u, R: k, fs: f, ph },
      { hdr: true },
    )
    t.drop(cur)
    cur = n
  }
  if (f > 1) {
    const n = t.up(cur)
    t.drop(cur)
    cur = n
  }
  return t.out(
    src,
    `${F} uniform sampler2D b; void main(){ vec4 c=textureLod(tex,uv,0.),q=un(textureLod(b,uv,0.)); q=vec4(gam(tame(q.rgb)),1.)*min(q.a,1.); o=mix(c,q,smoothstep(.25,.8+R,amt(uv*res))); }`,
    { ...u, R: f - 1, fs: f, b: cur },
  )
}
const BOKEH = num('light', 'Light Bokeh', 0, 100, 0, { unit: '%' })

/** The spinning blur, `v` in radians for the whole turn. Goes round in two rounds: a fine one and a coarse one. */
const SPIN = (amt: string, uni = '') =>
  `${LIB} uniform vec2 ce; uniform float a,n,k,jit; ${uni} void main(){ vec2 p=uv*res-ce; float g=a*k; ${amt} if(abs(g)<1e-5){ o=textureLod(tex,uv,0.); return; } float j=jit*(h21(gl_FragCoord.xy)-.5); vec4 s0=vec4(0); for(int i=0;i<64;i++){ if(float(i)>=n) break; s0+=textureLod(tex,(rot(g*((float(i)+.5+j)/n-.5))*p+ce)/res,0.); } o=s0/n; }`
const ZOOM = `${LIB} uniform vec2 ce; uniform float a,n,k,jit; void main(){ vec2 p=uv*res-ce; float j=jit*(h21(gl_FragCoord.xy)-.5); vec4 s0=vec4(0); for(int i=0;i<64;i++){ if(float(i)>=n) break; s0+=textureLod(tex,(p*exp(-a*k*((float(i)+.5+j)/n))+ce)/res,0.); } o=s0/n; }`
const reach = (c: FCtx, src: RT, ce: number[]) =>
  Math.max(
    ...[
      [0, 0],
      [src.w, 0],
      [0, src.h],
      [src.w, src.h],
    ].map(q => Math.hypot(q[0] - ce[0], q[1] - ce[1])),
  )

export const BLUR: FilterDef[] = [
  def(
    'average',
    'Average',
    'Blur',
    [],
    (t, _p, src) => {
      // picks up every pixel on the way down to one
      let cur: RT = src
      while (cur.w > 1 || cur.h > 1) {
        const w = Math.max(1, Math.ceil(cur.w / 6)),
          h = Math.max(1, Math.ceil(cur.h / 6)),
          n = t.p(
            cur,
            `uniform vec2 sz; void main(){ vec2 k=sz/res; vec4 a=vec4(0); vec2 b=(uv*res-.5)*k; for(int y=0;y<6;y++) for(int x=0;x<6;x++) a+=textureLod(tex,(b+(vec2(x,y)+.5)*k/6.)/sz,0.); o=a/36.; }`,
            { sz: [cur.w, cur.h] },
            { w, h, hdr: true },
          )
        if (cur !== src) t.drop(cur)
        cur = n
      }
      return t.out(
        src,
        `uniform sampler2D b; void main(){ vec4 c=textureLod(tex,uv,0.); o=vec4(clamp(un(textureLod(b,vec2(.5),0.)).rgb,0.,1.)*c.a,c.a); }`,
        { b: cur },
      )
    },
    { also: 'mean color solid' },
  ),
  def('blur', 'Blur', 'Blur', [], (t, _p, src) => t.out(src, THREE(0.75)), { grow: () => 2, also: 'soften' }),
  def(
    'blurmore',
    'Blur More',
    'Blur',
    [],
    (t, _p, src) => {
      const a = t.p(src, THREE(1.25))
      return t.out(a, THREE(1.6))
    },
    { grow: () => 4, also: 'soften' },
  ),
  def('box', 'Box Blur', 'Blur', [num('r', 'Radius', 1, 2000, 10, { unit: 'px', curve: true })], (t, p, src) => box(t, src, p.r, src.hdr), {
    grow: p => Math.ceil(p.r) + 1,
  }),
  def(
    'gaussian',
    'Gaussian Blur',
    'Blur',
    [num('r', 'Radius', 0.1, 1000, 5, { step: 0.1, unit: 'px', curve: true })],
    (t, p, src) => t.blur(src, p.r),
    { grow: p => Math.ceil(p.r * 2.6) + 1, also: 'soft smooth' },
  ),
  def(
    'lens',
    'Lens Blur',
    'Blur',
    [
      num('r', 'Radius', 0, 150, 15, { unit: 'px', curve: true }),
      num('n', 'Blades', 3, 9, 6, { step: 1 }),
      num('cv', 'Blade Curvature', 0, 100, 20, { unit: '%' }),
      angle('ro', 'Rotation', 0),
      num('hi', 'Highlight Brightness', 0, 100, 25, { unit: '%' }),
      num('thr', 'Highlight Threshold', 0, 255, 215, { step: 1 }),
      num('nz', 'Noise', 0, 100, 0, { unit: '%' }),
      pick('gs', 'Noise Type', 'uniform', ['uniform', 'Uniform'], ['gauss', 'Gaussian']),
      yes('mono', 'Monochromatic Noise', true),
    ],
    (t, p, src) => {
      const f = p.r > 90 ? 4 : p.r > 40 ? 2 : 1,
        u = { n: Math.round(p.n), cv: p.cv / 100, ro: -rad(p.ro) }
      let cur = t.p(src, OPEN, { hi: p.hi / 100, thr: p.thr / 255 }, { hdr: true })
      if (f > 1) {
        const n = t.small(cur, f)
        t.drop(cur)
        cur = n
      }
      for (const k of [0.97, 0.17, 0.04])
        if ((p.r / f) * k > 0.3) {
          const n = t.p(cur, LENS, { ...u, r: (p.r / f) * k }, { hdr: true })
          t.drop(cur)
          cur = n
        }
      if (f > 1) {
        const n = t.up(cur)
        t.drop(cur)
        cur = n
      }
      return t.out(cur, SHUT, { nz: p.nz / 100, gs: p.gs === 'gauss', mono: !!p.mono, sd: [3, 7] })
    },
    { grow: p => Math.ceil(p.r) + 2, also: 'bokeh depth of field iris' },
  ),
  def(
    'motion',
    'Motion Blur',
    'Blur',
    [angle('a', 'Angle', 0), num('d', 'Distance', 1, 2000, 40, { step: 1, unit: 'px', curve: true })],
    (t, p, src) => smear(t, src, dir(p.a, p.d), src.hdr),
    { grow: p => Math.ceil(p.d / 2) + 1, also: 'speed movement direction' },
  ),
  def(
    'radial',
    'Radial Blur',
    'Blur',
    [
      num('a', 'Amount', 1, 100, 15, { step: 1 }),
      pick('md', 'Blur Method', 'spin', ['spin', 'Spin'], ['zoom', 'Zoom']),
      point('ce', 'Center'),
      pick('q', 'Quality', 'best', ['draft', 'Draft'], ['good', 'Good'], ['best', 'Best']),
    ],
    (t, p, src, c) => {
      const ce = spot(c, p.ce),
        a = p.md === 'spin' ? rad(p.a) : (p.a / 100) * 0.9,
        F = p.md === 'spin' ? SPIN('') : ZOOM
      if (p.q === 'draft') return t.out(src, F, { ce, a, n: 20, k: 1, jit: 1 })
      const N = p.q === 'best' ? 64 : 32,
        m = clamp(Math.ceil((a * reach(c, src, ce)) / N), 1, 64),
        x = t.p(src, F, { ce, a, n: m, k: 1 / N, jit: 0 }, { hdr: true })
      return t.out(x, F, { ce, a, n: N, k: 1, jit: 0 })
    },
    { also: 'spin zoom rotate' },
  ),
  def(
    'smart',
    'Smart Blur',
    'Blur',
    [
      num('r', 'Radius', 0.1, 100, 5, { step: 0.1, unit: 'px', curve: true }),
      num('t', 'Threshold', 0.1, 100, 25, { step: 0.1 }),
      pick('md', 'Mode', 'normal', ['normal', 'Normal'], ['edge', 'Edges Only'], ['over', 'Edges on Top']),
    ],
    (t, p, src) => {
      const b = similar(t, src, p.r, (p.t / 255) * 1.6, true)
      if (p.md === 'normal') return b
      return t.out(
        b,
        `${LIB} uniform float tr,ov; void main(){ vec4 q=un(textureLod(tex,uv,0.)); float e=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec3 g=abs(un(textureLod(tex,uv+vec2(x,y)/res,0.)).rgb-q.rgb); e=max(e,max(g.r,max(g.g,g.b))); } float k=smoothstep(tr*.5,tr*.9,e); o=vec4(ov>.5?mix(q.rgb,vec3(1),k):vec3(k),1.)*q.a; }`,
        { tr: Math.max(0.02, p.t / 255), ov: p.md === 'over' },
      )
    },
    { also: 'keep edges' },
  ),
  def(
    'surface',
    'Surface Blur',
    'Blur',
    [num('r', 'Radius', 1, 100, 5, { step: 1, unit: 'px', curve: true }), num('t', 'Threshold', 2, 255, 15, { step: 1 })],
    (t, p, src) => similar(t, src, p.r, p.t / 255),
    { also: 'keep edges skin smooth bilateral' },
  ),

  def(
    'field',
    'Field Blur',
    'Blur Gallery',
    [
      point('a', 'First Point', [0.5, 0.3]),
      num('ra', 'First Blur', 0, 300, 0, { unit: 'px', curve: true }),
      point('b', 'Second Point', [0.5, 0.8]),
      num('rb', 'Second Blur', 0, 300, 20, { unit: 'px', curve: true }),
      BOKEH,
    ],
    (t, p, src, c) =>
      gallery(
        t,
        src,
        `uniform vec2 pa,pb; uniform float ra,rb; float amt(vec2 p){ vec2 d=pb-pa; float k=clamp(dot(p-pa,d)/max(dot(d,d),1.),0.,1.); return mix(ra,rb,k); }`,
        { pa: spot(c, p.a), pb: spot(c, p.b), ra: p.ra, rb: p.rb },
        Math.max(p.ra, p.rb),
        p.light / 100,
      ),
    { also: 'depth gradient' },
  ),
  def(
    'iris',
    'Iris Blur',
    'Blur Gallery',
    [
      point('ce', 'Center'),
      num('w', 'Width', 2, 200, 70, { unit: '%' }),
      num('h', 'Height', 2, 200, 70, { unit: '%' }),
      angle('a', 'Angle', 0),
      num('rd', 'Roundness', 0, 100, 100, { unit: '%' }),
      num('inn', 'Sharp Part', 0, 100, 45, { unit: '%' }),
      num('r', 'Blur', 0, 300, 20, { unit: 'px', curve: true }),
      BOKEH,
    ],
    (t, p, src, c) =>
      gallery(
        t,
        src,
        `uniform vec2 ce,hw; uniform float a,n,inn,r; float amt(vec2 p){ vec2 q=abs(rot(a)*(p-ce))/hw+1e-5; float d=pow(pow(q.x,n)+pow(q.y,n),1./n); return r*smoothstep(0.,1.,(d-inn)/(1.-inn+.001)); }`,
        {
          ce: spot(c, p.ce),
          hw: [p.w, p.h].map(x => (x / 200) * side(c)),
          a: rad(p.a),
          n: 2 + (1 - p.rd / 100) * 10,
          inn: p.inn / 100,
          r: p.r,
        },
        p.r,
        p.light / 100,
      ),
    { also: 'focus depth of field ellipse' },
  ),
  def(
    'tilt',
    'Tilt-Shift',
    'Blur Gallery',
    [
      point('ce', 'Center'),
      angle('a', 'Angle', 0),
      num('sh', 'Sharp Half Height', 0, 100, 12, { unit: '%' }),
      num('fd', 'Fade Height', 0, 100, 25, { unit: '%' }),
      num('r', 'Blur', 0, 300, 18, { unit: 'px', curve: true }),
      num('dist', 'Distortion', -100, 100, 0, { unit: '%' }),
      BOKEH,
    ],
    (t, p, src, c) =>
      gallery(
        t,
        src,
        `uniform vec2 ce,nv; uniform float sh,fd,r,ds; float amt(vec2 p){ return r*smoothstep(0.,1.,(abs(dot(p-ce,nv))-sh)/max(fd,1.)); }`,
        {
          ce: spot(c, p.ce),
          nv: [Math.sin(rad(p.a)), Math.cos(rad(p.a))],
          sh: (p.sh / 100) * side(c),
          fd: (p.fd / 100) * side(c),
          r: p.r,
          ds: p.dist / 100,
        },
        p.r,
        p.light / 100,
        `vec2 e=p-ce; e/=length(e)+1.; float k=clamp(length(p-ce)/max(res.x,res.y)/fs*2.,0.,1.); vec2 y=vec2(-e.y,e.x); return e*dot(v,e)*(1.+max(ds,0.)*k*.9-max(-ds,0.)*k*.8)+y*dot(v,y)*(1.-max(ds,0.)*k*.8+max(-ds,0.)*k*.9);`,
      ),
    { also: 'miniature toy depth' },
  ),
  def(
    'spin',
    'Spin Blur',
    'Blur Gallery',
    [
      point('ce', 'Center'),
      num('size', 'Size', 2, 200, 60, { unit: '%' }),
      num('a', 'Blur Angle', 0, 360, 15, { unit: '°', curve: true }),
      num('fd', 'Fade', 0, 100, 25, { unit: '%' }),
    ],
    (t, p, src, c) => {
      const ce = spot(c, p.ce),
        R = (p.size / 200) * side(c),
        F = SPIN(`g*=1.-smoothstep(R*(1.-fd),R*(1.+.02),length(p));`, 'uniform float R,fd;'),
        u = { ce, R, fd: p.fd / 100, a: rad(p.a), jit: 0 }
      const x = t.p(src, F, { ...u, n: clamp(Math.ceil((rad(p.a) * R) / 64), 1, 64), k: 1 / 64 }, { hdr: true })
      return t.out(x, F, { ...u, n: 64, k: 1 })
    },
    { also: 'wheel rotate' },
  ),
  def(
    'path',
    'Path Blur',
    'Blur Gallery',
    [
      angle('a', 'Angle', 0),
      num('d', 'Speed', 0, 1000, 60, { unit: 'px', curve: true }),
      num('tp', 'Taper', 0, 100, 0, { unit: '%' }),
      num('bend', 'Bend', -100, 100, 0, { unit: '%' }),
      yes('mid', 'Centered', true),
    ],
    (t, p, src, c) => {
      // walks along the bent direction from each pixel, both ways
      const v = dir(p.a),
        F = `${LIB} uniform vec2 v; uniform float L,tp,bend,n,mid; vec2 way(vec2 u){ return rot(bend*dot(u-.5,v))*v; } void main(){ vec4 a=textureLod(tex,uv,0.); float w=1.; for(int k=0;k<2;k++){ if(k==1&&mid<.5) break; vec2 u=uv; float g=k==0?-1.:1.,st=L/n/(mid<.5?1.:2.); for(int i=1;i<=30;i++){ if(float(i)>n) break; vec2 e=way(u); u+=way(u+e*g*st*.5/res)*g*st/res; float y=1.-tp*float(i)/n; a+=textureLod(tex,u,0.)*y; w+=y; } } o=a/w; }`,
        u = { v, L: p.d, bend: (p.bend / 100) * 2.4, mid: !!p.mid }
      const st = p.d / 30 / (p.mid ? 2 : 1),
        x = st > 1 ? t.p(src, F, { ...u, L: st, tp: 0, n: clamp(Math.ceil(st / 2), 1, 30), mid: true }, { hdr: true }) : src
      return t.out(x, F, { ...u, tp: p.tp / 100, n: 30 })
    },
    { grow: p => Math.ceil(p.mid ? p.d / 2 : p.d) + 1, also: 'motion direction' },
  ),
]
