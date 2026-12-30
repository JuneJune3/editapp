import { angle, num, pick, seed, yes, type FilterDef } from './kit'
import { col, def, dir, EDGE, flowOf, LIB, lic, paint, sv } from './tools'

export const STYLIZE: FilterDef[] = [
  def(
    'diffuse',
    'Diffuse',
    'Stylize',
    [
      pick('md', 'Mode', 'normal', ['normal', 'Normal'], ['dark', 'Darken Only'], ['light', 'Lighten Only'], ['flow', 'Anisotropic']),
      num('r', 'Spread', 1, 20, 2, { step: 1, unit: 'px' }),
      seed(),
    ],
    (t, p, src) => {
      if (p.md === 'flow') {
        const f = flowOf(t, src, 2.5),
          a = lic(t, src, f, 3 + p.r * 2),
          b = lic(t, a, f, 2 + p.r)
        return t.out(
          b,
          `${LIB} uniform sampler2D a; void main(){ vec4 c=textureLod(tex,uv,0.); vec3 e=vec3(0); for(int i=0;i<4;i++) e+=textureLod(tex,uv+vec2(i<2?float(i)*2.-1.:0.,i<2?0.:float(i)*2.-5.)/res,0.).rgb; o=vec4(clamp(c.rgb+(c.rgb-e*.25)*1.1,0.,c.a),c.a); }`,
          { a },
        )
      }
      return t.out(
        src,
        `${LIB} uniform float r,md; uniform vec2 sd; void main(){ vec2 d=floor(uv*res+org)+sd; vec2 v=floor((h22(d)*2.-1.)*(r+.499)+.5); vec4 c=textureLod(tex,uv,0.),q=textureLod(tex,uv+v/res,0.); float a=lum(un(c).rgb),b=lum(un(q).rgb); bool k=md<.5||(md<1.5?b<a:b>a); o=k?q:c; if(md>.5) o=vec4(un(o).rgb*c.a,c.a); }`,
        { r: p.r, md: { normal: 0, dark: 1, light: 2 }[p.md as string] ?? 0, sd: sv(p.seed) },
      )
    },
    { grow: p => (p.md === 'normal' ? p.r + 1 : 0), also: 'scatter frosted spray' },
  ),
  def(
    'emboss',
    'Emboss',
    'Stylize',
    [
      angle('a', 'Angle', 135),
      num('h', 'Height', 1, 100, 3, { step: 1, unit: 'px', curve: true }),
      num('k', 'Amount', 1, 500, 100, { step: 1, unit: '%', curve: true }),
    ],
    (t, p, src) =>
      t.out(
        src,
        `${LIB} uniform vec2 v; uniform float k; void main(){ vec4 c=textureLod(tex,uv,0.),a=textureLod(tex,uv-v/res*.5,0.),b=textureLod(tex,uv+v/res*.5,0.); vec3 d=(a.rgb-b.rgb)*k; d=mix(vec3(lum(d)),d,.55); o=vec4(clamp(.5+d,0.,1.)*c.a,c.a); }`,
        { v: dir(p.a, p.h), k: p.k / 100 },
      ),
    { also: 'relief stamp metal' },
  ),
  def(
    'extrude',
    'Extrude',
    'Stylize',
    [
      pick('md', 'Type', 'blocks', ['blocks', 'Blocks'], ['pyr', 'Pyramids']),
      num('n', 'Size', 2, 255, 24, { step: 1, unit: 'px', curve: true }),
      num('dp', 'Depth', 1, 255, 40, { step: 1, unit: 'px', curve: true }),
      pick('by', 'Depth From', 'random', ['random', 'Random'], ['level', 'Brightness']),
      yes('solid', 'Solid Front Faces'),
      seed(),
    ],
    (t, p, src) => {
      // looks down the line of sight at each spot: the first block it meets, from the top down, is what shows
      const n = Math.max(3, p.n),
        b = t.blur(src, n * 0.3)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform float n,H,md,lv,so,U,stp; uniform vec2 sd; vec2 ce; float tall(vec2 i){ float r=lv>.5?lum(textureLod(b,clamp((i+.5)*n/res,0.,1.),0.).rgb):h21(i+sd); return .12+.88*r; }
float hf(vec2 g,out vec2 i){ i=floor(g/n); float h=tall(i); if(md>.5){ vec2 f=abs(fract(g/n)-.5)*2.; h*=1.-max(f.x,f.y); } return h; }
vec4 look(vec2 p){ vec2 i; float hit=0.,pr=1.; vec2 g=p; float found=0.; for(int k=0;k<=44;k++){ if(float(k)>stp) break; float h=1.-float(k)/stp; g=ce+(p-ce)/(1.+h*H/U); if(hf(g,i)>=h-1e-4){ hit=h; found=1.; break; } pr=h; } if(found>.5&&pr>hit){ float lo=hit,hi=pr; for(int k=0;k<5;k++){ float m=(lo+hi)*.5; vec2 j; if(hf(ce+(p-ce)/(1.+m*H/U),j)>=m) lo=m; else hi=m; } hit=lo; g=ce+(p-ce)/(1.+hit*H/U); hf(g,i); }
 vec4 bl=textureLod(b,clamp((i+.5)*n/res,0.,1.),0.),im=textureLod(tex,clamp(g/res,0.,1.),0.); vec2 f=g/n-i-.5; float top=tall(i); vec4 c; if(md>.5){ float sh=abs(f.x)>abs(f.y)?(f.x>0.?.62:.95):(f.y>0.?.78:1.18); c=vec4(mix(bl.rgb,im.rgb,so>.5?0.:.55)*sh*(.8+.3*hit),bl.a); } else if(hit>top-.03){ c=so>.5?bl:im; } else { float sh=abs(f.x)>abs(f.y)?(f.x>0.?.5:.72):(f.y>0.?.36:.86); c=vec4(bl.rgb*sh*(.55+.45*hit/top),bl.a); } return vec4(min(c.rgb,c.a),c.a); }
void main(){ ce=res*.5; vec2 p=uv*res; if(lv>.5){ o=(look(p+vec2(.25,.12))+look(p-vec2(.25,.12)))*.5; return; } o=(look(p+vec2(.25,.12))+look(p+vec2(-.12,.25))+look(p+vec2(-.25,-.12))+look(p+vec2(.12,-.25)))*.25; }`,
        {
          b,
          n,
          H: p.dp,
          U: Math.max(src.w, src.h) * 0.5,
          md: p.md === 'pyr',
          lv: p.by === 'level',
          stp: p.by === 'level' ? 24 : 44,
          so: !!p.solid,
          sd: sv(p.seed),
        },
      )
    },
    { also: '3d cubes blocks pyramids' },
  ),
  def(
    'findedges',
    'Find Edges',
    'Stylize',
    [],
    (t, _p, src) => {
      const b = t.blur(src, 0.6)
      return t.out(
        src,
        `${LIB}${EDGE} uniform sampler2D b; void main(){ float a=textureLod(tex,uv,0.).a; vec3 e=edge3(b,uv,1.); o=vec4(clamp(1.-e*1.15,0.,1.)*a,a); }`,
        { b },
      )
    },
    { also: 'outline drawing lines' },
  ),
  def(
    'glowedges',
    'Glowing Edges',
    'Stylize',
    [num('w', 'Edge Width', 1, 14, 2), num('br', 'Edge Brightness', 0, 20, 7), num('sm', 'Smoothness', 1, 15, 5)],
    (t, p, src) => {
      const b = t.blur(src, 0.3 + p.sm * 0.28),
        e = t.p(
          b,
          `${LIB}${EDGE} uniform float w; void main(){ vec3 e=edge3(tex,uv,max(1.,w*.5)); float m=max(e.r,max(e.g,e.b)); o=vec4(e*smoothstep(.04,.22,m),1.); }`,
          { w: p.w },
          { hdr: true },
        ),
        g = t.blur(e, 1.5 + p.w * 1.3)
      return t.out(
        src,
        `${LIB} uniform sampler2D e,g; uniform float k; void main(){ float a=textureLod(tex,uv,0.).a; vec3 c=textureLod(e,uv,0.).rgb,h=textureLod(g,uv,0.).rgb; c=c*k+h*k*.55; c=mix(c,vec3(max(c.r,max(c.g,c.b))),smoothstep(1.,2.6,max(c.r,max(c.g,c.b)))*.5); o=vec4(clamp(1.-exp(-c*1.25),0.,1.)*a,a); }`,
        { e, g, k: p.br / 7 },
      )
    },
    { gallery: true, also: 'neon outline' },
  ),
  def(
    'oilpaint',
    'Oil Paint',
    'Stylize',
    [
      num('st', 'Stylization', 0.1, 10, 4, { step: 0.1 }),
      num('cl', 'Cleanliness', 0, 10, 5, { step: 0.1 }),
      num('sc', 'Scale', 0.1, 10, 1, { step: 0.1 }),
      num('br', 'Bristle Detail', 0, 10, 5, { step: 0.1 }),
      yes('lit', 'Lighting', true),
      angle('a', 'Light Angle', 120),
      num('sh', 'Shine', 0, 10, 1.2, { step: 0.1 }),
    ],
    (t, p, src) => {
      // strokes follow the shapes: flatten into patches, pull the paint along the flow, then draw hairs of the brush the same way
      const fl = flowOf(t, src, 1.4 + p.cl * 0.75),
        k1 = paint(t, src, fl, 2.2 + p.st * 0.75, 7),
        k2 = p.st > 2 ? paint(t, k1, fl, 2 + p.st * 0.5, 9) : k1,
        a = lic(t, k2, fl, 1 + p.st * 1.7)
      if (k1 !== k2) t.drop(k1)
      t.drop(k2)
      const hz = 0.45 + p.sc * 0.75,
        n0 = t.p(
          src,
          `${LIB} uniform float z; void main(){ vec2 d=uv*res+org; float n=gn(d/z*.62)*.62+gn(d/z*.29+7.)*.55+gn(d/z*1.3+31.)*.22; o=vec4(.5+.5*n,0,0,1); }`,
          { z: hz },
          { hdr: true },
        ),
        n1 = lic(t, n0, fl, 7 + p.st * 2.6 + p.sc * 4, { hdr: true }),
        n2 = lic(t, n1, fl, 4 + p.st * 1.1 + p.sc * 2, { hdr: true })
      t.drop(n0, n1)
      return t.out(
        a,
        `${LIB} uniform sampler2D n; uniform vec2 l; uniform float br,sh,lit; float H(vec2 u){ return (textureLod(n,u,0.).r-.5)*br*3.4+lum(textureLod(tex,u,0.).rgb)*.55; } void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 e=1./res; vec3 c=q.rgb; vec3 m=c*4.; float w=4.; for(int i=0;i<4;i++){ vec2 v=vec2(i<2?float(i)*2.-1.:0.,i<2?0.:float(i)*2.-5.)*1.5; m-=un(textureLod(tex,uv+v*e,0.)).rgb; } c+=m*.16; float b=(textureLod(n,uv,0.).r-.5); c=setl(c,lum(c)*(1.+b*br*.75)+b*br*.05);
 if(lit>.5){ vec2 g=vec2(H(uv+vec2(e.x,0))-H(uv-vec2(e.x,0)),H(uv+vec2(0,e.y))-H(uv-vec2(0,e.y)))*2.2; vec3 N=normalize(vec3(-g,1.)); vec3 L=normalize(vec3(l,.9)); float df=dot(N,L)-L.z,sp=pow(max(0.,dot(N,normalize(L+vec3(0,0,1)))),22.)-pow(L.z*.5+.5,11.); c*=1.+df*.42*min(sh,4.)*.62; c+=max(sp,0.)*sh*.17*(.35+.65*lum(c)); } o=vec4(clamp(c,0.,1.)*q.a,q.a); }`,
        { n: n2, l: dir(p.a), br: p.br / 5, sh: p.sh, lit: !!p.lit },
      )
    },
    { also: 'painting brush strokes canvas artistic' },
  ),
  def('solarize', 'Solarize', 'Stylize', [], (t, _p, src) => t.out(src, col(`c=mix(c,1.-c,step(.50196,c));`)), { also: 'negative invert' }),
  def(
    'tiles',
    'Tiles',
    'Stylize',
    [
      num('n', 'Number of Tiles', 1, 99, 10, { step: 1 }),
      num('off', 'Maximum Offset', 1, 99, 10, { step: 1, unit: '%' }),
      pick(
        'fill',
        'Fill Empty Area With',
        'bg',
        ['bg', 'Background Color'],
        ['fg', 'Foreground Color'],
        ['inv', 'Inverse Image'],
        ['same', 'Unaltered Image'],
        ['clear', 'Clear'],
      ),
      seed(),
    ],
    (t, p, src, c) =>
      t.out(
        src,
        `${LIB} uniform float n,k,fl; uniform vec2 sd; uniform vec3 K; vec4 at(vec2 p){ vec4 c0=T(p); vec2 i=floor(p/n); vec4 r=fl<2.5?vec4(fl>1.5?1.-un(c0).rgb:K,1.)*c0.a:fl<3.5?c0:vec4(0); float m=-1.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 e=i+vec2(x,y); vec2 v=(h22(e+sd)*2.-1.)*k*n,q=p-v; if(floor(q/n)==e){ float h=h21(e+sd+5.); if(h>m){ m=h; r=T(q); } } } return r; } void main(){ vec2 p=uv*res; o=(at(p+vec2(.25,.25))+at(p+vec2(-.25,.25))+at(p+vec2(.25,-.25))+at(p-.25))*.25; }`,
        {
          n: src.h / Math.round(p.n),
          k: p.off / 100,
          fl: { bg: 0, fg: 1, inv: 2, same: 3, clear: 4 }[p.fill as string] ?? 0,
          K: p.fill === 'fg' ? c.fg : c.bg,
          sd: sv(p.seed),
        },
      ),
    { also: 'mosaic squares shift' },
  ),
  def(
    'contour',
    'Trace Contour',
    'Stylize',
    [num('l', 'Level', 0, 255, 128, { step: 1 }), pick('e', 'Edge', 'upper', ['lower', 'Lower'], ['upper', 'Upper'])],
    (t, p, src) => {
      const b = t.blur(src, 0.7)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform float l,sg; void main(){ float a=textureLod(tex,uv,0.).a; vec3 q=un(textureLod(b,uv,0.)).rgb-l,m=vec3(0); for(int i=0;i<4;i++){ vec2 v=vec2(i<2?float(i)*2.-1.:0.,i<2?0.:float(i)*2.-5.); vec4 z=textureLod(b,uv+v/res,0.); vec3 w=(z.a>.01?z.rgb/z.a:q+l)-l; m=max(m,step(q*w,vec3(0))*step(vec3(0),q*sg)*step(vec3(1e-4),abs(q-w))); } o=vec4((1.-m)*a,a); }`,
        { b, l: p.l / 255 + 0.0007, sg: p.e === 'upper' ? 1 : -1 },
      )
    },
    { also: 'outline map lines' },
  ),
  def(
    'wind',
    'Wind',
    'Stylize',
    [
      pick('md', 'Method', 'wind', ['wind', 'Wind'], ['blast', 'Blast'], ['stagger', 'Stagger']),
      pick('dir', 'Direction', 'right', ['right', 'From the Right'], ['left', 'From the Left']),
      num('k', 'Strength', 10, 300, 100, { unit: '%' }),
      seed(),
    ],
    (t, p, src) => {
      // each row gets gusts of its own length; bright pixels are torn off along them
      return t.out(
        src,
        `${LIB} uniform float k,md,sg; uniform vec2 sd; void main(){ vec2 d=floor(uv*res+org); vec4 c=textureLod(tex,uv,0.); float l0=lum(c.rgb),a=c.a; vec4 r=c; float row=d.y; float gs=md<.5?44.:md<1.5?110.:48.; float bk=floor(d.x/(gs*1.7)+h11(row+sd.x)*9.); float ln=gs*k*pow(h21(vec2(row,sd.y)),md<.5?1.3:.8)*(.4+.6*h21(vec2(row,bk+sd.x))); if(md>1.5) ln*=step(.35,h21(vec2(row,sd.x+3.))); float m=0.; vec4 b=c; for(int i=1;i<=48;i++){ float x=float(i)/48.*ln; if(x<float(i)*.02) break; vec4 q=textureLod(tex,uv+vec2(sg*x/res.x,0),0.); float dl=lum(q.rgb)-l0+(q.a-a)*.3; float g=dl*pow(1.-float(i)/49.,md<1.5&&md>.5?.35:.8); if(g>m){ m=g; b=q; } } float w=smoothstep(.01,.09,m)*clamp(m*5.,0.,1.); if(md>1.5){ vec4 z=textureLod(tex,uv+vec2(sg*ln*.35/res.x,0),0.); r=z; w*=.8; r=mix(r,b,w); } else r=mix(c,b,w*(md>.5?1.:.9)); o=vec4(min(r.rgb,r.a),r.a); }`,
        { k: p.k / 100, md: { wind: 0, blast: 1, stagger: 2 }[p.md as string] ?? 0, sg: p.dir === 'left' ? -1 : 1, sd: sv(p.seed) },
      )
    },
    { grow: () => 0, also: 'speed streaks blow' },
  ),
  def(
    'glitch',
    'Glitch',
    'Stylize',
    [
      num('n', 'Block Size', 2, 300, 34, { step: 1, unit: 'px', curve: true }),
      num('a', 'Amount', 0, 100, 45, { unit: '%' }),
      num('cs', 'Color Split', 0, 100, 7, { unit: 'px' }),
      num('ln', 'Lines', 0, 100, 25, { unit: '%' }),
      seed(),
    ],
    (t, p, src) =>
      t.out(
        src,
        `${LIB} uniform float n,a,cs,ln; uniform vec2 sd; void main(){ vec2 p=uv*res; float y=p.y+sd.x*3.; float r=floor(y/(n*.5)),b=floor(y/(n*1.9)+.3*h11(floor(y/(n*3.7)))); float on=step(1.-a*.55,h21(vec2(b,sd.y))); float dx=0.; dx+=(h21(vec2(r,sd.x))-.5)*2.*on*step(.45,h21(vec2(r,sd.x+9.)))*a*n*3.2; float th=floor(y/max(2.,n*.09)); dx+=(h21(vec2(th,sd.y+3.))-.5)*step(1.-a*.10,h21(vec2(th,sd.x+5.)))*n*2.2; vec2 bl=floor(vec2(p.x+sd.y,y)/vec2(n*2.6,n*.62)); float bo=step(1.-a*.13,h21(bl+sd)); vec2 q=p+vec2(dx,0); q+=(h22(bl+sd.yx)-.5)*bo*n*vec2(5.,2.); float e=cs*(1.+on*1.6+bo*2.); vec2 u=vec2(1,0)*e; vec4 A=T(mod(q+u,res)),B=T(mod(q,res)),C=T(mod(q-u,res)); vec4 c=vec4(A.r,B.g,C.b,max(A.a,max(B.a,C.a))); float hb=h21(bl+sd+77.); if(bo>.5&&hb<.3){ vec3 z=floor(un(c).rgb*3.+.5)/3.; c.rgb=mix(z.gbr,1.-z,step(.15,hb))*c.a; } float l=step(1.-ln*.12,h21(vec2(floor(y/2.),sd.x+21.))); c.rgb=mix(c.rgb,vec3(h21(vec2(floor(p.x/3.),floor(y/2.))))*c.a,l*.55*step(.3,h21(vec2(floor(p.x/(n*4.)),floor(y/2.)+3.)))); c.rgb*=1.-ln*.22*step(.5,fract(y*.25)); o=vec4(clamp(c.rgb,0.,c.a),c.a); }`,
        { n: p.n, a: p.a / 100, cs: p.cs, ln: p.ln / 100, sd: sv(p.seed) },
      ),
    { also: 'digital error vhs broken' },
  ),
  def(
    'scanlines',
    'Scan Lines',
    'Stylize',
    [
      num('n', 'Size', 2, 60, 4, { unit: 'px' }),
      num('k', 'Strength', 0, 100, 45, { unit: '%' }),
      num('rgb', 'Color Mask', 0, 100, 20, { unit: '%' }),
      num('gl', 'Glow', 0, 100, 25, { unit: '%' }),
    ],
    (t, p, src) => {
      const b = t.blur(src, p.n * 0.9 + 1)
      return t.out(
        src,
        `${LIB} uniform sampler2D b; uniform float n,k,m,g; void main(){ vec4 q=un(textureLod(tex,uv,0.)); vec2 d=uv*res+org; vec3 c=lin(q.rgb)+lin(un(textureLod(b,uv,0.)).rgb)*g*.6; float l=lum(gam(c)); float w=.5-.5*cos(d.y/n*2.*PI); w=mix(w,1.,l*l*.45); c*=mix(1.,.16+1.5*w,k); float x=mod(floor(d.x/max(1.,n/4.)),3.); vec3 z=vec3(x<.5,x>.5&&x<1.5,x>1.5); c*=mix(vec3(1),.35+1.95*z,m); o=vec4(clamp(gam(c),0.,1.)*q.a,q.a); }`,
        { b, n: p.n, k: p.k / 100, m: p.rgb / 100, g: p.gl / 100 },
      )
    },
    { also: 'crt tv monitor retro' },
  ),
]
