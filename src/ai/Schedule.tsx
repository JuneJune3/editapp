import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Calendar, ExternalLink, Trash2, Upload, Video, X } from 'lucide-react'
import { fail, openComp, set as setS, toast, useS } from '../ui/store'
import { cx } from '../ui/bits'
import { me } from '../cloud/supa'
import { removePost, updatePost, useQueue, type Post } from './queue'
import { whenLabel } from './schedtime'
import { connectYouTube, renderComp, uploadToYouTube, youtubeReady } from './youtube'
import './ai.css'

const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openSchedule = () => ui.setState({ open: true })
const shut = () => ui.setState({ open: false })

function Row({ p, connected, onPost }: { p: Post; connected: boolean; onPost: (p: Post) => void }) {
  const gone = !useS(s => s.project.comps[p.comp])
  return <li className={cx('sc-item', p.status === 'posted' && 'done')}>
    <div className="sc-head">
      <input className="sc-at" type="datetime-local" value={p.at} onChange={e => updatePost(p.id, { at: e.target.value })} aria-label="Post time" />
      <span className="sc-when">{whenLabel(p.at)}</span>
      <button className="sc-x" aria-label="Remove" onClick={() => removePost(p.id)}><Trash2 size={15} /></button>
    </div>
    <input className="c-in" value={p.title} onChange={e => updatePost(p.id, { title: e.target.value })} aria-label="Title" />
    <textarea className="c-in sc-cap" rows={2} value={p.caption} onChange={e => updatePost(p.id, { caption: e.target.value })} aria-label="Caption" />
    <div className="sc-acts">
      {gone ? <span className="sc-gone">Clip deleted</span> : <button className="c-b" onClick={() => { openComp(p.comp); shut() }}><ExternalLink size={14} />Open</button>}
      {p.status === 'posted' ? <span className="sc-posted">Uploaded</span>
        : !gone && connected && <button className="c-b pri" onClick={() => onPost(p)}><Upload size={14} />Upload (scheduled)</button>}
    </div>
  </li>
}

export function Schedule() {
  const open = ui(s => s.open)
  const posts = useQueue(s => s.posts)
  const ready = useQueue(s => s.ready)
  const [connected, setConnected] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) void youtubeReady().then(setConnected) }, [open])
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [open])
  if (!open || !ready) return null

  const post = async (p: Post) => {
    setBusy(p.id)
    try {
      const blob = await renderComp(p.comp, (d, n) => setS({ busy: `Rendering ${p.title} — ${Math.round(d / n * 100)}%` }))
      setS({ busy: 'Uploading to YouTube…' })
      await uploadToYouTube(blob, { title: p.title, description: p.caption, publishAt: p.at })
      updatePost(p.id, { status: 'posted' })
      toast('Uploaded. It will go live at its scheduled time (private until your YouTube app is approved).')
    } catch (e) { fail(e) } finally { setBusy(null); setS({ busy: null }) }
  }
  const connect = async () => { try { await connectYouTube(); setConnected(true); toast('Finishing in your browser…') } catch (e) { fail(e) } }

  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) shut() }}>
    <div className="c-sheet sc-sheet" role="dialog" aria-modal="true" aria-label="Posting schedule" ref={box} onKeyDown={e => e.stopPropagation()}>
      <header><h2>Posting schedule</h2><button className="x" aria-label="Close" onClick={shut}><X size={18} /></button></header>
      <div className="c-body">
        {!posts.length ? <div className="sc-empty"><Calendar size={28} /><p>Nothing scheduled yet. Use <b>Find clips with AI</b> and tick “Put them on a posting schedule”.</p></div> : <>
          <div className="sc-yt">
            {connected ? <span className="sc-ok"><Video size={15} />YouTube connected</span>
              : <button className="c-b" onClick={connect}><Video size={15} />Connect YouTube</button>}
            {!me() && <span className="c-note">Sign in to post.</span>}
          </div>
          <ul className="sc-list">{posts.map(p => <Row key={p.id} p={p} connected={connected && !busy} onPost={post} />)}</ul>
          <p className="c-note">YouTube releases each clip at its time on its own, so nothing has to be running here. Uploads stay private until your YouTube app passes Google’s review. TikTok has no auto-post yet — open a clip and export it to post by hand.</p>
        </>}
      </div>
    </div></div>
}
