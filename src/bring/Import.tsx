import { useRef, useState } from 'react'
import { create } from 'zustand'
import { Check, CircleAlert, FileUp, FolderOpen, Plus } from 'lucide-react'
import { Sheet } from '../cloud/Cloud'
import { openNew } from '../ui/library'
import { openProject, usedFonts } from '../ui/persist'
import { desktop, isPhone, pickFiles } from '../ui/platform'
import { fail, set } from '../ui/store'
import { cx } from '../ui/bits'
import { gather, make, matches, recognise, type Found, type Made } from './open'

/** Open a project from a file: EditApp's own, or one from another editor. */
const ui = create<{ open: boolean; first: File[] | null }>(() => ({ open: false, first: null }))
export const openBring = (first: File[] | null = null) => ui.setState({ open: true, first })
const shut = () => ui.setState({ open: false, first: null })
const ACCEPT = isPhone ? '' : '.editapp,.editpack,.zip,.xml,.json,video/*,image/*,audio/*'
const pickFolder = () =>
  new Promise<File[]>(res => {
    const i = document.createElement('input')
    i.type = 'file'
    ;(i as any).webkitdirectory = true
    i.onchange = () => res([...(i.files ?? [])])
    i.oncancel = () => res([])
    i.style.display = 'none'
    document.body.append(i)
    i.click()
    setTimeout(() => i.remove(), 600000)
  })
const some = (l: string[], n = 6) => l.slice(0, n).join(', ') + (l.length > n ? ` and ${l.length - n} more` : '')

function Page() {
  const [f, setF] = useState<Found | null>(null),
    [m, setM] = useState<Made | null>(null),
    [over, setOver] = useState(false),
    [bad, setBad] = useState(''),
    busy = useRef(false)
  const go = (p: Project2) => {
    shut()
    openNew(p)
    set({ pps: 60 })
    void usedFonts()
  }
  const build = async (x: Found) => {
    set({ busy: 'Opening' })
    try {
      const r = await make(x)
      if (x.kind === 'own' && !r.absent.length && !r.notes.length) go(r.project)
      else setM(r)
    } finally {
      set({ busy: null })
    }
  }
  const take = async (list: File[]) => {
    if (!list.length || busy.current) return
    busy.current = true
    setBad('')
    set({ busy: 'Reading' })
    try {
      const x = f ? { ...f, files: await gather(list, new Map(f.files)) } : await recognise(await gather(list))
      setF(x)
      if (!x.refs.length || matches(x.refs, x.files).size === x.refs.length) await build(x)
    } catch (e) {
      setBad((e as Error).message)
    } finally {
      busy.current = false
      set({ busy: null })
    }
  }
  const first = ui(s => s.first)
  if (first) {
    ui.setState({ first: null })
    void Promise.resolve().then(() => take(first))
  }
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setOver(false)
      void take([...e.dataTransfer.files])
    },
  }
  if (m)
    return (
      <Sheet
        title="Your project is ready"
        onClose={shut}
        foot={
          <button className="c-b pri" onClick={() => go(m.project)}>
            Open project
          </button>
        }
      >
        <p className="br-ok">
          <Check size={18} />
          <b>{m.project.name}</b>
          <span>
            {m.layers} {m.layers === 1 ? 'layer' : 'layers'}
          </span>
        </p>
        {m.absent.length > 0 && (
          <>
            <h3>Clips to add</h3>
            <p className="c-note">Their places are kept. You can link each one later: {some(m.absent)}.</p>
          </>
        )}
        {m.notes.length > 0 && (
          <>
            <h3>What’s different</h3>
            <p className="c-note">Some things have no exact match here, or work a little differently: {m.notes.join('; ')}.</p>
          </>
        )}
        {f?.kind !== 'own' && (
          <p className="c-note">
            Timing, positions, keyframes, text and sound come over as closely as they can. Have a look through before you export.
          </p>
        )}
      </Sheet>
    )
  if (f) {
    const got = matches(f.refs, f.files),
      need = f.refs.filter(r => !got.has(r.key)).map(r => r.name)
    return (
      <Sheet
        title={f.name}
        onClose={shut}
        foot={
          <>
            <button className="c-b" onClick={() => void build(f).catch(fail)}>
              Open without them
            </button>
            <button
              className="c-b pri"
              onClick={() => void pickFiles(isPhone ? 'video/*,image/*,audio/*' : 'video/*,image/*,audio/*,.mkv,.mov').then(take)}
            >
              <Plus size={15} />
              Add clips
            </button>
          </>
        }
      >
        <p className="c-note">
          The edit is here, but {need.length === 1 ? 'one of its clips isn’t' : `${need.length} of its ${f.refs.length} clips aren’t`}. Pick{' '}
          {need.length === 1 ? 'it' : 'them'} from this device and {need.length === 1 ? 'it goes' : 'they go'} in the right place by name.
        </p>
        <ul className="br-l">
          {need.slice(0, 40).map(n => (
            <li key={n}>
              <CircleAlert size={15} />
              {n}
            </li>
          ))}
        </ul>
        {bad && (
          <p className="br-bad" role="alert">
            {bad}
          </p>
        )}
      </Sheet>
    )
  }
  return (
    <Sheet title="Open a project" onClose={shut}>
      <div className={cx('br-d', over && 'over')} {...drop}>
        <FileUp size={26} />
        <p>{isPhone ? 'Pick a project file, and its clips if you have them.' : 'Drop a project here, together with its clips.'}</p>
        <div>
          <button className="c-b pri" onClick={() => void pickFiles(ACCEPT).then(take)}>
            Choose files
          </button>
          {!isPhone && (
            <button className="c-b" onClick={() => void pickFolder().then(take)}>
              <FolderOpen size={15} />
              Choose a folder
            </button>
          )}
          {desktop && (
            <button
              className="c-b"
              onClick={() => {
                shut()
                void openProject()
              }}
            >
              Open a saved .editapp
            </button>
          )}
        </div>
      </div>
      {bad && (
        <p className="br-bad" role="alert">
          {bad}
        </p>
      )}
      <h3>What opens</h3>
      <ul className="br-l">
        <li>
          <b>EditApp projects</b>
          <span>.editapp, or .editpack with the clips inside</span>
        </li>
        <li>
          <b>Phone motion editor projects</b>
          <span>The shared XML, or the project package</span>
        </li>
        <li>
          <b>Phone and desktop video editor drafts</b>
          <span>The draft folder, or its draft_content.json{desktop ? '' : ' in a ZIP'}</span>
        </li>
      </ul>
    </Sheet>
  )
}
type Project2 = Made['project']
export const Bring = () => (ui(s => s.open) ? <Page /> : null)
