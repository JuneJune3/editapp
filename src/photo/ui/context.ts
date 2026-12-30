import { popup, type Item } from '../../ui/bits'
import { act, doc, ps, pset } from '../store'
import { polyOn, toolNow, workPath } from '../tools'
import { PAINTERS } from '../paintops'
import * as B from '../bend'
import * as O from '../ops'
import * as R from '../refine'
import { layerMenu, togglePanel } from './menus'
/** What a right click on the picture offers, depending on the tool. */
export function contextMenu(x: number, y: number) {
  const s = ps()
  if (!s.cur || polyOn() || s.dlg) return
  const t = toolNow(),
    d = doc(),
    path = ['pen', 'freepen', 'pathsel', 'direct', 'addpt', 'delpt', 'convert'].includes(t)
  if (s.mode === 'transform')
    return popup(
      [
        ...(['free', 'scale', 'rotate', 'skew', 'distort', 'perspective'] as const).map(k => ({
          label: k === 'free' ? 'Free Transform' : k[0].toUpperCase() + k.slice(1),
          check: B.xf.v?.kind === k,
          run: () => {
            B.toWarp(false)
            B.change({ kind: k })
          },
        })),
        { label: 'Warp', check: B.xf.v?.kind === 'warp', run: () => B.toWarp(true) },
        '-',
        { label: 'Rotate 180°', run: () => B.quick('180') },
        { label: 'Rotate 90° Clockwise', run: () => B.quick('cw') },
        { label: 'Rotate 90° Counterclockwise', run: () => B.quick('ccw') },
        '-',
        { label: 'Flip Horizontal', run: () => B.quick('h') },
        { label: 'Flip Vertical', run: () => B.quick('v') },
      ],
      x,
      y,
    )
  if (path && workPath())
    return popup(
      [
        { label: 'Make Selection…', run: () => pset({ dlg: { k: 'pathsel' } }) },
        {
          label: 'Fill Path…',
          run: () => {
            void O.pathSel('new', 0, workPath()!.subs).then(() => pset({ dlg: { k: 'fill' } }))
          },
        },
        { label: 'Stroke Path…', run: () => pset({ dlg: { k: 'pathstroke' } }) },
        { label: 'Add Vector Mask', off: !d.path, run: O.vmaskFromPath },
        '-',
        { label: 'Free Transform Path', off: true },
        {
          label: 'Delete Path',
          off: !d.path,
          run: () =>
            void import('../store').then(s =>
              s.edit('Delete Path', d => ({ ...d, paths: d.paths.filter(p => p.id !== d.path), path: null })),
            ),
        },
      ],
      x,
      y,
    )
  if (PAINTERS.includes(t)) return togglePanel('brushes', true)
  const sel: Item[] = [
    { label: 'Deselect', run: O.deselect },
    { label: 'Select Inverse', run: O.inverse },
    { label: 'Feather…', run: () => pset({ dlg: { k: 'modsel', m: 'feather', name: 'Feather', v: 10 } }) },
    { label: 'Select and Mask…', run: R.start },
    '-',
    { label: 'Save Selection…', run: () => pset({ dlg: { k: 'savesel' } }) },
    { label: 'Make Work Path', run: () => void O.selPath() },
    '-',
    { label: 'Layer Via Copy', run: () => O.dup('copy') },
    { label: 'Layer Via Cut', run: () => O.dup('cut') },
    '-',
    { label: 'Free Transform', run: () => B.begin() },
    { label: 'Transform Selection', run: () => B.begin('free', true) },
    '-',
    { label: 'Fill…', run: () => pset({ dlg: { k: 'fill' } }) },
    { label: 'Stroke…', run: () => pset({ dlg: { k: 'stroke' } }) },
    { label: 'Content-Aware Fill…', run: () => pset({ dlg: { k: 'aware' } }) },
  ]
  if (d.sel && t !== 'move') return popup(sel, x, y)
  if (act()) popup(layerMenu(), x, y)
}
