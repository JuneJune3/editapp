import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { History, RotateCcw } from 'lucide-react'
import { Sheet } from '../cloud/Cloud'
import { fail, toast, undo, useS } from './store'
import { keepVersion, restoreVersion, versions, type Version } from './history'

const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openVersions = () => ui.setState({ open: true })
const shut = () => ui.setState({ open: false })
const when = (t: number) => {
  const m = Math.round((Date.now() - t) / 6e4),
    d = new Date(t)
  return m < 1
    ? 'Just now'
    : m < 60
      ? `${m} ${m === 1 ? 'minute' : 'minutes'} ago`
      : d.toDateString() === new Date().toDateString()
        ? `Today at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function Page() {
  const id = useS(s => s.project.id),
    [list, setList] = useState<Version[] | null>(null)
  const load = () =>
    versions(id)
      .then(setList)
      .catch(e => {
        setList([])
        fail(e)
      })
  useEffect(() => {
    void load()
  }, [id])
  const back = async (v: Version) => {
    try {
      if (await restoreVersion(v)) {
        shut()
        toast(`Back to how it was ${when(v.at).toLowerCase()}.`, false, { label: 'Undo', run: undo })
      }
    } catch (e) {
      fail(e)
    }
  }
  return (
    <Sheet
      title="Version history"
      onClose={shut}
      foot={
        <button
          className="c-b"
          onClick={async () => {
            await keepVersion('You saved this one')
            await load()
            toast('This version is kept.')
          }}
        >
          <History size={15} />
          Keep this version
        </button>
      }
    >
      <p className="c-note">
        Copies are kept on this device while you work, for a month. Going back is an ordinary change, so you can undo it.
      </p>
      {!list ? null : !list.length ? (
        <div className="c-none">
          <History size={24} />
          <p>Nothing kept yet. The first copy is made a few minutes into editing.</p>
        </div>
      ) : (
        <ul className="vs">
          {list.map(v => (
            <li key={v.id}>
              {v.thumb ? <img src={v.thumb} alt="" /> : <i />}
              <div>
                <b>{when(v.at)}</b>
                <span>
                  {v.why} · {v.layers} {v.layers === 1 ? 'layer' : 'layers'}
                </span>
              </div>
              <button className="c-b" onClick={() => void back(v)}>
                <RotateCcw size={14} />
                Go back
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
export const Versions = () => (ui(s => s.open) ? <Page /> : null)
