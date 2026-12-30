import type { RT } from '../../engine/gl'
import { angle, color, num, pick, point, seed, yes, type FCtx, type FilterDef } from './kit'
import { clamp, COPY, def, dice, dir, LIB, side, spot, sv } from './tools'

/** Puts light on a picture without burning flat, and lets it show on empty parts too. `L` is the light, any brightness. */
const GLOWS = `vec4 shine(vec4 c, vec3 L){ vec3 f=1.-exp(-max(L,0.)); vec3 r=1.-(1.-clamp(c.rgb,0.,1.))*(1.-f); float a=max(c.a,max(r.r,max(r.g,r.b))); return vec4(min(r,a),a); }
`
/** Lays premultiplied `a` over `b`. */
const OVER = `vec4 over(vec4 a, vec4 b){ return a+b*(1.-a.a); }
`
const CLOUD = `float cloud(vec2 d){ vec2 q=d/230.; q+=vec2(gn(q*.7+5.),gn(q*.7+55.))*.35; float a=.5,r=0.; for(int i=0;i<9;i++){ r+=a*gn(q); q=mat2(1.6,1.2,-1.2,1.6)*q+19.7; a*=.56; } return smoothstep(0.,1.,clamp(.5+r*.86,0.,1.)); }
`

// ---- lens flare. Reflections: where on the line through the middle (0 the light, 1 the middle, 2 the far side), size, color, strength, shape (0 disc, 1 hexagon, 2 ring, 3 soft)
type Ghost = [number, number, string, number, number]
const LENSES: Record<string, { g: Ghost[]; glow: string; star: number; halo: number; streak: number; core: number }> = {
  zoom: {
    glow: '1.,.86,.7',
    star: 1,
    halo: 0.55,
    streak: 0.12,
    core: 1,
    g: [
      [0.32, 0.035, '.5,.75,1.', 0.28, 0],
      [0.56, 0.02, '1.,.6,.3', 0.5, 0],
      [0.68, 0.055, '.45,.9,.6', 0.2, 0],
      [1.18, 0.025, '.5,1.,.7', 0.45, 0],
      [1.32, 0.085, '.35,.6,1.', 0.22, 2],
      [1.52, 0.045, '1.,.55,.25', 0.3, 0],
      [1.74, 0.13, '.45,.4,1.', 0.17, 0],
      [1.95, 0.06, '.9,.35,.75', 0.24, 0],
      [2.3, 0.21, '.3,.75,.9', 0.13, 2],
      [2.42, 0.03, '1.,.8,.4', 0.4, 0],
    ],
  },
  wide: {
    glow: '1.,.93,.82',
    star: 1.5,
    halo: 0.2,
    streak: 0.05,
    core: 0.9,
    g: [
      [0.45, 0.06, '.9,.5,.3', 0.22, 1],
      [0.62, 0.03, '.4,.8,1.', 0.35, 1],
      [0.82, 0.1, '.35,.8,.55', 0.16, 1],
      [1.25, 0.045, '1.,.75,.35', 0.32, 1],
      [1.45, 0.02, '.6,1.,.9', 0.5, 1],
      [1.62, 0.15, '.5,.45,1.', 0.15, 1],
      [1.9, 0.075, '1.,.4,.45', 0.22, 1],
      [2.25, 0.26, '.3,.6,1.', 0.1, 1],
    ],
  },
  tele: {
    glow: '1.,.8,.62',
    star: 0.55,
    halo: 1,
    streak: 0.3,
    core: 1.25,
    g: [
      [0.25, 0.1, '1.,.6,.35', 0.15, 3],
      [0.75, 0.04, '.6,.85,1.', 0.3, 0],
      [1.3, 0.16, '.5,.7,1.', 0.15, 2],
      [1.42, 0.035, '1.,.65,.5', 0.35, 0],
      [2, 0.11, '.55,1.,.75', 0.17, 0],
      [2.12, 0.3, '1.,.5,.35', 0.09, 2],
    ],
  },
  cinema: {
    glow: '.62,.8,1.',
    star: 0.3,
    halo: 0.16,
    streak: 1.7,
    core: 0.85,
    g: [
      [0.4, 0.022, '.4,.7,1.', 0.55, 0],
      [0.55, 0.05, '.3,.6,1.', 0.22, 3],
      [0.9, 0.014, '.7,.9,1.', 0.6, 0],
      [1.28, 0.06, '.35,.55,1.', 0.25, 0],
      [1.5, 0.028, '.5,1.,.95', 0.4, 0],
      [1.85, 0.12, '.3,.45,1.', 0.17, 3],
      [2.2, 0.05, '.75,.5,1.', 0.28, 0],
    ],
  },
}
const flare = (k: string) => {
  const L = LENSES[k] ?? LENSES.zoom,
    f = (n: number) => n.toFixed(4)
  return `${LIB}${GLOWS} uniform vec2 at,mi,sd; uniform float U,br,sz; uniform vec3 tint;
float body(float d,float k){ return k<1.5?(1.-smoothstep(.93,1.,d))*(.42+.58*d*d*d)+.5*exp(-sq((d-.95)/.035)):k<2.5?exp(-sq((d-.93)/.06))*.9+.12*(1.-smoothstep(.9,1.,d)):pow(max(0.,1.-d*d),2.); }
vec3 gh(vec2 p,float k,float r,vec3 c,float a,float kd){ vec2 q=p-(at+(mi-at)*k); float l=length(q)/(r*U*sz); if(l>1.25) return vec3(0); if(kd>.5&&kd<1.5){ float g=atan(q.y,q.x+1e-5)+.35; l*=cos(floor(.5+g/(PI/3.))*PI/3.-g)*1.08; } vec3 z=vec3(body(l*1.035,kd),body(l,kd),body(l*.965,kd)); vec2 w=normalize(mi-at+1e-3); return c*z*a*(.75+.5*sat1(.5+.5*dot(q,w)/(r*U*sz))); }
void main(){ vec2 p=uv*res,q=p-at; float r=length(q)/U/sz,an=atan(q.y,q.x+1e-5); vec3 G=vec3(${L.glow}),f=vec3(0);
 f+=vec3(1.,.98,.95)*exp(-r*r/.0011)*3.6*${f(L.core)}; f+=G*(.020/(r*r*14.+.012)*.28+exp(-r*5.2)*.52+exp(-r*2.1)*.16)*${f(L.core)}; f+=pow(G,vec3(2.2))*exp(-sq((r-.055)/.03))*.35;
 float st=0.; vec2 e=vec2(cos(an),sin(an)); for(int i=0;i<4;i++){ float z=float(i); vec2 n=e*(3.+z*4.7)+sd+z*13.; st+=pow(sat1(.5+.62*gn(n)+.35*gn(n*3.1)),3.+z)*exp(-r*(3.1+z*2.6)); } f+=mix(G,vec3(1),.35)*st*.62*${f(L.star)}*smoothstep(0.,.03,r);
 for(int i=0;i<3;i++){ float g=float(i)*PI/3.+.21; vec2 x=abs(rot(g)*q)/U/sz; f+=G*exp(-x.y*330.*(1.+x.x*2.))*exp(-x.x*6.5)*.55*${f(L.star)}; }
 vec2 x=abs(q)/U/sz; f+=mix(G,vec3(.35,.6,1.),.55)*(exp(-x.y*260.)*exp(-x.x*1.5)*1.5+exp(-x.y*46.)*exp(-x.x*2.4)*.42)*${f(L.streak)};
 float hr=r-.27; vec3 rb=vec3(exp(-sq((hr-.012)/.013)),exp(-sq(hr/.013)),exp(-sq((hr+.012)/.013))); f+=rb*vec3(1.,.8,.9)*(.35+.65*sat1(.5+.7*gn(e*2.6+sd+3.)))*.2*${f(L.halo)};
${L.g.map(g => ` f+=gh(p,${f(g[0])},${f(g[1])},vec3(${g[2]}),${f(g[3])},${f(g[4])});`).join('\n')}
 float n=h21(floor(p))-.5; o=shine(textureLod(tex,uv,0.),max(f*br*tint*(1.+n*.05),0.)); }`
}

// ---- fire
/** Corners of the base line in buffer pixels, up to 40 pieces (x, y, x, y). Takes points one by one or whole flat lists. */
function base(c: FCtx, src: RT, low: number): { seg: number[]; len: number; own: boolean } {
  const ps = (c.path ?? []).filter(p => p.length >= 2),
    lines = ps.length && ps.every(p => p.length === 2) ? [ps.flat()] : ps,
    seg: number[] = [],
    own = lines.some(l => l.length >= 4)
  const all = own ? lines.filter(l => l.length >= 4) : [[c.x - src.w * 0.06, low, c.x + src.w * 1.06, low]]
  const long = (l: number[]) => {
      let s = 0
      for (let i = 2; i < l.length; i += 2) s += Math.hypot(l[i] - l[i - 2], l[i + 1] - l[i - 1])
      return s
    },
    total = all.reduce((s, l) => s + long(l), 0) || 1
  for (const l of all) {
    const L = long(l),
      n = Math.max(1, Math.min(40 - seg.length / 4, Math.round((L / total) * 40)))
    let i = 0,
      gone = 0
    const at = (d: number) => {
      while (i < l.length - 4) {
        const s = Math.hypot(l[i + 2] - l[i], l[i + 3] - l[i + 1])
        if (gone + s >= d) break
        gone += s
        i += 2
      }
      const s = Math.hypot(l[i + 2] - l[i], l[i + 3] - l[i + 1]) || 1,
        k = clamp((d - gone) / s)
      return [l[i] + (l[i + 2] - l[i]) * k - c.x, l[i + 1] + (l[i + 3] - l[i + 1]) * k - c.y]
    }
    let a = at(0)
    for (let k = 1; k <= n && seg.length < 160; k++) {
      const b = at((L * k) / n)
      seg.push(...a, ...b)
      a = b
    }
  }
  return { seg, len: total, own }
}
/** For each spot: how far the line is (parts of `R`), how far along it (0 to 1), and which way it lies. */
const NEARLINE = `${LIB} uniform float seg[160]; uniform float cnt,R,fs; void main(){ vec2 p=uv*res*fs; float m=1e9,at=0.; vec2 w=vec2(0,1); for(int i=0;i<40;i++){ if(float(i)>=cnt) break; vec2 a=vec2(seg[i*4],seg[i*4+1]),b=vec2(seg[i*4+2],seg[i*4+3]),d=b-a; float k=clamp(dot(p-a,d)/max(dot(d,d),1e-3),0.,1.); vec2 e=p-a-d*k; float l=length(e); if(l<m){ m=l; at=(float(i)+k)/cnt; w=e/max(l,.01); } } o=vec4(clamp(m/R,0.,1.),at,w*.5+.5); }`
/** Follows the hot air back from each spot to where it started. What it finds there, and how long the way was, is the heat. */
const FIRE = `${LIB} uniform sampler2D ln; uniform float L,W,tb,jg,fs,md,fr,R,pl; uniform vec2 sd;
void main(){ vec2 p=uv*res*fs,q=p; float h=0.,ht=0.,bx=0.; float st=L/38.; for(int i=0;i<46;i++){ vec4 b=textureLod(ln,q/fs/res,0.); float g=float(i)*st/L; float far=b.x*R; float along=md<.5?(q.x+org.x):b.y*pl; vec2 wy=md<.5?vec2(0):(b.zw*2.-1.)*1.9; float n1=vn(vec2(along/fr+sd.x,sd.y)+wy),n2=vn(vec2(along/fr*2.7+sd.x+9.,sd.y+7.)+wy*2.7); float tall=.28+.62*n1*(1.-jg*.4)+jg*.62*n2*n1+.1*n2; float k=(1.-smoothstep(W*.35,W,far))*(1.-g/max(tall,.05)); if(k>h){ h=k; ht=g; bx=along; }
  vec2 up=md<.5?vec2(0,-1):b.zw*2.-1.; float rise=clamp(far/L,0.,1.); vec2 z=q+org; float a=gn(vec2(z.x/(L*.42),z.y/(L*.62))+sd)*.95+gn(vec2(z.x/(L*.17),z.y/(L*.25))+sd+31.)*.62*(.5+jg)+gn(vec2(z.x/(L*.07),z.y/(L*.11))+sd+77.)*.4*jg; vec2 sidew=vec2(-up.y,up.x); q-=(up+sidew*a*tb*(.25+1.5*rise))*st; }
 float tex2=.5+.5*gn(vec2(bx/fr*5.+sd.x,ht*2.2+sd.y)),gap=.5+.62*gn(vec2(bx/fr*1.7,p.y/L*2.6)+sd+3.)+.35*gn(vec2(bx/fr*4.1,p.y/L*4.7)+sd+13.); h=max(0.,h); h*=mix(1.,.5+.8*tex2,.6)*mix(1.,smoothstep(.18,.72,gap),smoothstep(.02,.42,ht)*.8); o=vec4(h,ht,0.,1.); }`
const RAMP = `vec3 hot(vec3 K,float h){ return pow(max(K,.004),vec3(mix(2.7,.27,smoothstep(.05,1.05,h))))*(.25+.95*smoothstep(0.,.6,h)); }
`

export const RENDER: FilterDef[] = [
  def(
    'clouds',
    'Clouds',
    'Render',
    [num('sc', 'Scale', 10, 500, 100, { unit: '%', curve: true }), seed()],
    (t, p, src, c) =>
      t.out(
        src,
        `${LIB}${CLOUD} uniform vec3 A,B; uniform vec2 sd; uniform float sc; void main(){ o=vec4(mix(B,A,cloud((uv*res+org)/sc+sd*7.)),1.); }`,
        { A: c.fg, B: c.bg, sd: sv(p.seed), sc: p.sc / 100 },
      ),
    { makes: true, also: 'fog sky noise' },
  ),
  def(
    'diffclouds',
    'Difference Clouds',
    'Render',
    [num('sc', 'Scale', 10, 500, 100, { unit: '%', curve: true }), seed()],
    (t, p, src, c) =>
      t.out(
        src,
        `${LIB}${CLOUD} uniform vec3 A,B; uniform vec2 sd; uniform float sc; void main(){ vec4 q=un(textureLod(tex,uv,0.)); o=vec4(abs(q.rgb-mix(B,A,cloud((uv*res+org)/sc+sd*7.)))*q.a,q.a); }`,
        { A: c.fg, B: c.bg, sd: sv(p.seed), sc: p.sc / 100 },
      ),
    { also: 'marble veins' },
  ),
  def(
    'fibers',
    'Fibers',
    'Render',
    [num('v', 'Variance', 1, 64, 16, { step: 1 }), num('s', 'Strength', 1, 64, 4, { step: 1 }), seed()],
    (t, p, src, c) =>
      t.out(
        src,
        `${LIB} uniform vec3 A,B; uniform vec2 sd; uniform float v,st; void main(){ vec2 d=uv*res+org; float L=420./v; d.x+=gn(vec2(d.x*.004,d.y/L*.35)+sd)*7.; float x=0.,w=0.,a=1.; for(int i=0;i<5;i++){ float z=float(i),f=1.35/pow(1.9,z); x+=a*(vn(vec2(d.x*f+z*61.+sd.x,d.y/(L*(.6+z*.8)*(.4+st*.16))+sd.y))-.5); w+=a; a*=.86; } x=.5+x/w*(1.5+st*.055); o=vec4(mix(B,A,smoothstep(0.,1.,x)),1.); }`,
        { A: c.fg, B: c.bg, sd: sv(p.seed), v: p.v, st: p.s },
      ),
    { makes: true, also: 'fabric hair wood threads' },
  ),
  def(
    'flare',
    'Lens Flare',
    'Render',
    [
      point('at', 'Flare Center', [0.3, 0.28]),
      num('br', 'Brightness', 10, 300, 100, { unit: '%' }),
      num('sz', 'Size', 20, 300, 100, { unit: '%' }),
      pick(
        'lens',
        'Lens Type',
        'zoom',
        ['zoom', '50–300 mm Zoom'],
        ['wide', '35 mm Prime'],
        ['tele', '105 mm Prime'],
        ['cinema', 'Movie Prime'],
      ),
      color('c', 'Tint', [1, 1, 1]),
    ],
    (t, p, src, c) =>
      t.out(src, flare(p.lens), {
        at: spot(c, p.at),
        mi: [c.dw / 2 - c.x, c.dh / 2 - c.y],
        U: side(c),
        br: p.br / 100,
        sz: p.sz / 100,
        tint: p.c,
        sd: [3.3, 8.1],
      }),
    { also: 'sun light glow star optical' },
  ),
  def(
    'flame',
    'Flame',
    'Render',
    [
      pick(
        'type',
        'Flame Type',
        'up',
        ['up', 'Rising from the Path'],
        ['out', 'Away from the Path'],
        ['along', 'One Flame Along the Path'],
        ['candle', 'Candle Lights'],
      ),
      num('len', 'Length', 10, 2000, 230, { step: 1, unit: 'px', curve: true }),
      num('wid', 'Width', 2, 500, 28, { step: 1, unit: 'px', curve: true }),
      num('lines', 'Flame Lines', 1, 60, 14, { step: 1 }),
      num('turb', 'Turbulence', 0, 100, 45, { unit: '%' }),
      num('jag', 'Jag', 0, 100, 35, { unit: '%' }),
      num('op', 'Opacity', 0, 100, 100, { unit: '%' }),
      color('c', 'Color', [1, 0.43, 0.09]),
      num('sp', 'Sparks', 0, 100, 25, { unit: '%' }),
      seed(),
    ],
    (t, p, src, c) => {
      const { seg, len } = base(c, src, c.y + src.h + (p.type === 'candle' ? -0.07 * src.h : p.type === 'up' ? p.wid * 0.2 : -p.wid)),
        f = p.len > 500 ? 2 : 1,
        R = Math.max(p.len * 1.3, p.wid * 3),
        S = sv(p.seed),
        K: number[] = p.c,
        u = { L: p.len, W: p.wid, tb: (p.turb / 100) * 1.25, jg: p.jag / 100, fs: f, R, pl: len }
      const o = { w: Math.ceil(src.w / f), h: Math.ceil(src.h / f), hdr: true },
        ln = t.p(src, NEARLINE, { seg, cnt: seg.length / 4, R, fs: f }, o)
      if (p.type === 'candle') {
        // each light: a drop with a clear blue foot, a dark wick and a soft halo
        const n = Math.max(1, Math.round(p.lines)),
          at: number[] = []
        for (let i = 0; i < 20; i++) {
          const k = (((i + 0.5) / Math.min(n, 20)) * seg.length) / 4,
            j = Math.min(seg.length / 4 - 1, Math.floor(k)),
            g = clamp(k - j)
          at.push(i < n ? seg[j * 4] + (seg[j * 4 + 2] - seg[j * 4]) * g : -1e6, seg[j * 4 + 1] + (seg[j * 4 + 3] - seg[j * 4 + 1]) * g)
        }
        return t.out(
          src,
          `${LIB}${GLOWS}${RAMP} uniform float at[40]; uniform float L,W,tb,op,jg; uniform vec3 K; uniform vec2 sd; void main(){ vec2 p=uv*res; vec3 f=vec3(0); float cov=0.; for(int i=0;i<20;i++){ vec2 a=vec2(at[i*2],at[i*2+1]); if(a.x<-1e5) break; float z=float(i),hh=h21(vec2(z,3.)+sd),l=L*(.8+.4*hh); vec2 q=p-a; float y=-q.y/l; if(abs(q.x)>l*1.3||y<-1.6||y>2.5) continue; float sway=gn(vec2(z*7.+sd.x,y*1.1))*tb*.16+gn(vec2(z*3.+sd.y,y*3.))*jg*.06; float x=q.x/l-sway*max(y,0.)*y*2.; float w=W/L*.95+.02; float pr=w*pow(max(y+.045,0.),.5)*pow(max(1.-y,0.),.85)*2.1; float d=pr>0.?abs(x)/max(pr,1e-4):9.; float in1=(1.-smoothstep(.72,1.,d))*step(-.045,y)*step(y,1.); float core=in1*(1.-smoothstep(.1,.95,d))*smoothstep(.12,.4,y)*(1.-.75*smoothstep(.55,1.,y)); float foot=in1*(1.-smoothstep(.03,.24,y))*smoothstep(.2,.95,d); f+=hot(K,.42+.62*core)*in1*(.12+1.9*smoothstep(.08,.36,y)); f+=vec3(.1,.28,1.)*foot*.6; f*=1.-.8*(1.-smoothstep(.6,1.,length(vec2(x/.012,(y-.05)/.085)))); float hr=length(vec2(x,(y-.45)*.62)); f+=K*(exp(-hr*4.6)*.5+exp(-hr*1.8)*.12)*(1.-smoothstep(.6,1.2,hr)); cov=max(cov,in1*smoothstep(.02,.3,y)); } vec4 c0=textureLod(tex,uv,0.); c0.rgb*=1.-.55*cov*op; o=shine(c0,f*op*1.4); }`,
          { at, L: p.len, W: p.wid, tb: p.turb / 100, op: p.op / 100, jg: p.jag / 100, K, sd: S },
        )
      }
      if (p.type === 'along') {
        // one jet that runs down the line and thins out toward its end
        const a = t.p(
            ln,
            `${LIB} uniform float R,W,tb,jg,pl,L,n1; uniform vec2 sd; void main(){ vec4 b=textureLod(tex,uv,0.); float d=b.x*R,x=b.y,sg=0.; vec2 w=b.zw*2.-1.; float z=x*pl/(W*2.6); vec2 k=(uv*res*1.+org)/W; d+=(gn(vec2(z*.7,sd.x))*.5+gn(k*.9+sd)*.8+gn(k*2.3+sd)*.45*jg*2.)*W*tb*1.2*x; float pr=W*(.35+1.4*pow(x,.55))*pow(max(1.-x,0.),.55)*(1.+.35*gn(vec2(z*1.6-9.,sd.y))); float h=1.-d/max(pr,.5); h=clamp(h,0.,1.); float sk=vn(vec2(z*.8,d/W*n1*.22+w.x*.7)+k*.25+sd)*.7+vn(vec2(z*2.1,d/W*n1*.5+w.x)+sd+9.)*.3; h*=mix(1.,smoothstep(.12,.72,sk)*1.25,.35+.55*x)*(1.08-.5*x); o=vec4(h,x,0,1); }`,
            { R, W: p.wid * 1.6, tb: p.turb / 100, jg: p.jag / 100, pl: len, L: p.len, n1: p.lines, sd: S },
            { hdr: true },
          ),
          g = t.blur(a, p.wid * 0.9)
        return t.out(
          src,
          `${LIB}${GLOWS}${RAMP} uniform sampler2D a,g; uniform vec3 K; uniform float op; void main(){ float h=textureLod(a,uv,0.).r,b=textureLod(g,uv,0.).r; vec3 f=hot(K,h*1.15)*smoothstep(.02,.4,h)*2.4+K*b*.55; vec4 c=textureLod(tex,uv,0.); c.rgb*=1.-smoothstep(.1,.6,h)*.55*op; o=shine(c,f*op); }`,
          { a, g, K, op: p.op / 100 },
        )
      }
      // big slow tongues at the back, livelier ones in front of them, small bright ones at the foot
      const fat = (L: number, W: number) => ({ L, W: Math.max(W, L / 28) }),
        md = p.type === 'out' ? 1 : 0,
        fr = Math.max(4, len / p.lines),
        A = t.p(ln, FIRE, { ...u, ...fat(p.len, p.wid), ln, md, fr, sd: S }, { hdr: true }),
        B = t.p(ln, FIRE, { ...u, ln, md, ...fat(p.len * 0.72, p.wid), fr: fr * 0.55, sd: [S[1] + 11, S[0]] }, { hdr: true }),
        C = t.p(ln, FIRE, { ...u, ln, md, ...fat(p.len * 0.42, p.wid * 0.8), fr: fr * 0.3, sd: [S[0] + 57, S[1] + 5] }, { hdr: true })
      const m = t.p(
        A,
        `uniform sampler2D B,C; void main(){ o=vec4(textureLod(tex,uv,0.).r,textureLod(B,uv,0.).r,textureLod(C,uv,0.).r,1.); }`,
        { B, C },
        { hdr: true },
      )
      t.drop(ln, A, B, C)
      const g = t.blur(m, Math.max(6, p.len * 0.09) / f),
        r = t.out(
          src,
          `${LIB}${GLOWS}${RAMP} uniform sampler2D m,g; uniform vec3 K; uniform float op,sp,L,W; uniform vec2 sd; void main(){ vec4 c=textureLod(tex,uv,0.); vec3 h=textureLod(m,uv,0.).rgb,b=textureLod(g,uv,0.).rgb; vec3 f=vec3(0); float x=smoothstep(.0,.42,h.r),y=smoothstep(.02,.4,h.g),z=smoothstep(.02,.45,h.b); f+=hot(K,h.r*.62)*x*.95; f+=hot(K,h.g*.92)*y*1.15; f+=hot(K,.35+h.b*.75)*z*1.25; f+=K*(b.r*.75+b.g*.5)+pow(K,vec3(2.))*b.r*.5;
 vec2 p=uv*res; float near=smoothstep(.004,.12,textureLod(g,uv+vec2(0,L*.12)/res,0.).r+textureLod(g,uv+vec2(0,L*.3)/res,0.).r); for(int l=0;l<3;l++){ float n=L*(.13+.05*float(l)); vec2 q=(p+org+vec2(gn(p/L*2.+sd),0)*L*.12)/n+sd+float(l)*17.,i=floor(q),e=h22(i+3.); if(h21(i+9.)<sp*.55){ vec2 w=(q-i-.2-.6*e)*n; w=rot((e.x-.5)*1.4)*w; float r=(.7+1.1*e.y)*(.5+L/420.); f+=hot(K,.8)*exp(-(w.x*w.x+w.y*w.y*.16)/(r*r))*near*2.6; } }
 float cov=max(x*.55,max(y*.7,z*.8)); c.rgb*=1.-cov*.7*op; o=shine(c,f*op*1.35); }`,
          { m, g, K, op: p.op / 100, sp: p.sp / 100, L: p.len, W: p.wid, sd: S },
        )
      return r
    },
    { makes: true, also: 'fire burning torch candle' },
  ),
  def(
    'lighting',
    'Lighting Effects',
    'Render',
    [
      pick('kind', 'Light Type', 'spot', ['spot', 'Spot'], ['point', 'Point'], ['inf', 'Infinite']),
      point('ce', 'Center', [0.5, 0.5]),
      angle('a', 'Light Direction', 125),
      num('size', 'Size', 5, 300, 80, { unit: '%' }),
      color('c', 'Color', [1, 0.95, 0.86]),
      num('i', 'Intensity', 0, 200, 75),
      num('ex', 'Exposure', -100, 100, 0),
      num('gloss', 'Gloss', 0, 100, 35),
      num('amb', 'Ambience', 0, 100, 22),
      color('ac', 'Ambience Color', [0.8, 0.88, 1]),
      num('hg', 'Height', 0, 100, 30),
    ],
    (t, p, src, c) => {
      const b = t.blur(src, 0.8),
        z = (p.size / 100) * side(c)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform vec2 ce,dv; uniform vec3 K,AC; uniform float md,Z,it,ex,gl,am,hg; float H(vec2 u){ return lum(textureLod(b,u,0.).rgb); } void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 p=uv*res,e=1./res; vec2 g=vec2(H(uv+vec2(e.x,0))-H(uv-vec2(e.x,0)),H(uv+vec2(0,e.y))-H(uv-vec2(0,e.y))); vec3 N=normalize(vec3(-g*hg*7.,1.)),P=vec3(p,0.),L; float f=1.;
 if(md<.5){ vec3 S=vec3(ce+dv*Z*.72,Z*.62),A=normalize(vec3(ce,0.)-S); L=normalize(S-P); float k=dot(-L,A); f=smoothstep(.80,.975,k); float dd=length(S-P)/(Z*.95); f*=1./(dd*dd+.12)*1.05; }
 else if(md<1.5){ vec3 S=vec3(ce,Z*.24); L=normalize(S-P); float r=length(p-ce)/(Z*.62); f=pow(max(0.,1.-r*r/1.1),1.6)*1.15; if(r*r>1.1) f=0.; } else L=normalize(vec3(dv,.95));
 float df=max(0.,dot(N,L)),sp=pow(max(0.,dot(N,normalize(L+vec3(0,0,1)))),mix(8.,70.,gl))*gl; vec3 c=lin(q.rgb); vec3 r=c*(AC*am*1.1+K*df*f*it*1.75)+K*sp*f*it*.5*(.25+lum(q.rgb)); r*=exp2(ex*2.); vec3 u=gam(r); u=mix(u,1.-exp(-u*1.25)*.98,smoothstep(.7,1.3,max(u.r,max(u.g,u.b)))); o=vec4(clamp(u,0.,1.)*q.a,q.a); }`,
        {
          b,
          ce: spot(c, p.ce),
          dv: dir(p.a),
          md: { spot: 0, point: 1, inf: 2 }[p.kind as string] ?? 0,
          Z: z,
          K: p.c,
          AC: p.ac,
          it: p.i / 75,
          ex: p.ex / 100,
          gl: p.gloss / 100,
          am: p.amb / 40,
          hg: p.hg / 30,
        },
      )
    },
    { also: 'spotlight lamp relief 3d' },
  ),
  def(
    'smoke',
    'Smoke',
    'Render',
    [
      num('dens', 'Density', 0, 100, 55, { unit: '%' }),
      num('sc', 'Scale', 10, 500, 100, { unit: '%', curve: true }),
      num('soft', 'Softness', 0, 100, 40, { unit: '%' }),
      color('c', 'Color', [0.86, 0.88, 0.92]),
      seed(),
    ],
    (t, p, src) => {
      // a patchy cloud, dragged along a swirling current so it pulls out into wisps
      const W = `vec2 cur(vec2 q){ float e=.02; float a=oc(q+vec2(0,e),3)-oc(q-vec2(0,e),3),b=oc(q+vec2(e,0),3)-oc(q-vec2(e,0),3); return vec2(a,-b)/(2.*e); }`,
        u = { sc: ((p.sc / 100) * side(t.c)) / 480, sd: sv(p.seed), sf: p.soft / 100 }
      const a = t.p(
        src,
        `${LIB} uniform float sc,sf; uniform vec2 sd; void main(){ vec2 q=(uv*res+org)/sc/210.+sd; vec2 a=vec2(oc(q+1.7,4),oc(q+vec2(5.2,31.3),4)),b=vec2(oc(q+a*1.5+vec2(1.7,49.2),5),oc(q+a*1.5+vec2(8.3,22.8),5)); float n=.5+.9*oc(q*1.1+b*.95,8); float r=1.-abs(oc(q*1.5+b*1.5+9.,6))*2.4; float m=smoothstep(.12,.78,.5+1.1*oc(q*.55+a*.5+60.,3)); n=n*.86+max(r,0.)*(.05+.34*n)+length(a)*.1; o=vec4(n*mix(.45,1.05,m),0,0,1); }`,
        u,
        { hdr: true },
      )
      const LIC = `${LIB} uniform float sc,k; uniform vec2 sd; ${W} void main(){ vec4 a=textureLod(tex,uv,0.); float w=1.; for(int g=0;g<2;g++){ vec2 u=uv; for(int i=1;i<=10;i++){ vec2 q=(u*res+org)/sc/210.+sd; vec2 v=cur(q*1.1+7.); u+=v*(g==0?1.:-1.)*k*sc*2.3/res; float x=float(i)/10.; a+=textureLod(tex,u,0.)*(1.-x*.8); w+=1.-x*.8; } } o=a/w; }`
      const b = t.p(a, LIC, { ...u, k: 1 }, { hdr: true }),
        d = t.p(b, LIC, { ...u, k: 0.3 }, { hdr: true }),
        e = p.soft > 0 ? t.blur(d, (((p.soft / 100) * p.sc) / 100) * 9) : d
      return t.out(
        src,
        `${LIB}${OVER} uniform sampler2D a; uniform vec3 K; uniform float dn,sf; uniform vec2 lt; void main(){ float n=textureLod(a,uv,0.).r,l=n-textureLod(a,uv+lt/res,0.).r; float x=smoothstep(mix(.75,.02,dn),mix(1.15,.8,dn),n); float al=1.-exp(-x*sqrt(x)*(.8+dn*2.4)); vec3 c=clamp(K*(.72+.3*x+l*2.2),0.,1.); o=over(vec4(c,1.)*al,textureLod(tex,uv,0.)); }`,
        { a: e, K: p.c, dn: p.dens / 100, sf: p.soft / 100, lt: [-5 * u.sc, -7 * u.sc] },
      )
    },
    { makes: true, also: 'fog mist steam vapor' },
  ),
  def(
    'lightning',
    'Lightning',
    'Render',
    [
      point('a', 'Start', [0.42, 0]),
      point('b', 'End', [0.58, 0.95]),
      num('w', 'Thickness', 1, 30, 4, { unit: 'px' }),
      num('jag', 'Jaggedness', 0, 100, 50, { unit: '%' }),
      num('br', 'Branches', 0, 30, 9, { step: 1 }),
      num('glow', 'Glow', 0, 100, 55, { unit: '%' }),
      color('c', 'Color', [0.5, 0.62, 1]),
      seed(),
    ],
    (t, p, src, c) => {
      const r = dice(p.seed),
        A = spot(c, p.a),
        B = spot(c, p.b),
        J = 0.05 + (p.jag / 100) * 0.22,
        g = c.g,
        cv = new OffscreenCanvas(src.w, src.h),
        x = cv.getContext('2d')!
      const bolt = (a: number[], b: number[], j: number) => {
        let ps = [a, b]
        const n = Math.max(3, Math.min(9, Math.ceil(Math.log2(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5 + 2))))
        for (let k = 0, m = j; k < n; k++, m *= 0.92)
          ps = ps.flatMap((q, i) => {
            if (!i) return [q]
            const o = ps[i - 1],
              dx = q[0] - o[0],
              dy = q[1] - o[1],
              h = (r() - 0.5) * m * 1.5,
              s = 0.35 + r() * 0.3
            return [[o[0] + dx * s - dy * h, o[1] + dy * s + dx * h], q]
          })
        return ps
      }
      x.lineCap = x.lineJoin = 'round'
      const draw = (ps: number[][], w: number, thin: number, a: number) => {
        for (let i = 1; i < ps.length; i++) {
          const k = i / ps.length
          x.strokeStyle = `rgba(255,255,255,${a * (1 - thin * k * 0.6)})`
          x.lineWidth = Math.max(0.7, w * (1 - thin * k))
          x.beginPath()
          x.moveTo(ps[i - 1][0], ps[i - 1][1])
          x.lineTo(ps[i][0], ps[i][1])
          x.stroke()
        }
      }
      const grow = (ps: number[][], n: number, w: number, deep: number) => {
        const L = Math.hypot(ps[ps.length - 1][0] - ps[0][0], ps[ps.length - 1][1] - ps[0][1])
        for (let i = 0; i < n; i++) {
          const k = 0.06 + (0.8 * (i + r())) / n,
            j = Math.min(ps.length - 2, Math.floor(k * ps.length)),
            a = ps[j],
            q = ps[Math.min(ps.length - 1, j + 14)],
            an = Math.atan2(q[1] - a[1], q[0] - a[0]) + (r() < 0.5 ? -1 : 1) * (0.35 + r() * 0.75),
            l = L * (1 - k * 0.7) * (0.18 + r() * 0.3),
            e = bolt(a, [a[0] + Math.cos(an) * l, a[1] + Math.sin(an) * l], J * 1.2)
          draw(e, w, 1, deep ? 0.5 : 0.8)
          if (deep < 2 && r() < 0.65) grow(e, 1 + Math.floor(r() * 2.4), w * 0.55, deep + 1)
        }
      }
      const main = bolt(A, B, J)
      draw(main, p.w, 0.35, 1)
      if (p.br >= 1) grow(main, Math.round(p.br), p.w * 0.5, 0)
      const up = g.upload(cv, src.w, src.h),
        s = t.p(up, COPY, {}, { hdr: true })
      g.del(up)
      const G = p.glow / 100,
        b1 = t.blur(s, p.w * 0.9 + 1),
        b2 = t.blur(s, p.w * 3 + 5 + G * 6),
        b3 = t.blur(s, 26 + G * side(c) * 0.11)
      return t.out(
        src,
        `${LIB}${GLOWS} uniform sampler2D s0,b1,b2,b3; uniform vec3 K; uniform float G,sz; void main(){ float a=textureLod(s0,uv,0.).a,x=textureLod(b1,uv,0.).a,y=textureLod(b2,uv,0.).a,z=textureLod(b3,uv,0.).a; vec3 f=mix(K,vec3(1),.82)*a*3.4+mix(K,vec3(1),.35)*x*1.5*(.3+G)+K*y*5.5*G+pow(K,vec3(1.35))*z*22.*G+mix(K,vec3(1),.3)*z*z*160.*G; o=shine(textureLod(tex,uv,0.),f); }`,
        { s0: s, b1, b2, b3, K: p.c, G },
      )
    },
    { makes: true, also: 'thunder bolt electric storm' },
  ),
  def(
    'rays',
    'Light Rays',
    'Render',
    [
      point('ce', 'Center', [0.5, 0.2]),
      num('len', 'Length', 1, 100, 55, { unit: '%' }),
      num('thr', 'Threshold', 0, 100, 55, { unit: '%' }),
      num('a', 'Amount', 0, 300, 100, { unit: '%' }),
      color('c', 'Color', [1, 0.93, 0.8]),
    ],
    (t, p, src, c) => {
      const f = Math.max(src.w, src.h) > 1400 ? 2 : 1,
        s = f > 1 ? t.small(src, f, true) : src,
        ce = spot(c, p.ce).map((v, i) => v / [src.w, src.h][i])
      let cur = t.p(
        s,
        `uniform float th; void main(){ vec4 c=textureLod(tex,uv,0.); float l=max(c.r,max(c.g,c.b)); o=vec4(c.rgb*c.rgb*smoothstep(th,min(1.,th+.4)+.01,l),1.); }`,
        { th: p.thr / 100 },
        { hdr: true },
      )
      // three rounds of 32 reach as far as 32768 samples in one
      const z = Math.log(1 / (1 - clamp(p.len / 100, 0.01, 0.97))) * 1.15
      for (const k of [1 / 1024, 1 / 32, 1]) {
        const n = t.p(
          cur,
          `uniform vec2 ce; uniform float z; void main(){ vec4 a=vec4(0); float w=0.; for(int i=0;i<32;i++){ float x=float(i)/32.,g=exp(-x*1.1); a+=textureLod(tex,ce+(uv-ce)*exp(-z*x),0.)*g; w+=g; } o=a/w; }`,
          { ce, z: z * k },
          { hdr: true },
        )
        t.drop(cur)
        cur = n
      }
      return t.out(
        src,
        `${LIB}${GLOWS} uniform sampler2D r; uniform vec3 K; uniform float a; void main(){ vec4 c=textureLod(tex,uv,0.); vec4 q=shine(c,textureLod(r,uv,0.).rgb*K*a*1.9+(h21(floor(uv*res))-.5)*.004); o=vec4(min(q.rgb,c.a),c.a); }`,
        { r: cur, K: p.c, a: p.a / 100 },
      )
    },
    { also: 'god rays sun beams shine' },
  ),
  def(
    'leak',
    'Light Leak',
    'Render',
    [
      pick(
        'kind',
        'Kind',
        'warm',
        ['warm', 'Warm Edge'],
        ['red', 'Red Burn'],
        ['sun', 'Sunny Corner'],
        ['prism', 'Prism'],
        ['film', 'Film Roll End'],
        ['dream', 'Pastel Haze'],
      ),
      num('a', 'Amount', 0, 200, 90, { unit: '%' }),
      num('sz', 'Size', 20, 250, 100, { unit: '%' }),
      seed(),
    ],
    (t, p, src) => {
      const r = dice(p.seed),
        k = { warm: 0, red: 1, sun: 2, prism: 3, film: 4, dream: 5 }[p.kind as string] ?? 0,
        fl = [r() < 0.5 ? 1 : 0, r() < 0.5 ? 1 : 0]
      return t.out(
        src,
        `${LIB}${GLOWS} uniform float k,a,sz; uniform vec2 sd,fl; float blob(vec2 p,vec2 c,vec2 r){ vec2 q=(p-c)/r/sz; return exp(-dot(q,q)); } void main(){ vec2 as=res/min(res.x,res.y),u=mix(uv,1.-uv,fl),p=u*as,e=as; float n=.5+.7*oc(p*1.1+sd,3),m=.5+.7*oc(p*vec2(.6,1.7)+sd+33.,3); vec3 f=vec3(0);
 if(k<.5){ float x=p.x+(n-.5)*.32; f=vec3(1.,.36,.07)*exp(-pow(max(x,0.)/(.3*sz),1.35))*1.5+vec3(1.,.72,.3)*exp(-max(x,0.)/(.1*sz))*1.5*(.4+m)+vec3(.9,.12,.12)*blob(p,vec2(e.x*.92,e.y*(.15+.5*h21(sd))),vec2(.42,.6))*.55*m; }
 else if(k<1.5){ float x=p.y+(n-.5)*.4; f=vec3(1.,.07,.025)*exp(-pow(max(x,0.)/(.36*sz),1.6))*1.9*(.5+.8*m)+vec3(1.,.5,.12)*exp(-max(x,0.)/(.08*sz))*1.3+vec3(1.,.1,.05)*blob(p,vec2(e.x*.1,e.y*.8),vec2(.3,.5))*.5*n; }
 else if(k<2.5){ vec2 q=p-vec2(-.03,-.05); float d=length(q)/sz,g=atan(q.y,q.x+1e-5); float b=.55+.75*vn(vec2(g*9.+sd.x,2.))*vn(vec2(g*23.+sd.y,5.)); f=vec3(1.,.93,.72)*exp(-d*d*14.)*2.8+vec3(1.,.66,.26)*exp(-d*2.3)*1.45*b+vec3(1.,.38,.16)*exp(-d*1.15)*.42; }
 else if(k<3.5){ float g=.55+h21(sd)*.35; vec2 v=vec2(cos(g),sin(g)); float x=dot(p,v)-(.35+.4*h21(sd+3.))*e.x-(n-.5)*.09,w=.17*sz; vec3 c=clamp(abs(mod((x/w*.42+.5)*4.6+vec3(0,4,2),6.)-3.)-1.,0.,1.); f=c*exp(-x*x/(w*w)*1.7)*(.45+.65*smoothstep(-.5,.9,dot(p,vec2(-v.y,v.x))+n-.5))*1.15; x-=.42*sz; w*=.45; c=clamp(abs(mod((x/w*.42+.5)*4.6+vec3(0,4,2),6.)-3.)-1.,0.,1.); f+=c*exp(-x*x/(w*w)*1.7)*.4*m; }
 else if(k<4.5){ float x=p.x-(.26+(n-.5)*.22+gn(vec2(p.y*7.,1.)+sd)*.018)*sz; f=vec3(1.,.94,.78)*(1.-smoothstep(-.16,-.02,x))*5.+vec3(1.,.55,.1)*(1.-smoothstep(-.09,.05,x))*2.2+vec3(1.,.13,.02)*exp(-pow(max(x+.02,0.)/.17,1.2))*1.5*step(-.4,x); }
 else { f=vec3(1.,.42,.62)*blob(p,vec2(e.x*.08,e.y*.2),vec2(.62))*.75+vec3(.32,.62,1.)*blob(p,vec2(e.x*.95,e.y*.75),vec2(.7))*.7+vec3(1.,.78,.42)*blob(p,vec2(e.x*.65,e.y*.02),vec2(.55,.4))*.65; f*=.6+.8*n; }
 vec4 c=textureLod(tex,uv,0.); o=shine(c,max(f*a+(h21(floor(uv*res))-.5)*.006,0.)); o=vec4(min(o.rgb,c.a),c.a); }`,
        { k, a: p.a / 100, sz: p.sz / 100, sd: sv(p.seed), fl },
      )
    },
    { also: 'film burn retro sun' },
  ),
  def(
    'bokeh',
    'Bokeh Lights',
    'Render',
    [
      num('n', 'Count', 1, 300, 60, { step: 1, curve: true }),
      num('size', 'Size', 1, 60, 11, { unit: '%' }),
      num('var', 'Size Variation', 0, 100, 60, { unit: '%' }),
      num('blur', 'Blur', 0, 100, 20, { unit: '%' }),
      num('br', 'Brightness', 0, 200, 90, { unit: '%' }),
      pick('sh', 'Shape', 'round', ['round', 'Round'], ['hex', 'Hexagon'], ['heart', 'Heart'], ['star', 'Star']),
      color('a', 'First Color', [1, 0.72, 0.36]),
      color('b', 'Second Color', [1, 0.36, 0.5]),
      color('c', 'Third Color', [0.4, 0.66, 1]),
      seed(),
    ],
    (t, p, src, c) => {
      const r = dice(p.seed),
        m = t.p(src, `void main(){ o=vec4(0); }`, {}, { hdr: true }),
        W = src.w,
        H = src.h,
        S = side(c),
        mvp = new Float32Array([2 / W, 0, 0, 0, 0, 2 / H, 0, 0, 0, 0, 1, 0, -1, -1, 0, 1]),
        sh = { round: 0, hex: 1, heart: 2, star: 3 }[p.sh as string] ?? 0,
        cs = [p.a, p.b, p.c] as number[][]
      for (let i = 0; i < p.n; i++) {
        const x = r() * c.dw - c.x,
          y = r() * c.dh - c.y,
          R = ((S * p.size) / 200) * (1 + ((r() ** 2 * 1.7 - 0.75) * p.var) / 100),
          k = cs[Math.floor(r() * 3)],
          q = r(),
          far = R * 1.25 + 2,
          so = clamp((p.blur / 100) * (0.6 + r() * 0.8), 0.012, 1),
          a = ((0.12 + 0.55 * r() * r()) * p.br) / 100,
          h = [r(), r(), r()].map((v, j) => k[j] * (0.82 + 0.3 * v))
        c.g.quad(
          `uniform vec2 ce; uniform float R,sf,a,sh; uniform vec3 K; void main(){ vec2 q=(uv-ce)/R; float d=length(q); if(sh>.5&&sh<1.5){ float g=atan(q.y,q.x+1e-5)+.26; d*=cos(floor(.5+g/(PI/3.))*PI/3.-g)*1.06; } else if(sh>1.5&&sh<2.5){ q=vec2(abs(q.x),-q.y+.12)*1.12; d=q.x+q.y>1.?sqrt(dot(q-vec2(.25,.75),q-vec2(.25,.75)))-.3536:sqrt(min(dot(q-vec2(0,1),q-vec2(0,1)),dot(q-.5*max(q.x+q.y,0.),q-.5*max(q.x+q.y,0.))))*sign(q.x-q.y); d=1.+d*1.35; } else if(sh>2.5){ float g=atan(q.x,1e-5-q.y),n=2.*PI/5.; g=abs(mod(g+n*.5,n)-n*.5); d*=(sin(g)*.82+cos(g)*.62)*1.5; } float e=max(sf,1.6/R); float in1=1.-smoothstep(1.-e,1.+e*.25,d); float rq=(d-(1.-e*1.1))/(.05+e*.55),rim=exp(-rq*rq)*in1; o=vec4(K*a*(in1*(.62+.2*d*d)+rim*.55*(1.-sf*.7)),0.); }`,
          { mvp, rect: [x - far, y - far, x + far, y + far], ce: [x, y], R, sf: so, a, sh, K: h.map(v => v + (1 - v) * q * 0.15) },
          m,
          'add',
        )
      }
      return t.out(src, `${LIB}${GLOWS} uniform sampler2D m; void main(){ o=shine(textureLod(tex,uv,0.),textureLod(m,uv,0.).rgb*1.6); }`, {
        m,
      })
    },
    { makes: true, also: 'lights blur circles party' },
  ),
  def(
    'snow',
    'Snow',
    'Render',
    [
      num('a', 'Amount', 0, 100, 45, { unit: '%' }),
      num('size', 'Flake Size', 10, 400, 100, { unit: '%', curve: true }),
      angle('dir', 'Wind Direction', 255),
      num('wind', 'Motion', 0, 100, 6, { unit: '%' }),
      num('blur', 'Depth Blur', 0, 100, 45, { unit: '%' }),
      seed(),
    ],
    (t, p, src, c) =>
      t.out(
        src,
        `${LIB}${OVER} uniform float a,sz,mo,bl; uniform vec2 v,sd; void main(){ vec2 P=(uv*res+org); float A=0.; for(int l=0;l<9;l++){ float f=float(l),z=f/8.,cell=mix(13.,150.,z*z)*sz,dn=a*mix(1.,.5,z); vec2 q=P/cell+sd+f*41.; vec2 i=floor(q); for(int k=0;k<4;k++){ vec2 e=i+vec2(k%2,k/2)-step(fract(q),vec2(.5)); vec2 h=h22(e+f*7.); if(h21(e*1.3+f*3.+sd)>dn) continue; vec2 w=(q-e-.25-.5*h)*cell; float r=cell*mix(.075,.135,h.y)*(1.-.35*z); float al=dot(w,v),L=r*mo*5.; w-=v*clamp(al,-L,L); w*=1.+.22*vec2(gn(w/r*1.4+h*50.),gn(w/r*1.4+h*90.)); float d=length(w)/r,s0=mix(.45,1.,clamp(abs(z-.35)*1.7,0.,1.)*bl+.15); A=1.-(1.-A)*(1.-(1.-smoothstep(1.-s0,1.+s0*.45,d))*mix(.95,.62,abs(z-.35)*bl)*(1./(1.+mo*2.))*mix(.7,1.,smoothstep(0.,.3,z))); } } o=over(vec4(vec3(1),1.)*min(A,1.),textureLod(tex,uv,0.)); }`,
        { a: p.a / 100, sz: ((p.size / 100) * side(c)) / 700, mo: p.wind / 100, bl: p.blur / 100, v: dir(p.dir), sd: sv(p.seed) },
      ),
    { makes: true, also: 'winter flakes weather' },
  ),
  def(
    'rain',
    'Rain',
    'Render',
    [
      num('a', 'Amount', 0, 100, 50, { unit: '%' }),
      num('size', 'Drop Length', 10, 400, 100, { unit: '%', curve: true }),
      angle('dir', 'Direction', 258),
      num('blur', 'Softness', 0, 100, 25, { unit: '%' }),
      num('op', 'Brightness', 0, 100, 60, { unit: '%' }),
      color('c', 'Color', [0.86, 0.92, 1]),
      seed(),
    ],
    (t, p, src, c) =>
      t.out(
        src,
        `${LIB}${OVER} uniform float a,sz,U,bl,op; uniform vec2 v,sd; uniform vec3 K; void main(){ vec2 P=(uv*res+org); float A=0.; for(int l=0;l<8;l++){ float f=float(l),z=f/7.; vec2 cell=vec2(mix(5.,34.,z*z),mix(46.,300.,z)*sz)*U; float tl=(f-3.5)*.012; vec2 w=normalize(v+vec2(-v.y,v.x)*tl); vec2 q=vec2(dot(P,vec2(-w.y,w.x)),dot(P,w))/cell; float cx=floor(q.x); q.y+=h11(cx+f*31.+sd.x)*57.+sd.y; vec2 i=vec2(cx,floor(q.y)),h=h22(i+f*17.+sd); if(h.x>a*mix(1.,.55,z)) continue; vec2 e=q-i; float ln=.35+.6*h.y; float y=(e.y-(1.-ln)*h21(i+5.))/ln; if(y<0.||y>1.) continue; float wd=mix(.55,1.5,z)*U*(1.+bl*2.4*z)+.25; float x=(e.x-.5-(h21(i+9.)-.5)*.6)*cell.x; float b=exp(-x*x/(wd*wd))*smoothstep(0.,.5,y)*(1.-smoothstep(.93,1.,y)); A=1.-(1.-A)*(1.-b*mix(.34,.72,z)*(.55+.6*h21(i+2.))/(1.+bl*z*1.4)); } float mist=(.5+.6*oc(P/U/260.+sd,4))*.1*a; o=over(vec4(K,1.)*clamp(A*op*1.25+mist*op,0.,1.),textureLod(tex,uv,0.)); }`,
        { a: p.a / 100, sz: p.size / 100, U: side(c) / 700, bl: p.blur / 100, op: p.op / 100, K: p.c, v: dir(p.dir), sd: sv(p.seed) },
      ),
    { makes: true, also: 'storm weather water drops' },
  ),
  def(
    'stars',
    'Star Field',
    'Render',
    [
      num('dens', 'Density', 0, 100, 50, { unit: '%' }),
      num('br', 'Brightness', 0, 200, 100, { unit: '%' }),
      num('neb', 'Nebula', 0, 100, 45, { unit: '%' }),
      color('c', 'Nebula Color', [0.45, 0.3, 0.95]),
      color('c2', 'Second Color', [0.95, 0.35, 0.5]),
      yes('sky', 'Dark Sky', true),
      seed(),
    ],
    (t, p, src, c) =>
      t.out(
        src,
        `${LIB}${GLOWS} uniform float dn,br,nb,sky,U; uniform vec2 sd; uniform vec3 K,K2; void main(){ vec2 P=(uv*res+org)/U; vec3 f=vec3(0); vec2 q=P/330.+sd; vec2 w=vec2(oc(q+3.,5),oc(q+53.,5)); float n=.5+.95*oc(q*1.05+w*1.25,8),m=.5+.95*oc(q*1.4+w*.8+19.,7),dk=smoothstep(.42,.86,.5+1.05*oc(q*1.7+w*1.6+71.,7)); float g=pow(smoothstep(.36,1.02,n),1.7),hh=pow(smoothstep(.45,1.05,m),2.); float lane=1.-dk*.82; f+=(K*g*1.05+K2*hh*g*1.7+mix(K,vec3(.7,.85,1.),.6)*pow(g,3.)*1.1)*lane*nb*1.5; f+=vec3(.012,.016,.032)*sky*(.6+n*.8);
 float boost=1.+g*1.2*nb; for(int l=0;l<5;l++){ float x=float(l),cell=mix(7.,95.,x*x/16.); vec2 z=P/cell+sd+x*29.,i=floor(z); for(int k=0;k<4;k++){ vec2 e=i+vec2(k%2,k/2)-step(fract(z),vec2(.5)),h=h22(e+x*3.); float mag=h21(e*1.7+x*11.+sd); if(mag>dn*mix(.62,.34,x/4.)*boost) continue; vec2 d=(z-e-.2-.6*h)*cell*U; float b=pow(h21(e+77.),3.)*.9+.1,r=mix(.55,1.35,x/4.)*(.75+.5*b)*max(U,.8); float tp=h21(e+31.); vec3 sc=tp<.35?vec3(.68,.8,1.):tp<.75?vec3(1.):tp<.92?vec3(1.,.86,.62):vec3(1.,.62,.42); float dd=dot(d,d); float s0=exp(-dd/(r*r))*(1.1+2.2*b); if(l>2){ float R=sqrt(dd); s0+=b*.32/(1.+dd/(r*r*3.))*step(R,cell*U*.45)*(1.-R/(cell*U*.45)); vec2 a=abs(d); if(l>3) s0+=b*b*(exp(-a.y/(.4*U+.2))*exp(-a.x/(7.*U))+exp(-a.x/(.4*U+.2))*exp(-a.y/(7.*U)))*1.3; } f+=sc*s0*br*(l==0?.42:.85); } }
 vec4 c=textureLod(tex,uv,0.); if(sky>.5) c=vec4(0,0,0,1); o=shine(c,f+(h21(floor(uv*res))-.5)*.008); }`,
        { dn: p.dens / 100, br: p.br / 100, nb: p.neb / 100, sky: !!p.sky, U: side(c) / 600, K: p.c, K2: p.c2, sd: sv(p.seed) },
      ),
    { makes: true, also: 'space galaxy night sky universe' },
  ),
]
