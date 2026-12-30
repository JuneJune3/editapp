import { useEffect } from 'react'
import { create } from 'zustand'
import { Archive, FileCode2, Film, Image as ImageIcon, Images, LayoutTemplate, Clapperboard } from 'lucide-react'
import { change, useSettings, type Fmt, type OutDef } from '../account/settings'
import type { Comp } from '../core/types'
import { makeTemplate } from '../templates/shell'
import { exportStill } from './photo'
import { safeName } from './platform'
import { keepFile } from './save'
import { fail, get, set, toast } from './store'
import { cx } from './bits'
import type { useExport } from './useExport'

/** Everything a project can be saved as. */
const FORMATS: { id: Fmt; name: string; icon: typeof Film; about: string }[] = [
  { id: 'video', name: 'Video', icon: Film, about: '' },
  {
    id: 'gif',
    name: 'GIF',
    icon: Clapperboard,
    about: 'Moves by itself and loops, without sound. Best for a few seconds: files get big quickly.',
  },
  { id: 'frames', name: 'Image sequence', icon: Images, about: 'Every frame as its own picture, numbered, in one ZIP.' },
  { id: 'frame', name: 'This frame', icon: ImageIcon, about: 'The picture at the playhead, at full size.' },
  {
    id: 'bundle',
    name: 'Project + clips',
    icon: Archive,
    about: 'The whole project with its clips and fonts in one file. Open it in EditApp on any device.',
  },
  {
    id: 'xml',
    name: 'XML',
    icon: FileCode2,
    about:
      'The layers and keyframes as text, for motion editors that open scene XML. Effects and masks don’t carry over, and the clips aren’t inside.',
  },
  { id: 'template', name: 'Template', icon: LayoutTemplate, about: 'Share the edit so others can put their own clips in.' },
]
type Pick2 = Omit<OutDef, 'h' | 'fps' | 'q'>
const DEF: Pick2 = { fmt: 'video', gw: 480, gf: 15, pic: 'png', clear: false }
const useF = create<Pick2 & { id: string }>(() => ({ ...DEF, id: '' }))
interface Choice {
  name: string
  v: any
  on(v: any): void
  opts: [any, string][]
}

/** The formats that aren't a video: their choices, and what the button does. */
export function useFormat(c: Comp, range: [number, number], x: ReturnType<typeof useExport>) {
  const s = useF(),
    def = useSettings(q => q.out),
    put = (v: Partial<Pick2>) => useF.setState(v)
  // each project starts from the saved choices
  useEffect(() => {
    if (useF.getState().id !== c.id)
      useF.setState({ ...DEF, ...(def ? { fmt: def.fmt, gw: def.gw, gf: def.gf, pic: def.pic, clear: def.clear } : {}), id: c.id })
  }, [c.id, def])
  const short = Math.min(c.w, c.h),
    len = range[1] - range[0],
    f = FORMATS.find(q => q.id === s.fmt)!,
    solid = s.fmt === 'frames' && s.pic === 'jpeg',
    long = Math.max(c.w, c.h),
    h = s.fmt === 'gif' ? Math.max(2, Math.round((s.gw * short) / long)) : short,
    size = (n: number) => `${Math.round((c.w * n) / short)} × ${Math.round((c.h * n) / short)}`
  const rows: Choice[] =
    s.fmt === 'gif'
      ? [
          {
            name: 'Size',
            v: s.gw,
            on: gw => put({ gw }),
            opts: [
              [320, 'Small'],
              [480, 'Medium'],
              [720, 'Large'],
            ],
          },
          {
            name: 'Frame rate',
            v: s.gf,
            on: gf => put({ gf }),
            opts: [
              [10, '10'],
              [15, '15'],
              [25, '25'],
            ],
          },
        ]
      : s.fmt === 'frames' || s.fmt === 'frame'
        ? [
            {
              name: 'Picture',
              v: s.pic,
              on: pic => put({ pic }),
              opts: [
                ['png', 'PNG'],
                ['jpeg', 'JPG'],
              ],
            },
          ]
        : []
  if (s.fmt === 'gif' || (s.fmt === 'frames' && !solid))
    rows.push({
      name: 'Background',
      v: s.clear ? 1 : 0,
      on: v => put({ clear: !!v }),
      opts: [
        [0, 'Solid'],
        [1, 'See-through'],
      ],
    })
  const fps = Math.min(60, c.fps),
    info =
      s.fmt === 'gif'
        ? `${size(h)}, ${len.toFixed(1)} s, ${Math.round(len * s.gf)} frames`
        : s.fmt === 'frames'
          ? `${c.w} × ${c.h}, ${Math.round(len * fps)} pictures`
          : s.fmt === 'frame'
            ? `${c.w} × ${c.h}`
            : ''
  const go = () => {
    const want = { comp: c.id, mbps: 1, range, samples: 12 }
    if (s.fmt === 'gif') void x.start({ ...want, height: h, fps: s.gf, as: 'gif', clear: s.clear })
    else if (s.fmt === 'frames') void x.start({ ...want, height: short, fps, as: s.pic, clear: s.clear && !solid })
    else if (s.fmt === 'bundle') void x.start({ ...want, height: short, fps, as: 'bundle' })
    else if (s.fmt === 'frame') void exportStill(s.pic)
    else if (s.fmt === 'xml') void saveXml()
    else if (s.fmt === 'template') {
      set({ dialog: null })
      makeTemplate()
    }
  }
  return {
    fmt: s.fmt,
    pick: (fmt: Fmt) => put({ fmt }),
    about: f.about,
    rows,
    info,
    go,
    label:
      s.fmt === 'template'
        ? 'Make a template'
        : s.fmt === 'frame'
          ? 'Save picture'
          : `Export ${s.fmt === 'gif' ? 'GIF' : s.fmt === 'frames' ? 'pictures' : s.fmt === 'xml' ? 'XML' : 'project'}`,
    keep: (v: Pick<OutDef, 'h' | 'fps' | 'q'>) => {
      change({ out: { fmt: s.fmt, gw: s.gw, gf: s.gf, pic: s.pic, clear: s.clear, ...v }, ...(s.fmt === 'video' ? { res: v.h } : {}) })
      toast('Exports start with these choices from now on.')
    },
  }
}
/** A phone's share sheet only understands pictures and videos well, so the text file goes where files go. */
async function saveXml() {
  try {
    const { sceneXml } = await import('../bring/sceneOut'),
      p = get().project,
      { xml, notes } = sceneXml(p, get().comp),
      name = safeName(p.name) + '.xml',
      b = new Blob([xml], { type: 'text/xml' })
    const to = await keepFile(name, b)
    if (!to) return
    toast(`Saved ${name} to ${to}.${notes.length ? ` Left out: ${notes.join(', ')}.` : ''}`)
  } catch (e) {
    fail(e)
  }
}
/** Where a finished export went, in words. */
export const whereTo = (r: { mime: string; uri?: string; path?: string; name: string }) =>
  r.path
    ? `Saved to ${r.path}`
    : r.uri
      ? /^(video|image)/.test(r.mime)
        ? 'Saved to your gallery, in the EditApp album.'
        : 'Saved in Downloads › EditApp.'
      : `Saved to your downloads as ${r.name}`
export const FormatPick = ({ v, on, tpl = true }: { v: Fmt; on(f: Fmt): void; tpl?: boolean }) => (
  <div className="fmts" role="radiogroup" aria-label="Format">
    {FORMATS.filter(f => tpl || f.id !== 'template').map(({ id, name, icon: I }) => (
      <button key={id} type="button" role="radio" aria-checked={v === id} className={cx(v === id && 'on')} onClick={() => on(id)}>
        <I size={18} />
        <span>{name}</span>
      </button>
    ))}
  </div>
)
