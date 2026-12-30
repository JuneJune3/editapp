import { useEffect, useState } from 'react'
import { Mic, MicOff, Phone, PhoneOff } from 'lucide-react'
import { answerCall, hangUp, leaveLobbyVoice, useCall } from '../cloud/call'
import { Face } from '../cloud/Cloud'
import { me } from '../cloud/supa'
import { mute, useVoice } from '../cloud/voice'
import { cx } from '../ui/bits'

const span = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
/** The ringing card, and a small bar for as long as a call lasts. Editing carries on underneath. */
export function CallUI() {
  const c = useCall(),
    v = useVoice(),
    [, tick] = useState(0),
    live = v.state === 'on'
  useEffect(() => {
    if (!live) return
    const h = setInterval(() => tick(x => x + 1), 1000)
    return () => clearInterval(h)
  }, [live])
  if (c.state === 'ringing')
    return (
      <div className="cl-ring" role="alertdialog" aria-label={`${c.who?.name} is calling`}>
        <Face id={c.who!.id} name={c.who!.name} size={58} />
        <b>{c.who!.name}</b>
        <span>is calling you</span>
        <div>
          <button className="no" onClick={() => void answerCall(false)}>
            <PhoneOff size={20} />
            Decline
          </button>
          <button className="yes" autoFocus onClick={() => void answerCall(true)}>
            <Phone size={20} />
            Answer
          </button>
        </div>
      </div>
    )
  if (c.state === 'idle' && v.state === 'off') return null
  const lobby = v.topic.startsWith('voice:'),
    end = lobby ? leaveLobbyVoice : hangUp,
    waiting = c.state === 'calling',
    alone = live && !v.peers.length,
    joining = live && v.peers.length > 0 && v.peers.every(p => p.state !== 'on')
  return (
    <div className="cl-bar" role="status" aria-label="Voice call">
      <span className="cl-faces">
        {me() && <Face id={me()!.id} name={me()!.name} size={26} ring talking={v.talking} />}
        {(v.peers.length
          ? v.peers.map(p => ({ id: p.person, name: p.name, talking: p.talking, muted: p.muted, k: p.id }))
          : c.who
            ? [{ ...c.who, talking: false, muted: false, k: 'w' }]
            : []
        ).map(p => (
          <span key={p.k} className={cx(p.muted && 'mu')}>
            <Face id={p.id} name={p.name} size={26} ring talking={p.talking} />
            {p.muted && <MicOff size={10} />}
          </span>
        ))}
      </span>
      <span className="cl-t">
        {waiting
          ? `Calling ${c.who?.name}…`
          : v.state === 'starting' || joining
            ? 'Connecting…'
            : alone
              ? lobby
                ? 'Waiting for others'
                : 'Connecting…'
              : span(Date.now() - v.since)}
      </span>
      {live && (
        <button
          className={cx(v.muted && 'on')}
          aria-pressed={v.muted}
          aria-label={v.muted ? 'Unmute' : 'Mute'}
          title={v.muted ? 'Unmute' : 'Mute'}
          onClick={() => mute()}
        >
          {v.muted ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
      )}
      <button className="no" aria-label="Hang up" title="Hang up" onClick={end}>
        <PhoneOff size={16} />
      </button>
    </div>
  )
}
