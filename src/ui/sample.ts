import { mkKey } from '../core/anim'
import { mkEffect, mkLayer, mkProject, pr } from '../core/factory'
import type { Project } from '../core/types'
/** A small project made only of text and shapes, so there is something to take apart before importing clips. */
export function sampleProject(): Project {
  const p = mkProject('Example', { w: 1080, h: 1350, fps: 30, dur: 8, bg: [0.04, 0.04, 0.07] }), c = p.comps[p.order[0]]
  c.markers = Array.from({ length: 16 }, (_, i) => ({ t: i * 0.5, kind: 'beat' as const }))
  const cam = mkLayer('camera', c, { name: 'Camera' }); cam.p.pos = { v: 0, k: [mkKey(0, [-700, 250, -1700], [0.3, 0, 0.2, 1]), mkKey(4, [1500, 900, -1500], [0.3, 0, 0.2, 1]), mkKey(8, [540, 675, -1500])] }
  const title = mkLayer('text', c, { name: 'Title', in: 0.5, start: 0.5, out: 8, motionBlur: true }); Object.assign(title.text!, { text: 'MAKE IT\nMOVE', font: 'Anton', weight: 400, animIn: 'Pop', animInDur: 0.8, animOut: 'Blur', animOutDur: 0.5 }); title.p.size = pr(260); title.p.lead = pr(105); title.effects = [mkEffect('dglow', { thr: 30, exp: 0.6, tint: [1, 0.55, 0.4] })]
  const shake = mkLayer('adjust', c, { name: 'Beat shake', in: 4, start: 4, out: 5, motionBlur: true }); shake.effects = [mkEffect('shake', { amp: 90, freq: 13, zoom: 14, rot: 4, decay: 5 }), mkEffect('rgb', { amt: 10, radial: true })]
  const cards = ([[[1, 0.42, 0.29], 160, 330, 500], [[0.33, 0.79, 0.56], 900, 420, 900], [[0.42, 0.65, 1], 250, 1080, 1100], [[0.95, 0.8, 0.35], 860, 1010, 600]] as [number[], number, number, number][]).map(([f, x, y, z], i) => { const s = mkLayer('shape', c, { name: `Card ${i + 1}`, threeD: true, shape: { kind: 'Rectangle' }, motionBlur: true }); s.p.w = pr(320); s.p.h = pr(420); s.p.round = pr(36); s.p.fill = pr(f); s.p.pos = pr([x, y, z]); s.p.rotY = { v: 0, k: [mkKey(0, -50 + i * 20, [0.4, 0, 0.2, 1]), mkKey(8, 60 - i * 25)] }; return s })
  const ring = mkLayer('shape', c, { name: 'Ring', shape: { kind: 'Ellipse' }, blend: 'screen' }); Object.assign(ring.p, { w: pr(980), h: pr(980), fillOp: pr(0), strokeW: pr(10), stroke: pr([1, 0.55, 0.4]), trimB: { v: 0, k: [mkKey(0, 0, [0.65, 0, 0.35, 1]), mkKey(3, 100)] }, trimO: { v: 0, k: [mkKey(0, 0), mkKey(8, 360)] } }); ring.effects = [mkEffect('glow', { r: 50, int: 1.2 })]
  c.layers = [cam, shake, title, ring, ...cards]
  return p
}
