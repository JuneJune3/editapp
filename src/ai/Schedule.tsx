import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Calendar, CloudOff, ExternalLink, HardDriveDownload, Trash2, Upload, Video, X } from 'lucide-react'
import { fail, get, openComp, set as setS, toast, useS } from '../ui/store'
import { cx } from '../ui/bits'
import { me } from '../cloud/supa'
import { online, useNet, whenBack } from '../cloud/net'
import { dropFile, keepFile, keptFile, removePost, updatePost, useQueue, type Post } from './queue'
import { whenLabel } from './schedtime'
import { connectYouTube, renderComp, shortsText, uploadToYouTube, youtubeState } from './youtube'
import './ai.css'

const ui = create<{ open: boolean }>(() => ({ open: false }))
export const openSchedule = () => ui.setState({ open: true })
const shut = () => ui.setState({ open: false })

function Row({ p, connected, busy, on, onPost, onReady }: { p: Post; connected: boolean; busy: boolean; on: boolean; onPost: (p: Post) => void; onReady: (p: Post) => void }) {
  const here = !!useS(s => s.project.comps[p.comp]), can = here || !!p.ready
  return <li className={cx('sc-item', p.status === 'posted' && 'done')}>
    <div className="sc-head">
      <input className="sc-at" type="datetime-local" value={p.at} onChange={e => updatePost(p.id, { at: e.target.value })} aria-label="Post time" />
      <span className="sc-when">{whenLabel(p.at)}</span>
      <button className="sc-x" aria-label="Remove" onClick={() => removePost(p.id)}><Trash2 size={15} /></button>
    </div>
    <input className="c-in" value={p.title} onChange={e => updatePost(p.id, { title: e.target.value })} aria-label="Title" />
    <textarea className="c-in sc-cap" rows={2} value={p.caption} onChange={e => updatePost(p.id, { caption: e.target.value })} aria-label="Caption" />
    <div className="sc-acts">
      {here ? <button className="c-b" onClick={() => { openComp(p.comp); shut() }}><ExternalLink size={14} />Open</button> : !can && <span className="sc-gone">Open its project first</span>}
      {p.status === 'posted' ? <span className="sc-posted">Uploaded</span> : <>
        {p.ready ? <span className="sc-ready"><CloudOff size={13} />{on ? 'Ready to go up' : 'Goes up when you’re back online'}</span> : here && <button className="c-b" disabled={busy} title="Make the video now, upload it later" onClick={() => onReady(p)}><HardDriveDownload size={14} />Upload later</button>}
        {can && on && connected && <button className="c-b pri" disabled={busy} onClick={() => onPost(p)}><Upload size={14} />Upload</button>}</>}
    </div>
  </li>
}

/** Render one (unless that's done already) and hand it to YouTube with its release time. */
async function send(p: Post, tag = '') {
  const c = get().project.comps[p.comp]; let blob = p.ready ? await keptFile(p.id) : undefined, m = p.ready
  if (!blob) { if (!c) throw new Error(`Open the project “${p.title}” came from, then upload it.`); blob = await renderComp(p.comp, (d, n) => setS({ busy: `${tag}Rendering ${p.title}, ${Math.round(d / n * 100)}%` })); m = { bytes: blob.size, w: c.w, h: c.h, dur: c.dur } }
  setS({ busy: `${tag}Uploading ${p.title} to YouTube…` })
  // a time already passed would be refused, so those go up right away
  const at = p.at && new Date(p.at).getTime() > Date.now() + 15 * 60e3 ? p.at : undefined
  await uploadToYouTube(blob, { title: p.title, description: shortsText(p.caption, m!.w, m!.h, m!.dur), publishAt: at })
  updatePost(p.id, { status: 'posted' }); void dropFile(p.id)
}
async function getReady(p: Post) {
  const c = get().project.comps[p.comp]; if (!c) return
  try { const b = await renderComp(p.comp, (d, n) => setS({ busy: `Making ${p.title}, ${Math.round(d / n * 100)}%` })); await keepFile(p.id, b, { w: c.w, h: c.h, dur: c.dur }); toast(online() ? 'It’s ready. Upload it whenever you like.' : 'It’s ready, and goes up by itself when you’re back online.') } catch (e) { fail(e) } finally { setS({ busy: null }) }
}
/** When the connection comes back, the videos made in the meantime go up by themselves. */
let sending = false
async function catchUp() {
  const todo = useQueue.getState().posts.filter(p => p.ready && p.status === 'planned'); if (!todo.length || sending || !me()) return
  const st = await youtubeState(); if (st !== 'ready') { if (st === 'expired') toast(`${todo.length} ${todo.length === 1 ? 'video is' : 'videos are'} ready to upload. YouTube needs a quick reconnect first.`, false, { label: 'Open', run: openSchedule }); return }
  sending = true; let done = 0; try { for (const p of todo) { await send(p, todo.length > 1 ? `${done + 1} of ${todo.length}. ` : ''); done++ } toast(done === 1 ? `“${todo[0].title}” is on YouTube, waiting for its time.` : `${done} videos are on YouTube, waiting for their time.`) } catch (e) { fail(e) } finally { sending = false; setS({ busy: null }) }
}
export function startUploads() { whenBack(() => setTimeout(() => void catchUp(), 2500)); setTimeout(() => { if (online()) void catchUp() }, 6000) }

export function Schedule() {
  const open = ui(s => s.open)
  const posts = useQueue(s => s.posts), on = useNet(s => s.on)
  const ready = useQueue(s => s.ready)
  const [yt, setYt] = useState<'ready' | 'expired' | 'no'>('no'), connected = yt === 'ready'
  const [busy, setBusy] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const look = () => void youtubeState().then(setYt); look(); const h = setInterval(look, 20000); return () => clearInterval(h) }, [open])
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); shut() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [open])
  if (!open || !ready) return null

  const post = async (p: Post) => {
    setBusy(p.id)
    try { await send(p); toast('Uploaded. YouTube releases it at its time.') }
    catch (e) { fail(e); void youtubeState().then(setYt) } finally { setBusy(null); setS({ busy: null }) }
  }
  const postAll = async () => {
    const todo = posts.filter(p => p.status !== 'posted'); setBusy('all'); let done = 0
    try { for (const p of todo) { await send(p, `${done + 1} of ${todo.length}. `); done++ } toast(`All ${done} uploaded. YouTube releases each one at its time.`) }
    catch (e) { fail(e); if (done) toast(`${done} uploaded before it stopped.`); void youtubeState().then(setYt) } finally { setBusy(null); setS({ busy: null }) }
  }
  const connect = async () => { try { await connectYouTube(); toast('Finishing the YouTube connection…') } catch (e) { fail(e) } }
  const left = posts.filter(p => p.status !== 'posted').length

  return <div className="c-veil" onPointerDown={e => { if (e.target === e.currentTarget) shut() }}>
    <div className="c-sheet sc-sheet" role="dialog" aria-modal="true" aria-label="Posting schedule" ref={box} onKeyDown={e => e.stopPropagation()}>
      <header><h2>Posting schedule</h2><button className="x" aria-label="Close" onClick={shut}><X size={18} /></button></header>
      <div className="c-body">
        {!posts.length ? <div className="sc-empty"><Calendar size={28} /><p>Nothing scheduled yet. Use <b>Find clips with AI</b> and tick “Put them on a posting schedule”.</p></div> : <>
          {!on ? <p className="c-off"><CloudOff size={15} />You're offline. Press “Upload later” to make a video now, and it goes up when you're back.</p> : <div className="sc-yt">
            {connected ? <span className="sc-ok"><Video size={15} />YouTube connected</span>
              : <button className="c-b" onClick={connect} disabled={!me()}><Video size={15} />{yt === 'expired' ? 'Reconnect YouTube' : 'Connect YouTube'}</button>}
            {connected && left > 1 && <button className="c-b pri" disabled={!!busy} onClick={postAll}><Video size={15} />Upload all {left}</button>}
            {!me() && <span className="c-note">Sign in to post.</span>}
          </div>}
          <ul className="sc-list">{posts.map(p => <Row key={p.id} p={p} connected={connected} busy={!!busy} on={on} onPost={post} onReady={async x => { setBusy(x.id); await getReady(x); setBusy(null) }} />)}</ul>
          <p className="c-note">Upload them all at once: YouTube releases each one at its time, even with this app closed. Until Google finishes reviewing EditApp’s YouTube access, uploads stay private on your channel. TikTok has no auto-post yet, so open a clip and use Quick export to post it by hand.</p>
        </>}
      </div>
    </div></div>
}
