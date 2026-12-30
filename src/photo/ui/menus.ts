import type { Item } from '../../ui/bits'
import { ADJUST, mkAdjust } from '../adjust'
import * as O from '../ops'
import * as B from '../bend'
import { act, doc, edit, open, pick, ps, pset, redo, say, undo, usePhoto, type PanelId } from '../store'
import { actual, fillView, fit, turnTo, zoomStep } from '../engine'
import { exportAs, openPick, placePick, saveFile, toVideo } from '../io/files'
import { FILTERS } from '../filters'
import { chosen, mapL, nextName, patch, find } from '../doc'
import { removeBackground, selectSubject } from '../tools'
import * as R from '../refine'
import * as L from '../liquify'
import { runAction } from '../actions'
import { mine } from '../io/keep'
import type { Group } from '../filters/kit'

/** The menu bar. The phone layout shows the same lists as sheets. */
const dlg =
  (k: string, x: object = {}) =>
  () =>
    pset({ dlg: { k, ...x } })
const has = () => !!open(),
  L_ = () => (has() ? act() : undefined)
export const panelNames: [PanelId, string, string?][] = [
  ['actions', 'Actions'],
  ['adjustments', 'Adjustments'],
  ['brushset', 'Brush Settings', 'F5'],
  ['brushes', 'Brushes'],
  ['channels', 'Channels'],
  ['char', 'Character & Paragraph'],
  ['source', 'Clone Source'],
  ['color', 'Color', 'F6'],
  ['frames', 'Frames'],
  ['gradients', 'Gradients'],
  ['histogram', 'Histogram'],
  ['history', 'History'],
  ['info', 'Info', 'F8'],
  ['layers', 'Layers', 'F7'],
  ['navigator', 'Navigator'],
  ['paths', 'Paths'],
  ['patterns', 'Patterns'],
  ['presets', 'Presets'],
  ['properties', 'Properties'],
  ['shapes', 'Shapes'],
  ['styles', 'Styles'],
  ['swatches', 'Swatches'],
]
/** Panels that live in the dock on the right, box by box. The others open next to it. */
export const DOCK: PanelId[][] = [
  ['color', 'swatches', 'gradients', 'patterns', 'shapes'],
  ['properties', 'presets', 'adjustments', 'styles'],
  ['layers', 'channels', 'paths'],
]
/** Simple shows the tools people use all the time, with words under them. Everything stays reachable through search and Full. */
export const isFull = (s = ps()) => !!s.opt['ui.full']
export const phoneUi: { panel: ((k: PanelId) => void) | null } = { panel: null }
const shownPanel = (k: PanelId, s = ps()) => {
  const g = DOCK.findIndex(d => d.includes(k))
  return g < 0 ? s.panels[k] : (s.opt['ui.dock' + g] ?? DOCK[g][0]) === k && !s.opt['ui.shut' + g]
}
export function togglePanel(k: PanelId, on?: boolean) {
  if (phoneUi.panel) {
    if (on !== false) phoneUi.panel(k)
    return
  }
  const g = DOCK.findIndex(d => d.includes(k))
  if (g < 0) return pset(s => ({ panels: { ...s.panels, [k]: on ?? !s.panels[k] } }))
  if (!isFull() && on !== false && (g === 0 || k === 'channels' || k === 'paths')) pset(s => ({ opt: { ...s.opt, 'ui.extra': k } }))
  const was = shownPanel(k)
  pset(s => ({ opt: { ...s.opt, ['ui.dock' + g]: k, ['ui.shut' + g]: on === undefined ? was : !on } }))
}
export const GROUPS: Group[] = ['Blur', 'Blur Gallery', 'Distort', 'Light', 'Noise', 'Pixelate', 'Render', 'Sharpen', 'Stylize', 'Other']
export const GALLERY: Group[] = ['Artistic', 'Brush Strokes', 'Sketch', 'Texture']
export const openFilter = (id: string) => {
  const f = FILTERS.find(f => f.id === id)!
  const l = L_()
  if (!l) return
  if (l.kind !== 'smart' && !O.paintable(l)) return
  if (!f.params.length) return O.applyFilter(id, {})
  if (!f.makes && l.kind === 'pixel' && !l.pix?.box && doc().on === 'pix') return say('This layer is empty. Pick one with a picture.', true)
  pset({ dlg: { k: 'filter', id } })
}
export const openAdjust = (k: string) => {
  const l = L_()
  if (l?.kind !== 'smart' && !O.paintable(l)) return
  if (k === 'invert') return O.applyAdjust(mkAdjust('invert'))
  pset({ dlg: { k: 'adjust', a: k } })
}
export const styleDlg = (tab = 'blend') => {
  const l = L_()
  if (!l) return say('Pick a layer first.')
  if (l.name === 'Background' && l.lock?.pos) return say('The Background can’t have styles. Double-click it to turn it into a layer.', true)
  pset({ dlg: { k: 'style', tab } })
}
export const FX: [string, string][] = [
  ['bevel', 'Bevel & Emboss'],
  ['stroke', 'Stroke'],
  ['innerShadow', 'Inner Shadow'],
  ['innerGlow', 'Inner Glow'],
  ['satin', 'Satin'],
  ['color', 'Color Overlay'],
  ['gradient', 'Gradient Overlay'],
  ['pattern', 'Pattern Overlay'],
  ['outerGlow', 'Outer Glow'],
  ['shadow', 'Drop Shadow'],
]
export async function closeDoc(id = open()?.id) {
  const o = ps().docs.find(d => d.id === id)
  if (!o) return
  const { dropDoc } = await import('../store')
  if (o.of) {
    if (o.saved !== o.doc && o.at > 0) {
      pset({ cur: o.id })
      O.saveSmart()
    }
    return dropDoc(o.id)
  }
  const { flush } = await import('../io/keep')
  await flush()
  dropDoc(o.id)
}
export const goHome = async () => {
  const { flush } = await import('../io/keep'),
    { set } = await import('../../ui/store')
  for (const o of ps().docs.filter(o => o.of)) await closeDoc(o.id)
  await flush()
  set({ view: 'home' })
  pset({ docs: [], cur: null, mode: null, dlg: null, busy: null } as any)
}
const save = async () => {
  if (O.saveSmart()) return
  const { flush } = await import('../io/keep')
  await flush()
  say('Saved on this device.')
}
const adjItems = (run: (k: string) => void): Item[] => {
  const G = [
      ['brightness', 'levels', 'curves', 'exposure'],
      ['vibrance', 'huesat', 'balance', 'bw', 'photofilter', 'mixer', 'lookup'],
      ['invert', 'posterize', 'threshold', 'gradmap', 'selective'],
    ],
    K: Record<string, string> = {
      levels: 'Ctrl+L',
      curves: 'Ctrl+M',
      huesat: 'Ctrl+U',
      balance: 'Ctrl+B',
      bw: 'Alt+Shift+Ctrl+B',
      invert: 'Ctrl+I',
    }
  return G.flatMap((g, i) => [
    ...(i ? ['-' as const] : []),
    ...g.map(k => ({
      label: ADJUST.find(a => a.k === k)!.name + (k === 'invert' ? '' : '…'),
      key: run === openAdjust ? K[k] : '',
      run: () => run(k),
    })),
  ])
}
const sharedInner = () => {
  const l = act()
  if (l?.smart)
    edit('New Smart Object via Copy', d => {
      const i = d.inner[l.smart!.doc],
        n = { ...i, id: 'f' + Date.now().toString(36) },
        layers = mapL(d.layers, l.id, q => [
          { ...q, id: 'y' + Date.now().toString(36), name: q.name + ' copy', smart: { ...q.smart!, doc: n.id } },
          q,
        ])
      return { ...d, inner: { ...d.inner, [n.id]: n }, layers }
    })
}
export function menus(): [string, () => Item[]][] {
  const d = has() ? doc() : null,
    l = L_(),
    off = !d,
    o = open(),
    sel = !!d?.sel,
    px = !l || off,
    smart = l?.kind === 'smart'
  return [
    [
      'File',
      () => [
        { label: 'New…', key: 'Ctrl+N', run: dlg('new') },
        { label: 'Open…', key: 'Ctrl+O', run: () => void openPick() },
        '-',
        { label: 'Save', key: 'Ctrl+S', off, run: () => void save() },
        { label: 'Save As a File…', key: 'Shift+Ctrl+S', off, run: () => void saveFile() },
        {
          label: 'Export',
          off,
          sub: [
            { label: 'Quick Export as PNG', run: () => void exportAs('png') },
            { label: 'Quick Export as JPG', run: () => void exportAs('jpeg') },
            { label: 'Export As…', key: 'Alt+Shift+Ctrl+W', run: dlg('export') },
            { label: 'Layers to Files…', run: dlg('layerfiles') },
            { label: 'Animated GIF…', off: !d?.frames, run: dlg('gif') },
          ],
        },
        { label: 'Use in a Video', off, run: () => void toVideo() },
        '-',
        { label: 'Place as Smart Object…', off, run: () => void placePick(true) },
        { label: 'Place as Layer…', off, run: () => void placePick(false) },
        '-',
        { label: 'File Info…', off, run: dlg('info') },
        { label: 'Close', key: 'Ctrl+W', off, run: () => void closeDoc() },
        { label: 'Home', run: () => void goHome() },
      ],
    ],
    [
      'Edit',
      () => [
        { label: `Undo ${o && o.at > 0 ? o.hist[o.at].label : ''}`, key: 'Ctrl+Z', off: !o || o.at < 1, run: undo },
        { label: `Redo ${o?.hist[o.at + 1]?.label ?? ''}`, key: 'Shift+Ctrl+Z', off: !o || o.at >= o.hist.length - 1, run: redo },
        { label: 'Fade…', off, run: dlg('fade') },
        '-',
        { label: 'Cut', key: 'Ctrl+X', off: px, run: () => void O.copy(true) },
        { label: 'Copy', key: 'Ctrl+C', off: px, run: () => void O.copy() },
        { label: 'Copy Merged', key: 'Shift+Ctrl+C', off, run: () => void O.copy(false, true) },
        { label: 'Paste', key: 'Ctrl+V', off, run: () => O.paste() },
        {
          label: 'Paste Special',
          off,
          sub: [
            { label: 'Paste in Place', key: 'Shift+Ctrl+V', run: () => O.paste('place') },
            { label: 'Paste Into', off: !sel, run: () => O.paste('into') },
          ],
        },
        { label: 'Clear', key: 'Del', off: px, run: () => (sel ? O.clear() : O.del()) },
        '-',
        { label: 'Fill…', key: 'Shift+F5', off: px, run: dlg('fill') },
        { label: 'Stroke…', off: px, run: dlg('stroke') },
        { label: 'Content-Aware Fill…', off: !sel, run: dlg('aware') },
        '-',
        { label: 'Content-Aware Scale…', key: 'Alt+Shift+Ctrl+C', off: px, run: dlg('cascale') },
        { label: 'Free Transform', key: 'Ctrl+T', off: px, run: () => B.begin() },
        {
          label: 'Transform',
          off: px,
          sub: [
            { label: 'Again', key: 'Shift+Ctrl+T', off: !B.last, run: () => B.repeat() },
            '-',
            ...(['scale', 'rotate', 'skew', 'distort', 'perspective', 'warp'] as const).map(k => ({
              label: k[0].toUpperCase() + k.slice(1),
              run: () => B.begin(k),
            })),
            '-',
            { label: 'Rotate 180°', run: () => O.turnLayer('180') },
            { label: 'Rotate 90° Clockwise', run: () => O.turnLayer('cw') },
            { label: 'Rotate 90° Counterclockwise', run: () => O.turnLayer('ccw') },
            '-',
            { label: 'Flip Horizontal', run: () => O.turnLayer('h') },
            { label: 'Flip Vertical', run: () => O.turnLayer('v') },
          ],
        },
        { label: 'Auto-Align Layers', off: !d || chosen(d).length < 2, run: () => void import('../stack').then(s => s.alignPicked()) },
        {
          label: 'Auto-Blend Layers',
          off: !d || chosen(d).length < 2,
          sub: [
            { label: 'Stack Focus', run: () => void import('../stack').then(s => s.blendPicked('focus')) },
            { label: 'Average', run: () => void import('../stack').then(s => s.blendPicked('mean')) },
            { label: 'Median (Removes People)', run: () => void import('../stack').then(s => s.blendPicked('median')) },
            { label: 'Lightest', run: () => void import('../stack').then(s => s.blendPicked('max')) },
            { label: 'Darkest', run: () => void import('../stack').then(s => s.blendPicked('min')) },
          ],
        },
        '-',
        { label: 'Define Brush Preset…', off, run: dlg('defbrush') },
        { label: 'Define Pattern', off, run: O.definePattern },
        {
          label: 'Define Custom Shape',
          off: !d?.path,
          run: () =>
            void import('../tools').then(t => {
              const w = t.workPath()
              if (w) t.addShape(w.subs, 'Shape')
            }),
        },
        '-',
        {
          label: 'Purge History',
          off,
          run: () => pset(s => ({ docs: s.docs.map(x => (x.id === s.cur ? { ...x, hist: [x.hist[x.at]], at: 0, src: 0 } : x)) })),
        },
        { label: 'Keyboard Shortcuts…', key: 'Alt+Shift+Ctrl+K', run: dlg('keys') },
      ],
    ],
    [
      'Image',
      () => [
        {
          label: 'Adjustments',
          off: px,
          sub: adjItems(openAdjust).concat([
            '-',
            { label: 'Shadows/Highlights…', run: () => openFilter('shadowhi') },
            { label: 'HDR Toning…', run: () => openFilter('hdr') },
            { label: 'Desaturate', key: 'Shift+Ctrl+U', run: () => O.applyAdjust(mkAdjust('huesat', { master: [0, -100, 0] })) },
            { label: 'Equalize', run: () => void import('../stack').then(s => s.equalize()) },
          ]),
        },
        '-',
        { label: 'Auto Tone', key: 'Shift+Ctrl+L', off: px, run: () => void O.auto('tone') },
        { label: 'Auto Contrast', key: 'Alt+Shift+Ctrl+L', off: px, run: () => void O.auto('contrast') },
        { label: 'Auto Color', key: 'Shift+Ctrl+B', off: px, run: () => void O.auto('color') },
        '-',
        { label: 'Image Size…', key: 'Alt+Ctrl+I', off, run: dlg('imgsize') },
        { label: 'Canvas Size…', key: 'Alt+Ctrl+C', off, run: dlg('canvas') },
        {
          label: 'Image Rotation',
          off,
          sub: [
            { label: '180°', run: () => O.turnImage('180') },
            { label: '90° Clockwise', run: () => O.turnImage('cw') },
            { label: '90° Counterclockwise', run: () => O.turnImage('ccw') },
            { label: 'Arbitrary…', run: dlg('turn') },
            '-',
            { label: 'Flip Canvas Horizontal', run: () => O.turnImage('h') },
            { label: 'Flip Canvas Vertical', run: () => O.turnImage('v') },
          ],
        },
        { label: 'Crop to Selection', off: !sel, run: O.cropToSel },
        { label: 'Trim…', off, run: dlg('trim') },
        { label: 'Reveal All', off, run: O.revealAll },
        '-',
        {
          label: 'Duplicate…',
          off,
          run: () =>
            void import('../store').then(s => s.openDoc({ ...doc(), id: 'f' + Date.now().toString(36), name: doc().name + ' copy' })),
        },
        { label: 'Apply Image…', off: px, run: dlg('applyimg') },
        { label: 'Calculations…', off, run: dlg('calc') },
      ],
    ],
    ['Layer', () => layerMenu()],
    [
      'Type',
      () => [
        { label: 'Character & Paragraph', run: () => togglePanel('char', true) },
        { label: 'Warp Text…', off: l?.kind !== 'text', run: dlg('textwarp') },
        '-',
        { label: 'Convert to Shape', off: l?.kind !== 'text', run: () => void import('../stack').then(s => s.textToShape()) },
        {
          label: 'Create Work Path',
          off: l?.kind !== 'text',
          run: () => {
            O.loadLayer(l!.id)
            void O.selPath(0.7)
          },
        },
        { label: 'Rasterize Type Layer', off: l?.kind !== 'text', run: () => O.rasterize() },
        '-',
        {
          label: 'Anti-Alias',
          off: l?.kind !== 'text',
          sub: (['smooth', 'crisp', 'none'] as const).map(a => ({
            label: a[0].toUpperCase() + a.slice(1),
            check: l?.text?.aa === a,
            run: () => O.setText(l!.id, t => ({ ...t, aa: a })),
          })),
        },
        {
          label: 'Paste Lorem Ipsum',
          off: l?.kind !== 'text',
          run: () => O.setText(l!.id, t => ({ ...t, text: LOREM, runs: [{ n: LOREM.length, s: t.runs[0].s }] })),
        },
        {
          label: 'Add a Font File…',
          run: () => void import('../../ui/persist').then(p => p.addFontFile()).then(() => pset(s => ({ tick: s.tick + 1 }))),
        },
      ],
    ],
    [
      'Select',
      () => [
        { label: 'All', key: 'Ctrl+A', off, run: O.selectAll },
        { label: 'Deselect', key: 'Ctrl+D', off: !sel, run: O.deselect },
        { label: 'Reselect', key: 'Shift+Ctrl+D', off, run: O.reselect },
        { label: 'Inverse', key: 'Shift+Ctrl+I', off, run: O.inverse },
        '-',
        { label: 'All Layers', key: 'Alt+Ctrl+A', off, run: () => pick(doc().layers.map(l => l.id)) },
        '-',
        { label: 'Color Range…', off, run: dlg('range') },
        { label: 'Subject', off, run: selectSubject },
        { label: 'Remove Background', off: px, run: removeBackground },
        { label: 'Select and Mask…', key: 'Alt+Ctrl+R', off: px, run: R.start },
        '-',
        {
          label: 'Modify',
          off: !sel,
          sub: [
            ['border', 'Border', 5],
            ['smooth', 'Smooth', 5],
            ['grow', 'Expand', 5],
            ['shrink', 'Contract', 5],
            ['feather', 'Feather', 10],
          ].map(([k, n, v]) => ({ label: n + '…', key: k === 'feather' ? 'Shift+F6' : '', run: dlg('modsel', { m: k, name: n, v }) })),
        },
        { label: 'Transform Selection', off: !sel, run: () => B.begin('free', true) },
        '-',
        { label: 'Quick Mask Mode', key: 'Q', off, check: !!d?.quick, run: O.quickMask },
        { label: 'Load Selection…', off: !d?.chans.length && !l, run: dlg('loadsel') },
        { label: 'Save Selection…', off: !sel, run: dlg('savesel') },
      ],
    ],
    [
      'Filter',
      () => [
        {
          label: O.again ? FILTERS.find(f => f.id === O.again!.f)!.name : 'Last Filter',
          key: 'Alt+Ctrl+F',
          off: !O.again || px,
          run: () => O.applyFilter(O.again!.f, O.again!.p),
        },
        '-',
        { label: 'Convert for Smart Filters', off: px || smart, run: O.toSmart },
        '-',
        {
          label: 'Filter Gallery…',
          off: px,
          run: () => {
            if (l?.kind === 'smart' || O.paintable(l)) pset({ dlg: { k: 'gallery' } })
          },
        },
        { label: 'Light & Color…', key: 'Shift+Ctrl+A', off: px, run: () => openFilter('light') },
        { label: 'Lens Correction…', key: 'Shift+Ctrl+R', off: px, run: () => openFilter('lenscorrect') },
        { label: 'Push & Reshape…', key: 'Shift+Ctrl+X', off: px, run: L.start },
        { label: 'Skin Smoothing…', off: px, run: () => openFilter('skin') },
        '-',
        ...GROUPS.filter(g => g !== 'Light')
          .map(g => ({
            label: g,
            off: px,
            sub: FILTERS.filter(f => f.group === g).map(f => ({
              label: f.name + (f.params.length ? '…' : ''),
              run: () => openFilter(f.id),
            })),
          }))
          .filter(g => g.sub.length),
      ],
    ],
    [
      'View',
      () => [
        { label: 'Zoom In', key: 'Ctrl++', off, run: () => zoomStep(1) },
        { label: 'Zoom Out', key: 'Ctrl+-', off, run: () => zoomStep(-1) },
        { label: 'Fit on Screen', key: 'Ctrl+0', off, run: () => fit() },
        { label: 'Fill Screen', off, run: () => fillView() },
        { label: '100%', key: 'Ctrl+1', off, run: () => actual() },
        { label: '200%', off, run: () => actual(2) },
        { label: 'Reset View Rotation', off, run: () => turnTo(0) },
        '-',
        {
          label: 'Screen Mode',
          sub: ['Standard', 'Full Screen With Menu Bar', 'Full Screen'].map((n, i) => ({
            label: n,
            check: ps().show.screen === i,
            run: () => pset(s => ({ show: { ...s.show, screen: i as 0 | 1 | 2 } })),
          })),
        },
        '-',
        ...(
          [
            ['edges', 'Selection Edges', 'Ctrl+H'],
            ['rulers', 'Rulers', 'Ctrl+R'],
            ['grid', 'Grid', "Ctrl+'"],
            ['pixels', 'Pixel Grid', ''],
            ['guides', 'Guides', 'Ctrl+;'],
            ['snap', 'Snap', 'Shift+Ctrl+;'],
          ] as const
        ).map(([k, n, key]) => ({ label: n, key, check: ps().show[k], run: () => pset(s => ({ show: { ...s.show, [k]: !s.show[k] } })) })),
        '-',
        { label: 'New Guide…', off, run: dlg('guide') },
        { label: 'New Guide Layout…', off, run: dlg('guides') },
        {
          label: 'Clear Guides',
          off: !d || !(d.guides.v.length + d.guides.h.length),
          run: () => edit('Clear Guides', d => ({ ...d, guides: { v: [], h: [] } }), { dirty: [0, 0, 0, 0] }),
        },
      ],
    ],
    [
      'Window',
      () => [
        ...panelNames.map(([k, n, key]) => ({ label: n, key, check: shownPanel(k), run: () => togglePanel(k) })),
        '-',
        {
          label: 'Reset Panels',
          run: () =>
            pset(s => ({
              panels: { ...usePhoto.getInitialState().panels },
              show: { ...s.show, screen: 0, bars: true },
              opt: Object.fromEntries(Object.entries(s.opt).filter(([k]) => !k.startsWith('ui.'))),
            })),
        },
        '-',
        ...ps().docs.map(x => ({
          label: x.doc.name,
          check: x.id === ps().cur,
          run: () => void import('../store').then(s => s.switchTo(x.id)),
        })),
      ],
    ],
    [
      'Help',
      () => [
        { label: 'Search tools and commands…', key: 'Ctrl+F', run: dlg('find') },
        { label: 'Keyboard Shortcuts…', run: dlg('keys') },
        { label: 'Step-by-step guides…', run: dlg('guidesteps') },
      ],
    ],
  ]
}
export function layerMenu(): Item[] {
  const d = has() ? doc() : null,
    l = L_(),
    off = !d,
    px = !l,
    one = d?.act.length === 1
  return [
    {
      label: 'New',
      off,
      sub: [
        { label: 'Layer…', key: 'Shift+Ctrl+N', run: dlg('newlayer') },
        {
          label: l?.name === 'Background' ? 'Layer From Background' : 'Background From Layer',
          off: px || l?.kind !== 'pixel',
          run: () => unlockBg(),
        },
        { label: 'Group', run: () => O.group() },
        { label: 'Group from Layers', key: 'Ctrl+G', off: px, run: () => O.group() },
        '-',
        { label: 'Layer Via Copy', key: 'Ctrl+J', off: px, run: () => O.dup('copy') },
        { label: 'Layer Via Cut', key: 'Shift+Ctrl+J', off: !d?.sel, run: () => O.dup('cut') },
      ],
    },
    { label: 'Duplicate Layer', off: px, run: () => O.dup() },
    { label: 'Delete Layer', key: 'Del', off: px, run: () => O.del() },
    { label: 'Rename Layer…', off: px, run: dlg('rename') },
    '-',
    {
      label: 'Layer Style',
      off: px,
      sub: [
        { label: 'Blending Options…', run: () => styleDlg() },
        '-',
        ...FX.map(([k, n]) => ({ label: n + '…', run: () => styleDlg(k) })),
        '-',
        { label: 'Copy Layer Style', run: O.copyStyle },
        { label: 'Paste Layer Style', off: !O.clipStyle.fx, run: O.pasteStyle },
        { label: 'Clear Layer Style', off: !l?.fx, run: () => O.setStyles(undefined, 'Clear Layer Style') },
        { label: 'Scale Effects…', off: !l?.fx, run: dlg('scalefx') },
      ],
    },
    {
      label: 'New Fill Layer',
      off,
      sub: [
        { label: 'Solid Color…', run: () => newSolid() },
        {
          label: 'Gradient…',
          run: () => {
            void import('../tools').then(t => {
              O.newFill({ k: 'gradient', grad: t.liveGrad(), kind: 'linear', angle: 90, scale: 100 })
              togglePanel('properties', true)
            })
          },
        },
        {
          label: 'Pattern…',
          run: () => {
            void import('../presets/patterns').then(p => {
              O.newFill({ k: 'pattern', pat: { id: ps().pattern || p.PATTERNS[0].id, scale: 100 } })
              togglePanel('properties', true)
            })
          },
        },
      ],
    },
    { label: 'New Adjustment Layer', off, sub: adjItems(k => O.newAdjust(k as any)) },
    { label: 'Layer Content Options', off: l?.kind !== 'adjust' && l?.kind !== 'fill', run: () => togglePanel('properties', true) },
    '-',
    {
      label: 'Layer Mask',
      off: px,
      sub: [
        { label: 'Reveal All', off: !!l?.mask, run: () => O.maskOp('reveal') },
        { label: 'Hide All', off: !!l?.mask, run: () => O.maskOp('hide') },
        { label: 'Reveal Selection', off: !!l?.mask || !d?.sel, run: () => O.maskOp('add') },
        { label: 'Hide Selection', off: !!l?.mask || !d?.sel, run: () => O.maskOp('addhide') },
        '-',
        { label: 'Delete', off: !l?.mask, run: () => O.maskOp('delete') },
        { label: 'Apply', off: !l?.mask, run: () => O.maskOp('apply') },
        { label: l?.mask?.on === false ? 'Enable' : 'Disable', off: !l?.mask, run: () => O.maskOp('toggle') },
        { label: l?.mask?.linked === false ? 'Link' : 'Unlink', off: !l?.mask, run: () => O.maskOp('link') },
      ],
    },
    {
      label: 'Vector Mask',
      off: px,
      sub: [
        { label: 'Current Path', off: !d?.path, run: O.vmaskFromPath },
        { label: 'Delete', off: !l?.vmask, run: () => O.setLayer('Delete Vector Mask', l => ({ ...l, vmask: undefined })) },
      ],
    },
    { label: l?.clip ? 'Release Clipping Mask' : 'Create Clipping Mask', key: 'Alt+Ctrl+G', off: px, run: O.clip },
    '-',
    {
      label: 'Smart Objects',
      off: px,
      sub: [
        { label: 'Convert to Smart Object', run: O.toSmart },
        { label: 'New Smart Object via Copy', off: l?.kind !== 'smart', run: sharedInner },
        { label: 'Edit Contents', off: l?.kind !== 'smart', run: () => O.openSmart() },
        { label: 'Replace Contents…', off: l?.kind !== 'smart', run: () => void import('../stack').then(s => s.replaceInner()) },
        {
          label: 'Reset Transform',
          off: l?.kind !== 'smart',
          run: () =>
            O.setSmart(
              l!.id,
              s => {
                const i = doc().inner[s.doc]
                return { ...s, warp: undefined, quad: [0, 0, i.w, 0, i.w, i.h, 0, i.h] }
              },
              'Reset Transform',
            ),
        },
      ],
    },
    {
      label: 'Rasterize',
      off: px,
      sub: [
        { label: 'Layer', off: l?.kind === 'pixel', run: () => O.rasterize() },
        { label: 'Layer Style', off: !l?.fx, run: () => O.rasterize(undefined, true) },
        { label: 'All Layers', run: () => O.rasterize(d!.layers.map(l => l.id)) },
      ],
    },
    '-',
    { label: 'Group Layers', key: 'Ctrl+G', off: px, run: O.group },
    { label: 'Ungroup Layers', key: 'Shift+Ctrl+G', off: l?.kind !== 'group', run: O.ungroup },
    {
      label: l?.vis === false ? 'Show Layers' : 'Hide Layers',
      key: 'Ctrl+,',
      off: px,
      run: () => O.setLayer(l!.vis ? 'Hide Layers' : 'Show Layers', q => ({ ...q, vis: !l!.vis })),
    },
    {
      label: 'Arrange',
      off: px,
      sub: [
        { label: 'Bring to Front', key: 'Shift+Ctrl+]', run: () => O.arrange('top') },
        { label: 'Bring Forward', key: 'Ctrl+]', run: () => O.arrange('up') },
        { label: 'Send Backward', key: 'Ctrl+[', run: () => O.arrange('down') },
        { label: 'Send to Back', key: 'Shift+Ctrl+[', run: () => O.arrange('bottom') },
      ],
    },
    {
      label: 'Align',
      off: px,
      sub: (
        [
          ['t', 'Top Edges'],
          ['m', 'Vertical Centers'],
          ['b', 'Bottom Edges'],
          ['l', 'Left Edges'],
          ['c', 'Horizontal Centers'],
          ['r', 'Right Edges'],
        ] as const
      ).map(([k, n]) => ({ label: n, run: () => O.align(k) })),
    },
    {
      label: 'Lock Layers',
      off: px,
      check: l?.lock?.all,
      run: () => O.setLayer('Lock Layers', q => ({ ...q, lock: { ...q.lock, all: !l!.lock?.all } })),
    },
    '-',
    { label: one && l?.kind === 'group' ? 'Merge Group' : one ? 'Merge Down' : 'Merge Layers', key: 'Ctrl+E', off: px, run: O.mergeDown },
    { label: 'Merge Visible', key: 'Shift+Ctrl+E', off, run: O.mergeVisible },
    { label: 'Stamp Visible', key: 'Alt+Shift+Ctrl+E', off, run: O.stamp },
    { label: 'Flatten Image', off, run: O.flatten },
    '-',
    {
      label: 'Matting',
      off: px || l?.kind !== 'pixel',
      sub: [
        { label: 'Clean Up Edge Colors', run: () => void import('../stack').then(s => s.defringe()) },
        { label: 'Remove Black Matte', run: () => void import('../stack').then(s => s.unmatte(0)) },
        { label: 'Remove White Matte', run: () => void import('../stack').then(s => s.unmatte(1)) },
      ],
    },
  ]
}
export const unlockBg = (id?: string) =>
  edit('Layer From Background', d => {
    const i = id ?? d.act[0],
      l = find(d.layers, i)
    return patch(d, i, q =>
      l?.lock?.pos && l.name === 'Background'
        ? { ...q, name: nextName(d, 'Layer').replace(/\d+$/, '0'), lock: undefined }
        : { ...q, name: 'Background', lock: { trans: true, pos: true } },
    )
  })
const newSolid = () => {
  O.newFill({ k: 'color', c: ps().fg })
  const id = act()!.id
  void import('./kit').then(k =>
    k.askColor(
      ps().fg,
      c => edit('Color Fill', d => patch(d, id, l => ({ ...l, paint: { k: 'color', c } })), { merge: 'solid' + id }),
      'Solid Color',
    ),
  )
}
const LOREM = 'The quick brown fox jumps over the lazy dog while the band plays on and the lights go down across the bay.'
export const actionItems = (): Item[] =>
  mine.actions.map((a, i) => ({ label: a.name, run: () => void runAction(a), key: i < 9 ? 'F' + (i + 2) : '' }))
