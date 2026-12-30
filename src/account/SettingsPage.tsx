import { useEffect, useState } from 'react'
import { Check, CloudDownload, Download, ExternalLink } from 'lucide-react'
import { useNet } from '../cloud/net'
import { dropFar, syncNow, useSync } from '../cloud/sync'
import { useAcc } from '../cloud/supa'
import { useMic } from '../cloud/voice'
import { setMode } from '../mobile/Mobile'
import { cx } from '../ui/bits'
import { desktop, isNative, isPhone } from '../ui/platform'
import { fail, set, toast, useS } from '../ui/store'
import { savedTemplates } from '../templates/saved'
import { inBeta, useBeta } from '../ui/beta'
import { hasPlus } from './plus'
import { askPlus } from '../plus/gate'
import { useUpdate, autoUpdates, checkUpdate, installUpdate, setBeta, VERSION } from '../ui/update'
import { openAccount } from './Account'
import { openCustomize } from './Customize'
import { dropSpeech, getSpeech, SPEECH_MB, speechReady, useSpeech } from '../ai/local/speech'
import { getPack, packReady, dropPack, PACK_MB, usePack } from './packs'
import { saveProfile, useProfile } from './profile'
import { change, useSettings } from './settings'
import { Colors, openSupport, useCanColor } from './Support'

function Row({ name, hint, children, id }: { name: string; hint?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <div className="st-row" id={id}>
      <div>
        <b>{name}</b>
        {hint && <span>{hint}</span>}
      </div>
      <div className="st-c">{children}</div>
    </div>
  )
}
const Sw = ({ on, name, go, off }: { on: boolean; name: string; go: (v: boolean) => void; off?: boolean }) => (
  <button className={cx('m-sw', on && 'on')} role="switch" aria-checked={on} aria-label={name} disabled={off} onClick={() => go(!on)}>
    <i />
  </button>
)
const Seg = <T extends string | number>({ v, opts, go, name }: { v: T; opts: [T, string][]; go: (v: T) => void; name: string }) => (
  <div className="m-seg" role="group" aria-label={name}>
    {opts.map(([k, n]) => (
      <button key={k} aria-pressed={v === k} onClick={() => go(k)}>
        {n}
      </button>
    ))}
  </div>
)

export function SettingsPage() {
  const s = useSettings(),
    who = useAcc(x => x.me),
    prof = useProfile(x => x.p),
    sync = useSync(),
    on = useNet(x => x.on),
    mode = useS(x => x.mode),
    q = useS(x => x.quality),
    blur = useS(x => x.blur),
    snap = useS(x => x.snap),
    off = useS(x => x.offline),
    pack = usePack(),
    hear = useSpeech(),
    beta = useBeta(),
    plus = hasPlus(),
    upd = useUpdate(),
    color = useCanColor()
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]),
    [used, setUsed] = useState<number | null>(null),
    [saved, setSaved] = useState(0),
    [bin, setBin] = useState(false),
    gone = who && s.sync ? sync.far.filter(f => f.gone_at) : [],
    [note, setNote] = useState(typeof Notification === 'undefined' ? 'none' : Notification.permission)
  useEffect(() => {
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then(d => setMics(d.filter(x => x.kind === 'audioinput' && x.label)))
      .catch(() => {})
    if (!desktop)
      void navigator.storage
        ?.estimate?.()
        .then(e => setUsed(e.usage ?? null))
        .catch(() => {})
    void packReady()
    void speechReady()
    void savedTemplates().then(l => setSaved(l.length))
  }, [])
  return (
    <div className="st">
      <h3>Editing</h3>
      <Row name="Editor style" hint="Both open the same projects.">
        <Seg
          name="Editor style"
          v={mode ?? 'mobile'}
          opts={[
            ['mobile', 'Mobile'],
            ['pro', 'Pro'],
          ]}
          go={m => void setMode(m)}
        />
      </Row>
      <Row name="Preview quality" hint="Auto plays a little softer when this device can’t keep up. Exports are always full quality.">
        <Seg
          name="Preview quality"
          v={s.ease ? 'auto' : q <= 0.25 ? 'low' : q < 0.5 ? 'mid' : 'high'}
          opts={[
            ['auto', 'Auto'],
            ['low', 'Fast'],
            ['mid', 'Medium'],
            ['high', 'High'],
          ]}
          go={v => {
            change({ ease: v === 'auto' })
            set({ quality: v === 'low' ? 0.25 : v === 'mid' || (v === 'auto' && isPhone) ? 0.33 : 0.5 })
          }}
        />
      </Row>
      {color !== 'no' && (
        <Row name="App color" hint={color === 'yes' ? 'Thank you for supporting EditApp.' : 'A thank-you for people who support EditApp.'}>
          {color === 'yes' ? (
            <Colors />
          ) : (
            <button className="c-b" onClick={openSupport}>
              Support
            </button>
          )}
        </Row>
      )}
      <Row name="Buttons, shortcuts and presets" hint="Choose what shows, where, and which keys do what.">
        <button className="c-b" onClick={() => openCustomize()}>
          Make it yours
        </button>
      </Row>
      <Row name="Motion blur while previewing">
        <Sw name="Motion blur while previewing" on={blur} go={v => set({ blur: v })} />
      </Row>
      <Row name="Snap to beats and edges">
        <Sw name="Snap to beats and edges" on={snap} go={v => set({ snap: v })} />
      </Row>

      <h3>Saving and exporting</h3>
      <Row
        name="Projects on every device"
        hint={
          !who ? (
            'Sign in to use this.'
          ) : sync.note ? (
            sync.note
          ) : s.sync ? (
            <>Your edits are kept in your account. Clips stay on the device they're on.{sync.busy ? ' Checking…' : ''}</>
          ) : (
            'Projects stay on this device only.'
          )
        }
      >
        {who ? (
          <>
            <Sw name="Projects on every device" on={s.sync} go={v => change({ sync: v })} />
            {s.sync && (
              <button className="c-b" disabled={sync.busy || !on} onClick={() => void syncNow()}>
                Sync now
              </button>
            )}
          </>
        ) : (
          <button className="c-b" onClick={() => openAccount('me')}>
            Sign in
          </button>
        )}
      </Row>
      {gone.length > 0 && (
        <Row name="Recently deleted" hint="Kept for 30 days.">
          <button className="c-b" aria-expanded={bin} onClick={() => setBin(!bin)}>
            {bin ? 'Hide' : `Show ${gone.length}`}
          </button>
        </Row>
      )}
      {bin && (
        <ul className="st-bin">
          {gone.map(f => (
            <li key={f.id}>
              {f.thumb ? <img src={f.thumb} alt="" /> : <i />}
              <b>{f.name}</b>
              <button
                className="c-b"
                disabled={!on}
                onClick={() =>
                  void dropFar(f.id, true)
                    .then(() => toast(`“${f.name}” is back in your projects.`))
                    .catch(fail)
                }
              >
                Bring back
              </button>
            </li>
          ))}
        </ul>
      )}
      <Row name="Usual export size">
        <Seg
          name="Usual export size"
          v={s.res}
          opts={[
            [720, '720p'],
            [1080, '1080p'],
            [0, 'Project'],
          ]}
          go={v => change({ res: v })}
        />
      </Row>
      <Row
        name="“Made with EditApp” ending"
        hint="A one and a half second ending. Leave it on and get 3 AI credits on each day you export."
      >
        <Sw name="Made with EditApp ending" on={s.ending} go={v => change({ ending: v })} />
      </Row>

      <h3>Calls and messages</h3>
      <Row name="Friend requests" hint="Only friends can ever text or call you.">
        <Seg
          name="Friend requests"
          v={prof?.reach ?? 'friends'}
          opts={[
            ['friends', 'Allow'],
            ['nobody', 'Off'],
          ]}
          go={v => {
            if (prof) void saveProfile({ reach: v }).catch(fail)
          }}
        />
      </Row>
      <Row name="Sounds">
        <Sw name="Sounds" on={s.sounds} go={v => change({ sounds: v })} />
      </Row>
      {note !== 'none' && !isNative && (
        <Row
          name="Notifications"
          hint={
            note === 'denied' ? 'Turned off in your browser’s settings for this site.' : 'When EditApp is open but behind another window.'
          }
        >
          {note === 'granted' ? (
            <span className="st-ok">
              <Check size={15} />
              On
            </span>
          ) : (
            <button className="c-b" disabled={note === 'denied'} onClick={() => void Notification.requestPermission().then(setNote)}>
              Turn on
            </button>
          )}
        </Row>
      )}
      {mics.length > 1 && (
        <Row name="Microphone">
          <select
            className="c-in"
            value={s.mic}
            aria-label="Microphone"
            onChange={e => {
              change({ mic: e.target.value })
              void useMic(e.target.value).catch(fail)
            }}
          >
            <option value="">The usual one</option>
            {mics.map(m => (
              <option key={m.deviceId} value={m.deviceId}>
                {m.label}
              </option>
            ))}
          </select>
        </Row>
      )}

      <h3>Without a connection</h3>
      <Row
        name="The editor, effects and fonts"
        hint={off === 'no' ? 'This browser won’t keep a copy, so it needs a connection to open.' : undefined}
      >
        {off === 'no' ? null : (
          <span className="st-ok">
            <Check size={15} />
            On this device
          </span>
        )}
      </Row>
      <Row
        name="AI without a connection"
        hint={
          hear.state === 'get'
            ? `Downloading, ${Math.round(hear.done * 100)}%`
            : hear.state === 'have'
              ? 'Captions, clips, opening lines and editing by typing. Simpler than the online AI, and it uses no credits.'
              : `Captions, clips and more when you’re offline. ${SPEECH_MB} MB.`
        }
      >
        {hear.state === 'have' ? (
          <>
            <span className="st-ok">
              <Check size={15} />
              On this device
            </span>
            <button className="c-link" onClick={() => void dropSpeech()}>
              Remove
            </button>
          </>
        ) : (
          <button
            className="c-b"
            disabled={hear.state === 'get' || !on}
            onClick={() =>
              void getSpeech()
                .then(() => toast('The AI works offline now.'))
                .catch(fail)
            }
          >
            <CloudDownload size={15} />
            {hear.state === 'get' ? 'Downloading' : 'Download'}
          </button>
        )}
      </Row>
      {hear.state === 'have' && (
        <Row
          name="Always use the AI on this device"
          hint="Nothing is sent anywhere and no credits are used, but it knows less and takes longer."
        >
          <Sw name="Always use the AI on this device" on={s.here === 'always'} go={v => change({ here: v ? 'always' : 'offline' })} />
        </Row>
      )}
      <Row
        name="Background remover, face tracking and rare sound formats"
        hint={
          pack.state === 'have' && !desktop && !isNative
            ? undefined
            : pack.state === 'get'
              ? `Downloading, ${Math.round(pack.done * 100)}%`
              : desktop || isNative
                ? undefined
                : `Get it before a trip. ${PACK_MB} MB.`
        }
      >
        {pack.state === 'have' ? (
          <>
            <span className="st-ok">
              <Check size={15} />
              On this device
            </span>
            {!desktop && !isNative && (
              <button className="c-link" onClick={() => void dropPack()}>
                Remove
              </button>
            )}
          </>
        ) : (
          <button
            className="c-b"
            disabled={pack.state === 'get' || !on}
            onClick={() =>
              void getPack()
                .then(() => toast('Background remover is ready offline.'))
                .catch(fail)
            }
          >
            <CloudDownload size={15} />
            {pack.state === 'get' ? 'Downloading' : 'Download'}
          </button>
        )}
      </Row>
      <Row name="Saved templates" hint="Open a template and press Save to keep it here.">
        <span className="st-ok">{saved || 'None'}</span>
      </Row>
      {used !== null && (
        <Row name="Space used on this device" hint="Mostly the clips you've imported.">
          <span>{used > 1e9 ? (used / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(used / 1e6)) + ' MB'}</span>
        </Row>
      )}

      <h3>About</h3>
      <Row
        name={`EditApp ${VERSION}${inBeta ? ' beta' : ''}`}
        hint={
          upd.state === 'new'
            ? `Version ${upd.version} is out.`
            : upd.state === 'get'
              ? `Getting version ${upd.version}, ${Math.round(upd.done * 100)}%`
              : upd.state === 'ready'
                ? `Version ${upd.version} is ready.`
                : upd.state === 'ok'
                  ? 'You have the newest version.'
                  : undefined
        }
      >
        {(desktop || isNative) &&
          (upd.state === 'ready' || upd.state === 'new' ? (
            <button className="c-b pri" onClick={() => void installUpdate().catch(fail)}>
              <Download size={15} />
              Update
            </button>
          ) : (
            <button
              className="c-b"
              disabled={upd.state === 'look' || upd.state === 'get' || !on}
              onClick={() => void checkUpdate(true).catch(fail)}
            >
              {upd.state === 'look' ? 'Checking…' : 'Check for updates'}
            </button>
          ))}
      </Row>
      <Row
        name="Beta updates"
        hint={
          plus
            ? 'New versions before everyone else. They can have bugs. Your projects stay where they are.'
            : 'New versions before everyone else. Comes with EditApp Plus.'
        }
      >
        <Sw
          name="Beta updates"
          on={beta}
          go={v => {
            if (v && !hasPlus()) return askPlus({ what: 'look', name: '' })
            void setBeta(v).catch(fail)
          }}
        />
      </Row>
      {isNative && (
        <Row name="Update by itself" hint="New versions download on Wi-Fi and install while you're not using the app.">
          <Sw
            name="Update by itself"
            on={s.updates}
            go={v => {
              change({ updates: v })
              void autoUpdates(v)
                .then(() => {
                  if (v) void checkUpdate(true)
                })
                .catch(() => {})
            }}
          />
        </Row>
      )}
      <p className="st-links">
        {[
          ['Privacy', 'https://editapp.pages.dev/privacy.html'],
          ['Terms', 'https://editapp.pages.dev/terms.html'],
          ['Report a problem', 'https://github.com/JuneJune3/editapp/issues'],
          ['Source code', 'https://github.com/JuneJune3/editapp'],
          ['Credits', 'https://github.com/JuneJune3/editapp/blob/main/NOTICE.md'],
        ].map(([n, u]) => (
          <a key={u} href={u} target="_blank" rel="noreferrer">
            {n}
            <ExternalLink size={12} />
          </a>
        ))}
      </p>
    </div>
  )
}
