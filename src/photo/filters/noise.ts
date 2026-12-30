import type { RT, Tex } from '../../engine/gl'
import { num, pick, seed, yes, type FilterDef } from './kit'
import { col, def, LIB, rad, sv, type Work } from './tools'

/** The middle value of up to 49 pixels around each spot, found by halving the range. Small radii look at every pixel, big ones at a spread of them. */
const MEDIAN = `${LIB} uniform float r,ph; void main(){ vec4 c0=textureLod(tex,uv,0.); if(c0.a<=0.){ o=c0; return; } vec3 a[49]; float w[49]; float W=0.; for(int i=0;i<49;i++){ vec2 v; float g=1.; if(r<3.6){ v=vec2(i%7-3,i/7-3); g=step(length(v),r+.6); } else { float x=float(i); v=floor(vec2(cos(x*GA+ph),sin(x*GA+ph))*sqrt(x/48.)*(r+.4)+.5); } vec4 q=un(textureLod(tex,uv+v/res,0.)); a[i]=q.rgb; g*=step(.004,q.a); w[i]=g; W+=g; }
 vec3 lo=vec3(0),hi=vec3(1); for(int k=0;k<9;k++){ vec3 m=(lo+hi)*.5,n=vec3(0); for(int i=0;i<49;i++) n+=step(a[i],m)*w[i]; vec3 u=step(W*.5,n); hi=mix(hi,m,u); lo=mix(m,lo,u); } o=vec4((lo+hi)*.5*c0.a,c0.a); }`
export function median(t: Work, i: Tex, r: number, hdr = (i as RT).hdr): RT {
  if (r < 3.6) return t.p(i, MEDIAN, { r, ph: 0 }, { hdr })
  const a = t.p(i, MEDIAN, { r, ph: 0 }, { hdr }),
    b = t.p(a, MEDIAN, { r: Math.max(2, r * 0.35), ph: 1.7 }, { hdr })
  t.drop(a)
  return b
}
/** Takes noise out: brightness by similar neighbors, color over a wider area. `l` and `co` 0 to 1, `keep` how much fine detail stays. */
export function denoise(t: Work, i: Tex, l: number, co: number, keep: number, hdr = (i as RT).hdr): RT {
  const F = `${LIB} uniform float r,tl,tc,ph,kl,kc; void main(){ vec4 c0=un(textureLod(tex,uv,0.)); vec3 q=ycc(c0.rgb),m=q; float mw=1.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) if(x!=0||y!=0){ vec4 e=un(textureLod(tex,uv+vec2(x,y)/res,0.)); m+=ycc(e.rgb)*e.a*.6; mw+=e.a*.6; } m/=mw; float a=q.x,w=1.; vec2 b=q.yz,wb=vec2(1); for(int i=0;i<40;i++){ float x=float(i),d=sqrt((x+.5)/40.); vec4 e=un(textureLod(tex,uv+vec2(cos(x*GA+ph),sin(x*GA+ph))*d*r/res,0.)); vec3 g=ycc(e.rgb); float dl=g.x-m.x; vec2 dc=g.yz-m.yz; float wl=exp(-dl*dl/(tl*tl)-dot(dc,dc)/(tl*tl*4.)-d*d*1.5)*e.a*kl,wc=exp(-dl*dl/(tc*tc*2.)-dot(dc,dc)/(tc*tc))*e.a*kc; a+=g.x*wl; w+=wl; b+=g.yz*wc; wb+=wc; } o=vec4(clamp(ycr(vec3(a/w,b/wb)),0.,1.)*c0.a,c0.a); }`
  const u = { tl: 0.012 + l * 0.11 * (1 - keep * 0.55), tc: 0.03 + co * 0.16, kl: l > 0, kc: co > 0 }
  const a = t.p(i, F, { ...u, r: 2 + Math.max(l * 5, co * 9), ph: 0 }, { hdr }),
    b = t.p(a, F, { ...u, tl: u.tl * 0.7, r: 1.2 + Math.max(l * 2, co * 3.5), ph: 2.1 }, { hdr })
  t.drop(a)
  return b
}

const cells = (n: number) => Math.max(2, n)
/** Averages of squares of `n` pixels, one pixel each. */
const squares = (t: Work, src: RT, n: number, hdr = true) => {
  const w = Math.ceil(src.w / n),
    h = Math.ceil(src.h / n)
  return t.p(
    src,
    `${LIB} uniform float n; uniform vec2 sz; void main(){ vec2 b=floor(uv*res)*n; vec4 a=vec4(0); float w=0.; for(int y=0;y<8;y++) for(int x=0;x<8;x++){ vec2 p=b+(vec2(x,y)+.5)*n/8.; if(p.x>=sz.x||p.y>=sz.y) continue; a+=textureLod(tex,p/sz,0.); w+=1.; } o=a/max(w,1.); }`,
    { n, sz: [src.w, src.h] },
    { w, h, hdr },
  )
}

export const NOISE: FilterDef[] = [
  def(
    'addnoise',
    'Add Noise',
    'Noise',
    [
      num('a', 'Amount', 0, 400, 12.5, { step: 0.1, unit: '%', curve: true }),
      pick('md', 'Distribution', 'uniform', ['uniform', 'Uniform'], ['gauss', 'Gaussian']),
      yes('mono', 'Monochromatic'),
      seed(),
    ],
    (t, p, src) =>
      t.out(
        src,
        col(
          `vec2 z=floor(d)+sd; vec3 h=h23(z); if(mono>.5) h=vec3(h.x); if(gs>.5){ vec3 g=h23(z+431.); if(mono>.5) g=vec3(g.x); h=sqrt(-2.*log(max(h,1e-4)))*cos(6.2831853*g)*.5; } else h=h*2.-1.; c+=h*a;`,
          'uniform float a,mono,gs; uniform vec2 sd;',
        ),
        { a: p.a / 100, mono: !!p.mono, gs: p.md === 'gauss', sd: sv(p.seed) },
      ),
    { also: 'grain' },
  ),
  def(
    'despeckle',
    'Despeckle',
    'Noise',
    [],
    (t, _p, src) => {
      const m = median(t, src, 1.2)
      return t.out(
        src,
        `${LIB} uniform sampler2D m; void main(){ vec4 c=textureLod(tex,uv,0.),a=textureLod(m,uv,0.); float lo=9.,hi=-9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ float l=lum(textureLod(m,uv+vec2(x,y)*2./res,0.).rgb); lo=min(lo,l); hi=max(hi,l); } o=mix(a,c,smoothstep(.12,.35,hi-lo)); }`,
        { m },
      )
    },
    { also: 'clean spots' },
  ),
  def(
    'dust',
    'Dust & Scratches',
    'Noise',
    [num('r', 'Radius', 1, 100, 4, { step: 1, unit: 'px', curve: true }), num('t', 'Threshold', 0, 255, 0, { step: 1 })],
    (t, p, src) => {
      const m = median(t, src, p.r)
      return p.t > 0
        ? t.out(
            src,
            `${LIB} uniform sampler2D m; uniform float tr; void main(){ vec4 c=textureLod(tex,uv,0.),a=textureLod(m,uv,0.); vec3 e=abs(un(c).rgb-un(a).rgb); o=mix(c,a,smoothstep(tr*.85,tr*1.15+.004,max(e.r,max(e.g,e.b)))); }`,
            { m, tr: p.t / 255 },
          )
        : m
    },
    { also: 'clean spots hair' },
  ),
  def(
    'median',
    'Median',
    'Noise',
    [num('r', 'Radius', 1, 100, 3, { step: 1, unit: 'px', curve: true })],
    (t, p, src) => median(t, src, p.r),
    { also: 'smooth clean' },
  ),
  def(
    'reducenoise',
    'Reduce Noise',
    'Noise',
    [
      num('l', 'Strength', 0, 10, 6),
      num('keep', 'Preserve Details', 0, 100, 60, { unit: '%' }),
      num('co', 'Reduce Color Noise', 0, 100, 45, { unit: '%' }),
      num('sh', 'Sharpen Details', 0, 100, 25, { unit: '%' }),
    ],
    (t, p, src) => {
      const a = p.l || p.co ? denoise(t, src, p.l / 10, p.co / 100, p.keep / 100) : src,
        b = t.blur(a, 1.1)
      return t.out(
        a,
        `${LIB} uniform sampler2D b,og; uniform float sh,kp; void main(){ vec4 c=textureLod(tex,uv,0.),z=textureLod(b,uv,0.),g=textureLod(og,uv,0.); float e=lum(c.rgb-z.rgb),x=lum(g.rgb-c.rgb); c.rgb+=x*kp*smoothstep(.015,.09,abs(e)+abs(x)*.4)+e*sh*1.6*smoothstep(.004,.03,abs(e)); o=vec4(clamp(c.rgb,0.,c.a),c.a); }`,
        { b, og: src, sh: p.sh / 100, kp: (p.keep / 100) * 0.8 },
      )
    },
    { also: 'denoise clean grain iso' },
  ),
]

export const PIXELATE: FilterDef[] = [
  def(
    'colorhalftone',
    'Color Halftone',
    'Pixelate',
    [
      num('r', 'Max. Radius', 4, 127, 6, { step: 1, unit: 'px', curve: true }),
      num('c', 'Screen Angle Cyan', 0, 360, 108, { unit: '°' }),
      num('m', 'Screen Angle Magenta', 0, 360, 162, { unit: '°' }),
      num('y', 'Screen Angle Yellow', 0, 360, 90, { unit: '°' }),
      num('k', 'Screen Angle Black', 0, 360, 45, { unit: '°' }),
    ],
    (t, p, src) => {
      // four grids of dots, each ink sized by how much of it the picture needs there
      const n = p.r * 1.42,
        b = t.blur(src, n * 0.32)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform vec4 an; uniform float n;
vec4 ink(vec2 p){ vec4 q=un(textureLod(b,clamp(p/res,0.,1.),0.)); vec3 c=1.-mix(vec3(1),q.rgb,step(.01,q.a)); float k=min(c.r,min(c.g,c.b)); k=k*k*(.4+.6*k); return vec4((c-k)/max(1.-k,.001),k); }
float dots(vec2 p,float a,int ch){ mat2 m=rot(a); vec2 g=(p+org)*m/n,i=floor(g); float r=1e3; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 e=i+vec2(x,y)+.5; float v=ink(m*(e*n)-org)[ch]; float z=v<.02?-.3:v<.7?sqrt(v/PI):mix(.4720,.73,(v-.7)/.3); r=min(r,length(g-e)-z); } float w=.6/n; return 1.-smoothstep(-w,w,r); }
void main(){ vec2 p=uv*res; vec4 c0=textureLod(tex,uv,0.); vec3 c=vec3(1); c*=mix(vec3(1),vec3(0.,.66,.93),dots(p,an.x,0)); c*=mix(vec3(1),vec3(.92,.05,.53),dots(p,an.y,1)); c*=mix(vec3(1),vec3(1.,.93,.05),dots(p,an.z,2)); c*=mix(vec3(1),vec3(.11,.1,.11),dots(p,an.w,3)); o=vec4(c*c0.a,c0.a); }`,
        { b, n, an: [p.c, p.m, p.y, p.k].map(rad) },
      )
    },
    { also: 'cmyk print dots comic newspaper' },
  ),
  def(
    'crystallize',
    'Crystallize',
    'Pixelate',
    [num('n', 'Cell Size', 3, 300, 12, { step: 1, unit: 'px', curve: true }), seed()],
    (t, p, src) => {
      const b = t.blur(src, p.n * 0.22)
      return t.out(
        b,
        `${LIB} uniform float n; uniform vec2 sd; vec4 cell(vec2 p){ vec2 q=(p+org)/n,i=floor(q),b=vec2(0); float m=9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 e=i+vec2(x,y); vec2 h=e+.12+.76*h22(e+sd); float d=dot(q-h,q-h); if(d<m){ m=d; b=h; } } return textureLod(tex,(b*n-org)/res,0.); } void main(){ vec2 p=uv*res; o=(cell(p+vec2(.12,.38))+cell(p+vec2(-.38,.12))+cell(p+vec2(-.12,-.38))+cell(p+vec2(.38,-.12)))*.25; }`,
        { n: cells(p.n), sd: sv(p.seed) },
      )
    },
    { also: 'polygon cells low poly' },
  ),
  def(
    'facet',
    'Facet',
    'Pixelate',
    [],
    (t, _p, src) => {
      const f = `${LIB} void main(){ vec4 b=vec4(0); float m=1e9; for(int k=0;k<9;k++){ vec2 s0=vec2(k%3-1,k/3-1)*1.5; vec4 a=vec4(0); vec3 q=vec3(0); for(int i=0;i<4;i++){ vec4 c=textureLod(tex,uv+(s0+vec2(i%2,i/2)*1.5-.75)/res,0.); a+=c; q+=c.rgb*c.rgb; } a/=4.; vec3 v=q/4.-a.rgb*a.rgb; float e=v.r+v.g+v.b+length(s0)*1e-5; if(e<m){ m=e; b=a; } } o=b; }`
      const a = t.p(src, f),
        b = t.p(a, f)
      t.drop(a)
      return t.out(b, f)
    },
    { also: 'paint patches' },
  ),
  def(
    'fragment',
    'Fragment',
    'Pixelate',
    [],
    (t, _p, src) =>
      t.out(
        src,
        `void main(){ vec2 e=4./res; o=.25*(textureLod(tex,uv+vec2(e.x,e.y),0.)+textureLod(tex,uv+vec2(-e.x,e.y),0.)+textureLod(tex,uv+vec2(e.x,-e.y),0.)+textureLod(tex,uv-e,0.)); }`,
      ),
    { grow: () => 5, also: 'shaky double' },
  ),
  def(
    'mezzotint',
    'Mezzotint',
    'Pixelate',
    [
      pick(
        'md',
        'Type',
        'fine',
        ['fine', 'Fine Dots'],
        ['medium', 'Medium Dots'],
        ['grainy', 'Grainy Dots'],
        ['coarse', 'Coarse Dots'],
        ['sline', 'Short Lines'],
        ['mline', 'Medium Lines'],
        ['lline', 'Long Lines'],
        ['sstroke', 'Short Strokes'],
        ['mstroke', 'Medium Strokes'],
        ['lstroke', 'Long Strokes'],
      ),
      yes('mono', 'Black and White'),
      seed(),
    ],
    (t, p, src) => {
      const [k, l, w] = (
        {
          fine: [0, 1, 1],
          medium: [1, 1.7, 1.7],
          grainy: [1, 2.4, 2.4],
          coarse: [1, 3.6, 3.6],
          sline: [2, 9, 1],
          mline: [2, 24, 1],
          lline: [2, 60, 1],
          sstroke: [1, 9, 1.5],
          mstroke: [1, 20, 1.8],
          lstroke: [1, 44, 2.2],
        } as Record<string, number[]>
      )[p.md] ?? [0, 1, 1]
      return t.out(
        src,
        col(
          `vec3 n; for(int i=0;i<3;i++){ vec2 z=sd+float(i)*217.; if(mono>.5) z=sd; float v; if(k<.5) v=h21(floor(d)+z); else if(k<1.5){ vec2 g=d/vec2(l,w)+z; v=vn(g)*.8+vn(g*1.9+51.)*.2; v=smoothstep(.12,.88,v); v=v*.9+.1*h21(floor(d)+z); } else { float y=floor(d.y); float x=d.x/l+h21(vec2(y,z.x))*97.; v=h21(vec2(floor(x)+z.x,y+z.y)); } n[i]=v; } if(mono>.5) c=vec3(lum(c)); c=smoothstep(n-.04,n+.04,mix(vec3(.02),vec3(.98),c));`,
          'uniform float k,l,w,mono; uniform vec2 sd;',
        ),
        { k, l, w, mono: !!p.mono, sd: sv(p.seed) },
      )
    },
    { also: 'engraving dots print' },
  ),
  def(
    'mosaic',
    'Mosaic',
    'Pixelate',
    [num('n', 'Cell Size', 2, 200, 12, { step: 1, unit: 'px', curve: true })],
    (t, p, src) => {
      const n = Math.max(2, Math.round(p.n)),
        b = squares(t, src, n)
      return t.out(src, `uniform sampler2D b; uniform vec2 sz; uniform float n; void main(){ o=texelFetch(b,ivec2(uv*res/n),0); }`, {
        b,
        n,
        sz: [b.w, b.h],
      })
    },
    { also: 'pixels censor blocks 8-bit' },
  ),
  def(
    'pointillize',
    'Pointillize',
    'Pixelate',
    [num('n', 'Cell Size', 3, 300, 8, { step: 1, unit: 'px', curve: true }), seed()],
    (t, p, src, c) => {
      const b = t.blur(src, p.n * 0.25)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform vec3 bg; uniform float n; uniform vec2 sd; void main(){ vec2 p=uv*res; vec4 c0=textureLod(tex,uv,0.); vec3 c=bg; float ed=.7/n; for(int l=0;l<3;l++){ vec2 z=sd+float(l)*133.,q=(p+org)/n+float(l)*.37,i=floor(q); float m=1.; vec2 at=vec2(0); float hh=0.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 e=i+vec2(x,y),h=e+h22(e+z); float g=h21(e+z+7.),r=.44+.12*g,v=length(q-h)/r; if(v<m){ m=v; at=h; hh=g; } } if(m<1.){ vec4 k=un(textureLod(b,((at-float(l)*.37)*n-org)/res,0.)); vec3 j=k.rgb+(h23(floor(at*71.)+z)-.5)*.09; c=mix(c,clamp(j,0.,1.),(1.-smoothstep(1.-ed*2.4,1.,m))*step(.02,k.a)); } } o=vec4(c*c0.a,c0.a); }`,
        { b, bg: c.bg, n: Math.max(3, p.n), sd: sv(p.seed) },
      )
    },
    { also: 'dots painting' },
  ),
]
