import type { RT, Uni } from '../../engine/gl'
import { angle, num, pick, seed, yes, type FilterDef } from './kit'
import { clamp, def, dice, LIB, rad, surface, type Work } from './tools'

/** Shaders that move pixels: `f` says where in the picture each spot comes from. Sharp where the picture grows, averaged where it shrinks. edge: 0 clear, 1 repeat edge pixels, 3 wrap around. */
const WARP = (f: string, uni = '', most = 5) => `${LIB} uniform float edge; uniform vec2 ce; ${uni} vec2 f(vec2 p){ ${f} }
vec4 P(vec2 p){ if(edge<.5){ vec2 a=clamp(p+.5,0.,1.)*clamp(res-p+.5,0.,1.); return T(clamp(p,vec2(.5),res-.5))*a.x*a.y; } return T(edge>2.5?mod(p,res):p); }
vec4 cr(vec2 p){ vec2 i=floor(p-.5)+.5,f=p-i; if(dot(f,f)<1e-6) return P(i); vec2 a=f*(-.5+f*(1.-.5*f)),b=1.+f*f*(-2.5+1.5*f),c=f*(.5+f*(2.-1.5*f)),d=f*f*(-.5+.5*f),m=b+c,n=i+c/m; vec4 r=P(vec2(n.x,i.y-1.))*m.x*a.y+P(vec2(i.x-1.,n.y))*a.x*m.y+P(n)*m.x*m.y+P(vec2(i.x+2.,n.y))*d.x*m.y+P(vec2(n.x,i.y+2.))*m.x*d.y; r/=m.x*a.y+a.x*m.y+m.x*m.y+d.x*m.y+m.x*d.y; r.a=clamp(r.a,0.,1.); return clamp(r,vec4(0),vec4(r.a)); }
void main(){ vec2 p=uv*res,a=f(p); float m=max(length(dFdx(a)),length(dFdy(a))); if(m<1.35) o=cr(a); else { int n=m<2.5||${most}<5?3:5; vec4 r=vec4(0); for(int y=0;y<5;y++) for(int x=0;x<5;x++) if(x<n&&y<n) r+=P(f(p+(vec2(x,y)+.5)/float(n)-.5)); o=r/float(n*n); } }`
const move = (t: Work, src: RT, f: string, uni: string, u: Record<string, Uni>, edge = 1, most = 5) =>
  t.out(src, WARP(f, uni, most), { edge, ce: [src.w / 2, src.h / 2], ...u })
const EDGES: [string, string][] = [
  ['repeat', 'Repeat Edge Pixels'],
  ['wrap', 'Wrap Around'],
  ['clear', 'Leave Clear'],
]
const edgeOf = (v: string) => (v === 'wrap' ? 3 : v === 'clear' ? 0 : 1)
/** The oval that fills the picture: q is 0 in the middle and 1 long at the rim. */
const OVAL = `vec2 q=(p-ce)/ce; float r=length(q);`

const FLAT = `${LIB} uniform vec4 k; uniform vec2 per,cr2; uniform float tn,sc,edge; uniform float vg,mid;
vec2 back(vec2 p,float z){ vec2 h=res*.5; float R=length(h); vec2 q=rot(tn)*(p-h)/R/sc; q=q/max(.05,1.+dot(q,per)); return q*(1.+k.x*dot(q,q))*z*R+h; }
vec4 P(vec2 p){ if(edge<.5){ vec2 a=clamp(p+.5,0.,1.)*clamp(res-p+.5,0.,1.); return T(clamp(p,vec2(.5),res-.5))*a.x*a.y; } return T(edge>2.5?mod(p,res):p); }
void main(){ vec2 p=uv*res; vec4 r=vec4(0); for(int y=0;y<2;y++) for(int x=0;x<2;x++){ vec2 e=p+(vec2(x,y)-.5)*(abs(k.x)+abs(per.x)+abs(per.y)+abs(tn)+abs(sc-1.)>1e-4?.5:0.); vec4 b=P(back(e,1.)); r+=b; if(cr2.x!=0.||cr2.y!=0.){ r.r+=P(back(e,1.+cr2.x)).r-b.r; r.b+=P(back(e,1.+cr2.y)).b-b.b; } } r/=4.;
 vec2 s0=(back(p,1.)-res*.5)/length(res*.5); float d=length(s0),v=smoothstep(mid*.9,1.+mid*.35,d); vec4 q=un(r); vec3 c=lin(clamp(q.rgb,0.,1.)); c*=vg>0.?1.+vg*2.2*v:1.+vg*v; o=pm(vec4(clamp(gam(c),0.,1.),q.a)); }`

export const DISTORT: FilterDef[] = [
  def(
    'displace',
    'Displace',
    'Distort',
    [
      num('h', 'Horizontal Scale', -999, 999, 10, { unit: '%' }),
      num('v', 'Vertical Scale', -999, 999, 10, { unit: '%' }),
      pick('fit', 'Map Size', 'stretch', ['stretch', 'Stretch to Fit'], ['tile', 'Tile']),
      pick('edge', 'Undefined Areas', 'repeat', ...EDGES),
    ],
    (t, p, src, c) => {
      // red pushes sideways, green up and down; the middle gray stays put
      const m =
          c.map ??
          t.blur(
            t.p(src, `${LIB} void main(){ vec4 q=un(textureLod(tex,uv,0.)); o=vec4(vec3(mix(.5,lum(q.rgb),q.a)),1.); }`, {}, { hdr: true }),
            1.5,
          ),
        own = !c.map
      return move(
        t,
        src,
        `vec2 u=tile>.5?fract(p/ms):p/res; vec4 m=un(textureLod(mp,u,0.)); vec2 d=m.a>0.?m.rg-128./255.:vec2(0); return p+d*2.*amt;`,
        'uniform sampler2D mp; uniform vec2 amt,ms; uniform float tile;',
        { mp: m, amt: [p.h * 1.28, p.v * 1.28], ms: [m.w, m.h], tile: p.fit === 'tile' && !own },
        edgeOf(p.edge),
      )
    },
    { also: 'map wrap texture' },
  ),
  def(
    'pinch',
    'Pinch',
    'Distort',
    [num('a', 'Amount', -100, 100, 50, { unit: '%' })],
    (t, p, src) =>
      move(t, src, `${OVAL} if(r>=1.||r<1e-5) return p; return ce+(p-ce)*pow(sin(PI*.5*r),-a);`, 'uniform float a;', {
        a: (p.a / 100) * (p.a > 0 ? 0.85 : 1),
      }),
    { also: 'bulge squeeze' },
  ),
  def(
    'polar',
    'Polar Coordinates',
    'Distort',
    [pick('md', 'Convert', 'polar', ['polar', 'Rectangular to Polar'], ['rect', 'Polar to Rectangular'])],
    (t, p, src) =>
      p.md === 'polar'
        ? move(t, src, `vec2 q=(p-ce)/ce; return vec2(fract(atan(q.x,1e-6-q.y)/(2.*PI))*res.x,length(q)*res.y);`, '', {})
        : move(t, src, `float g=p.x/res.x*2.*PI,r=p.y/res.y; return ce+ce*r*vec2(sin(g),-cos(g));`, '', {}),
    { also: 'tiny planet circle' },
  ),
  def(
    'ripple',
    'Ripple',
    'Distort',
    [num('a', 'Amount', -999, 999, 100, { unit: '%' }), pick('size', 'Size', 'm', ['s', 'Small'], ['m', 'Medium'], ['l', 'Large'])],
    (t, p, src) => {
      const L = { s: 9, m: 22, l: 52 }[p.size as string] ?? 22
      return move(
        t,
        src,
        `vec2 d=(p+org)/L*2.*PI; return p+a*vec2(sin(d.y+gn(d*.11)*3.)+.45*sin(d.y*1.7+d.x*.35+gn(d*.17+9.)*3.),sin(d.x+gn(d*.11+31.)*3.)+.45*sin(d.x*1.63-d.y*.4+gn(d*.17+57.)*3.));`,
        'uniform float a,L;',
        { a: (p.a / 100) * L * 0.085, L },
      )
    },
    { also: 'water waves' },
  ),
  def(
    'shear',
    'Shear',
    'Distort',
    [
      num('a', 'Top', -100, 100, 0, { unit: '%' }),
      num('b', 'Upper Middle', -100, 100, 15, { unit: '%' }),
      num('c', 'Lower Middle', -100, 100, -15, { unit: '%' }),
      num('d', 'Bottom', -100, 100, 0, { unit: '%' }),
      pick('edge', 'Undefined Areas', 'wrap', ...EDGES),
    ],
    (t, p, src) =>
      move(
        t,
        src,
        `float x=clamp(p.y/res.y,0.,1.)*3.,i=min(floor(x),2.),f=x-i; float a=i<.5?2.*k.x-k.y:i<1.5?k.x:k.y,b=i<.5?k.x:i<1.5?k.y:k.z,c=i<.5?k.y:i<1.5?k.z:k.w,d=i<.5?k.z:i<1.5?k.w:2.*k.w-k.z; float v=.5*(2.*b+(c-a)*f+(2.*a-5.*b+4.*c-d)*f*f+(3.*b-a-3.*c+d)*f*f*f); return vec2(p.x-v*res.x,p.y);`,
        'uniform vec4 k;',
        { k: [p.a, p.b, p.c, p.d].map(x => x / 100) },
        edgeOf(p.edge),
      ),
    { also: 'bend slant lean' },
  ),
  def(
    'spherize',
    'Spherize',
    'Distort',
    [
      num('a', 'Amount', -100, 100, 100, { unit: '%' }),
      pick('md', 'Mode', 'both', ['both', 'Normal'], ['h', 'Horizontal Only'], ['v', 'Vertical Only']),
    ],
    (t, p, src) =>
      move(
        t,
        src,
        `${OVAL} if(md>.5) r=abs(md<1.5?q.x:q.y); if(r>=1.||r<1e-5) return p; float s0=a>0.?mix(r,asin(r)*2./PI,a):mix(r,sin(r*PI*.5),-a); vec2 e=(p-ce)*s0/r; return ce+(md<.5?e:md<1.5?vec2(e.x,p.y-ce.y):vec2(p.x-ce.x,e.y));`,
        'uniform float a,md;',
        { a: p.a / 100, md: { both: 0, h: 1, v: 2 }[p.md as string] ?? 0 },
      ),
    { also: 'bulge ball sphere fisheye' },
  ),
  def(
    'twirl',
    'Twirl',
    'Distort',
    [num('a', 'Angle', -999, 999, 50, { step: 1, unit: '°' })],
    (t, p, src) =>
      move(t, src, `${OVAL} if(r>=1.) return p; float k=1.-r; return ce+ce*(rot(-a*k*k*(1.+.6*r))*q);`, 'uniform float a;', {
        a: rad(p.a),
      }),
    { also: 'swirl whirl' },
  ),
  def(
    'wave',
    'Wave',
    'Distort',
    [
      num('n', 'Number of Generators', 1, 12, 5, { step: 1 }),
      num('l0', 'Wavelength Min', 1, 999, 40, { step: 1, unit: 'px', curve: true }),
      num('l1', 'Wavelength Max', 1, 999, 180, { step: 1, unit: 'px', curve: true }),
      num('a0', 'Amplitude Min', 1, 999, 3, { step: 1, unit: 'px', curve: true }),
      num('a1', 'Amplitude Max', 1, 999, 14, { step: 1, unit: 'px', curve: true }),
      num('sx', 'Horizontal Scale', 0, 100, 100, { unit: '%' }),
      num('sy', 'Vertical Scale', 0, 100, 100, { unit: '%' }),
      pick('type', 'Type', 'sine', ['sine', 'Sine'], ['tri', 'Triangle'], ['sq', 'Square']),
      pick('edge', 'Undefined Areas', 'repeat', ...EDGES),
      seed(),
    ],
    (t, p, src) => {
      const r = dice(p.seed),
        n = Math.round(p.n),
        g: number[] = [],
        mix = (a: number, b: number) => Math.min(a, b) + Math.abs(b - a) * r()
      for (let i = 0; i < 12; i++) g.push(1 / mix(p.l0, p.l1), i < n ? mix(p.a0, p.a1) / Math.sqrt(n) : 0, r(), r())
      return move(
        t,
        src,
        `vec2 v=vec2(0),d=p+org; for(int i=0;i<12;i++){ float a=g[i*4+1]; if(a==0.) break; vec2 x=d.yx*g[i*4]+vec2(g[i*4+2],g[i*4+3]); v+=a*(ty<.5?sin(x*2.*PI):ty<1.5?abs(fract(x)-.5)*4.-1.:sign(fract(x)-.5)); } return p+v*k;`,
        'uniform float g[48]; uniform vec2 k; uniform float ty;',
        { g, k: [p.sx / 100, p.sy / 100], ty: { sine: 0, tri: 1, sq: 2 }[p.type as string] ?? 0 },
        edgeOf(p.edge),
      )
    },
    { also: 'wavy water' },
  ),
  def(
    'zigzag',
    'ZigZag',
    'Distort',
    [
      num('a', 'Amount', -100, 100, 25),
      num('n', 'Ridges', 1, 20, 5, { step: 1 }),
      pick('md', 'Style', 'pond', ['pond', 'Pond Ripples'], ['out', 'Out from Center'], ['around', 'Around Center']),
    ],
    (t, p, src) =>
      move(
        t,
        src,
        `${OVAL} if(r>=1.) return p; float w=sin((1.-r)*n*2.*PI)*(1.-r)*a; vec2 e=(p-ce)/max(length(p-ce),1e-3); float m=min(ce.x,ce.y); return md<.5?p+vec2(-.7071,.7071)*w*m*.16+e*w*m*.1:md<1.5?p+e*w*m*.2:ce+ce*(rot(w*.9)*q);`,
        'uniform float a,n,md;',
        { a: p.a / 100, n: Math.round(p.n), md: { pond: 0, out: 1, around: 2 }[p.md as string] ?? 0 },
      ),
    { also: 'pond water drop ripple' },
  ),
  def(
    'glass',
    'Glass',
    'Distort',
    [
      num('a', 'Distortion', 0, 20, 5),
      num('sm', 'Smoothness', 1, 15, 3),
      pick('tx', 'Texture', 'frosted', ['frosted', 'Frosted'], ['blocks', 'Blocks'], ['lens', 'Tiny Lens'], ['canvas', 'Canvas']),
      num('sc', 'Scaling', 50, 200, 100, { unit: '%' }),
      yes('inv', 'Invert'),
    ],
    (t, p, src) => {
      const h = surface(t, p.tx, p.sc / 100),
        b = t.blur(
          h,
          ((p.sm - 1) * ({ frosted: 0.55, blocks: 0.42, lens: 0.16, canvas: 0.1 }[p.tx as string] ?? 0.5) +
            (p.tx === 'frosted' ? 0.8 : 0.35)) *
            Math.sqrt(p.sc / 100),
        )
      t.drop(h)
      return move(
        t,
        src,
        `vec2 e=1./res,u=p/res; vec2 g=vec2(textureLod(hm,u+vec2(e.x,0),0.).r-textureLod(hm,u-vec2(e.x,0),0.).r,textureLod(hm,u+vec2(0,e.y),0.).r-textureLod(hm,u-vec2(0,e.y),0.).r); return p+g*a;`,
        'uniform sampler2D hm; uniform float a;',
        {
          hm: b,
          a: p.a * ({ frosted: 9, blocks: 7, lens: 3.4, canvas: 2.2 }[p.tx as string] ?? 5) * (p.inv ? 1 : -1) * (1 + (p.sm - 1) * 0.12),
        },
        1,
        3,
      )
    },
    { gallery: true, also: 'frosted window blocks' },
  ),
  def(
    'oceanripple',
    'Ocean Ripple',
    'Distort',
    [num('size', 'Ripple Size', 1, 15, 9), num('a', 'Ripple Magnitude', 0, 20, 9)],
    (t, p, src) =>
      move(
        t,
        src,
        `vec2 d=(p+org)/L; vec2 w=vec2(gn(d*.6),gn(d*.6+40.)); d+=w*.8; return p+a*vec2(oc(d*vec2(1.,1.35),3)+.6*gn(d*2.9+7.),oc(d*vec2(1.,1.35)+71.,3)+.6*gn(d*2.9+77.));`,
        'uniform float a,L;',
        { a: p.a * (0.6 + p.size * 0.09), L: 5 + p.size * 2.2 },
      ),
    { gallery: true, also: 'water sea underwater' },
  ),
  def(
    'diffuseglow',
    'Diffuse Glow',
    'Distort',
    [num('gr', 'Graininess', 0, 10, 3), num('a', 'Glow Amount', 0, 20, 8), num('cl', 'Clear Amount', 0, 20, 14)],
    (t, p, src, c) => {
      const b = t.blur(src, 5 + p.a * 0.7)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform vec3 bg; uniform float gr,a,cl; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec3 c=q.rgb,s0=un(textureLod(b,uv,0.)).rgb; vec2 d=floor(uv*res+org); float l=lum(s0)*.75+lum(c)*.25,n=h21(d)*.65+h21(floor(d*.5)+91.)*.35-.5; float k=smoothstep(cl*.72-.12,cl*.72+.62-a*.25,l+n*gr*(1.-l*.55)*.8)*a; c=mix(c,1.-(1.-c)*(1.-s0*.7),a*.4); c=mix(c,bg,clamp(k*1.15,0.,1.)); o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { b, bg: c.bg, gr: p.gr / 10, a: clamp(p.a / 14, 0, 1.4), cl: p.cl / 20 },
      )
    },
    { gallery: true, also: 'soft dreamy light' },
  ),
  def(
    'lenscorrect',
    'Lens Correction',
    'Distort',
    [
      num('k', 'Remove Distortion', -100, 100, 0),
      num('rc', 'Fix Red/Cyan Fringe', -100, 100, 0),
      num('by', 'Fix Blue/Yellow Fringe', -100, 100, 0),
      num('vg', 'Vignette Amount', -100, 100, 0),
      num('mid', 'Vignette Midpoint', 0, 100, 50),
      num('pv', 'Vertical Perspective', -100, 100, 0),
      num('ph', 'Horizontal Perspective', -100, 100, 0),
      angle('a', 'Angle', 0),
      num('sc', 'Scale', 50, 150, 100, { unit: '%' }),
      pick('edge', 'Edge', 'clear', ...EDGES),
    ],
    (t, p, src) =>
      t.out(src, FLAT, {
        k: [(p.k / 100) * (p.k > 0 ? 0.45 : 0.35), 0, 0, 0],
        cr2: [(p.rc / 100) * 0.012, (p.by / 100) * 0.012],
        per: [(p.ph / 100) * 0.55, (p.pv / 100) * 0.55],
        tn: rad(p.a),
        sc: p.sc / 100,
        vg: p.vg / 100,
        mid: p.mid / 100,
        edge: edgeOf(p.edge),
      }),
    { also: 'barrel pincushion fisheye straighten perspective chromatic' },
  ),
]
