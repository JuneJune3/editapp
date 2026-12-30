import type { Comp, Ease, Project, Prop, Val } from '../core/types'
import { evalProp } from '../core/anim'
import { layerSize } from '../engine/renderer'

/** A project as scene XML, the way phone motion editors share theirs. Effects are left out: every app has its own. */
const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
  f = (n: number) => (Number.isFinite(n) ? n : 0).toFixed(6)
const hex = (c: number[], a = 1) =>
  '#' +
  [a, c[0], c[1], c[2]]
    .map(v =>
      Math.round(Math.min(1, Math.max(0, v ?? 0)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
const BLEND: Record<string, string> = {
  screen: 'screen',
  multiply: 'multiply',
  overlay: 'overlay',
  softLight: 'soft-light',
  hardLight: 'hard-light',
  add: 'linear-dodge',
  lighten: 'lighten',
  darken: 'darken',
  subtract: 'subtract',
  difference: 'diff',
  exclusion: 'exclude',
  colorDodge: 'color-dodge',
  colorBurn: 'color-burn',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
}
const SHAPE: Record<string, string> = {
  Rectangle: '.rect',
  Ellipse: '.circle',
  Triangle: '.triangle',
  Star: '.star',
  Polygon: '.poly',
  Line: '.line',
  Arrow: '.arrow',
}

export function sceneXml(p: Project, id = p.order[0]): { xml: string; notes: string[] } {
  const notes = new Set<string>(),
    used = new Map<string, string>()
  let n = 1000
  const body = (c: Comp, pad: string, depth: number): string => {
    const ids = new Map(c.layers.map(l => [l.id, ++n])),
      out: string[] = []
    const ms = (t: number) => Math.round(t * 1000)
    for (const l of [...c.layers].reverse()) {
      const a = l.asset ? p.assets[l.asset] : undefined,
        t0 = Math.max(0, l.in),
        len = Math.max(0.001, l.out - l.in),
        off = l.in - l.start,
        [w, h] = layerSize(p, c, l),
        fill = l.type === 'image' || l.type === 'video'
      if (l.type === 'adjust') {
        notes.add('adjustment layers')
        continue
      }
      if (l.asset && !a) continue
      if (l.effects.length) notes.add('effects')
      if (l.masks.length) notes.add('masks')
      if (l.matte) notes.add('track mattes')
      if (l.type === 'camera') notes.add('camera moves')
      if (l.threeD) notes.add('3D tilt')
      if (l.type === 'camera') continue
      /** One setting: still, or with each key's curve moved to the key it leads into. */
      const put = (tag: string, q: Prop | undefined, conv: (v: Val) => string, attr = '') => {
        if (!q) return ''
        if (!q.k?.length) return `<${tag}${attr} value="${conv(q.v)}"/>`
        return (
          `<${tag}${attr}>` +
          q.k
            .map((k, i) => {
              const e: Ease | undefined = i ? q.k![i - 1].e : undefined
              return `<kf t="${f((k.t - off) / len)}" v="${conv(k.v)}"${e && !(e[0] === e[1] && e[2] === e[3]) ? ` e="cubicBezier ${e.map(x => +x.toFixed(5)).join(' ')}"` : ''}/>`
            })
            .join('') +
          `</${tag}>`
        )
      }
      const num =
          (k = 1) =>
          (v: Val) =>
            f((v as number) * k),
        par = l.parent ? c.layers.find(x => x.id === l.parent) : undefined,
        [pw, ph] = par ? layerSize(p, c, par) : [0, 0],
        anchor = evalProp(l.p.anchor, off) as number[],
        px = l.p.anchor ? anchor[0] - w / 2 : 0,
        py = l.p.anchor ? anchor[1] - h / 2 : 0
      if (l.p.anchor?.k?.length) notes.add('moving anchor points')
      const move =
        l.type === 'audio'
          ? ''
          : `<transform>${put('location', l.p.pos, v => {
              const [x, y, z] = v as number[]
              return [x - (par ? pw / 2 : 0) - px, y - (par ? ph / 2 : 0) - py, l.threeD ? (z ?? 0) : 0].map(f).join(',')
            })}${Math.abs(px) + Math.abs(py) > 0.01 ? `<pivot value="${f(px)},${f(py)}"/>` : ''}${put('scale', l.p.scale, v => {
              const [x, y] = v as number[]
              return `${f(x / 100)},${f(y / 100)}`
            })}${put('rotation', l.p.rot, num())}${put('opacity', l.p.opacity, num(0.01))}</transform>`
      const speed = l.p.speed && !l.p.speed.k ? (l.p.speed.v as number) / 100 : 1
      if (l.p.speed?.k || l.remapOn || speed < 0) notes.add('speed curves')
      const base = `id="${ids.get(l.id)}" label="${esc(l.name)}" startTime="${ms(t0)}" endTime="${ms(l.out)}"${l.visible ? '' : ' hidden="true"'}${par && par.type !== 'camera' ? ` parent="${ids.get(par.id)}"` : ''}${BLEND[l.blend] ? ` blending="${BLEND[l.blend]}"` : ''}`,
        S = Math.max(0.01, Math.abs(speed)),
        cut = ` inTime="${ms(off * S)}" outTime="${ms((off + len) * S)}"${Math.abs(S - 1) > 0.001 ? ` speed="${f(S)}"` : ''}`,
        gain =
          l.audio && l.p.volume
            ? put('gain', l.p.volume, num(0.01))
            : l.type === 'video' || l.type === 'comp'
              ? '<gain value="0.000000"/>'
              : ''
      const uri = a
          ? (used.get(a.id) ??
            (used.set(a.id, `amproj:${encodeURIComponent(a.id + (a.name.match(/\.\w+$/)?.[0] ?? ''))}`), used.get(a.id)!))
          : '',
        color = put('fillColor', l.p.fill, v => hex(v as number[], l.p.fillOp ? (evalProp(l.p.fillOp, off) as number) / 100 : 1)),
        size = (W: number, H: number) => `<property name="size" type="vec2" value="${f(W / 2)},${f(H / 2)}"/>`
      let s = ''
      if (l.type === 'audio') s = `<audio ${base} src="${uri}"${cut} mediaFillMode="fill">${gain}</audio>`
      else if (fill)
        s = `<shape ${base} fillType="media" ${l.type === 'image' ? 'fillImage' : 'fillVideo'}="${uri}"${l.type === 'video' ? cut : ''} mediaFillMode="stretch" s=".rect">${move}${gain}${size(w, h)}</shape>`
      else if (l.type === 'solid') s = `<shape ${base} fillType="color" mediaFillMode="fill" s=".rect">${move}${color}${size(w, h)}</shape>`
      else if (l.type === 'null') s = `<nullobj ${base} mediaFillMode="fill">${move}</nullobj>`
      else if (l.type === 'text') {
        const d = l.text!
        if (d.animIn !== 'None' || d.animOut !== 'None') notes.add('text animations')
        s = `<text ${base} fillType="color" size="${f((evalProp(l.p.size, off) as number) / 3)}" font="googlefonts?name=${encodeURIComponent(d.font)}&#38;weight=${d.weight}${d.italic ? '&#38;italic=1' : ''}" wrapWidth="${Math.round(c.w * 2)}" align="center">${move}${color}<content>${esc(d.caps ? d.text.toUpperCase() : d.text)}</content></text>`
      } else if (l.type === 'comp') {
        const g = p.comps[l.comp!]
        if (!g || depth > 10) continue
        s = `<embedScene ${base} fillType="intrinsic"${cut} mediaFillMode="fill">${move}${gain}<scene title="${esc(g.name)}" width="${g.w}" height="${g.h}" exportWidth="${g.w}" exportHeight="${g.h}" bgcolor="#00000000" totalTime="${ms(g.dur)}" fps="${g.fps}">\n${body(g, pad + '    ', depth + 1)}${pad}</scene></embedScene>`
      } else if (l.type === 'shape') {
        const k = l.shape!.kind,
          stroke =
            (evalProp(l.p.strokeW, off) as number) > 0
              ? `<border direction="center">${put('color', l.p.stroke, v => hex(v as number[]))}${put('size', l.p.strokeW, num())}</border>`
              : '',
          W = evalProp(l.p.w, off) as number,
          H = evalProp(l.p.h, off) as number
        let shape = SHAPE[k] ?? '.rect',
          extra = ''
        if (k === 'Rectangle' && (evalProp(l.p.round, off) as number) > 0) {
          shape = '.roundrect'
          extra = put('property', l.p.round, num(), ' name="radius" type="float"')
        }
        if (k === 'Star') {
          extra = `<property name="pointCount" type="float" value="${f(evalProp(l.p.points, off) as number)}"/><property name="outerRadius" type="float" value="${f(W / 2)}"/><property name="innerRadius" type="float" value="${f(((W / 2) * (evalProp(l.p.inner, off) as number)) / 100)}"/>`
        }
        if (k === 'Ellipse') extra = `<property name="radius" type="float" value="${f(W / 2)}"/>`
        if (k === 'Path' && l.shape!.pts) {
          const q = l.shape!.pts,
            seg = (a: (typeof q)[0], b: (typeof q)[0]) =>
              `C ${f(a.x + a.ox)} ${f(a.y + a.oy)} ${f(b.x + b.ix)} ${f(b.y + b.iy)} ${f(b.x)} ${f(b.y)}`
          extra = `<path d="M ${f(q[0].x)} ${f(q[0].y)} ${q
            .slice(1)
            .map((b, i) => seg(q[i], b))
            .join(' ')}${l.shape!.closed ? ` ${seg(q.at(-1)!, q[0])} Z` : ''}"/>`
        } else if (!SHAPE[k]) notes.add('some shapes, now rectangles')
        s = `<shape ${base} fillType="${(evalProp(l.p.fillOp, off) as number) > 0 ? 'color' : 'none'}" mediaFillMode="fill" s="${shape}">${move}${color}${stroke}${size(W, H)}${extra}</shape>`
      }
      if (s) out.push(pad + s + '\n')
    }
    return out.join('')
  }
  const c = p.comps[id],
    inner = body(c, '  ', 0),
    media = [...used]
      .map(([aid, uri]) => {
        const a = p.assets[aid]
        return `  <media uri="${uri}" filename="${esc(a.name)}" title="${esc(a.name)}" type="${a.kind === 'image' ? (/png$/i.test(a.name) ? 'image/png' : 'image/jpeg') : a.kind === 'video' ? 'video/mp4' : 'audio/mpeg'}" size="${a.bytes}"${a.kind === 'image' ? '' : ` duration="${Math.round(a.dur * 1e6)}"`}${a.w ? ` width="${a.w}" height="${a.h}"` : ''}/>\n`
      })
      .join('')
  return {
    xml: `<?xml version='1.0' encoding='UTF-8' ?>\n<scene title="${esc(p.name)}" width="${c.w}" height="${c.h}" exportWidth="${c.w}" exportHeight="${c.h}" precompose="dynamicResolution" bgcolor="${hex(c.bg)}" totalTime="${Math.round(c.dur * 1000)}" fps="${c.fps}" modifiedTime="${Date.now()}" amver="106" ffver="101" amplatform="android">\n${media}${inner}${c.markers.map(m => `  <bookmark t="${Math.round(m.t * 1000)}"/>\n`).join('')}</scene>\n`,
    notes: [...notes],
  }
}
