import { useEffect, useState } from 'react'
import { canEncodeVideo } from 'mediabunny'
import {
  ArrowRight,
  Download,
  Ellipsis,
  FolderOpen,
  History,
  Image as ImageIcon,
  LifeBuoy,
  AudioLines,
  SlidersHorizontal,
  LayoutTemplate,
  Scissors,
  Smartphone,
  Sparkles,
  Trophy,
  GraduationCap,
} from 'lucide-react'
import { mkProject, mkComp } from '../core/factory'
import { four } from '../engine/renderer'
import { END, isTall } from './render'
import { QUICK, quick, useExport } from './useExport'
import { change, setting, useSettings } from '../account/settings'
import { useAcc } from '../cloud/supa'
import { presetFrom } from '../core/presets'
import { Color, Modal, Num, Pick, popup } from './bits'
import { leave, openProject, recover, recovery, savePresets, usedFonts, type Recent } from './persist'
import { desktop, download, getData, setData } from './platform'
import { openNew } from './library'
import { copyShown, openShown, removeShown, renameShown, styleFrom, Thumb, useProjects, Where } from './Projects'
import { installUpdate, useUpdate, VERSION } from './update'
import { setMode } from '../mobile/Mobile'
import { openSample } from './example'
import { comp, edit, editComp, fail, resizeComp, get, openComp, selected, set, toast, useS } from './store'
import { SharedHome } from '../cloud/Cloud'
import type { Shown } from '../cloud/sync'
import { startClipping } from '../ai/AI'
import { ClipsView, HomeTabs, useHomeTab } from '../ai/ClipsTab'
import { makeTemplate, openTemplates, TemplateRow } from '../templates/Templates'
import { useNet } from '../cloud/net'
import { openRecover } from './Recover'
import { openBring } from '../bring/Import'
import { openChallenge } from '../community/Challenge'
import { openLook } from '../ideas/Look'
import { exportStill, type StillKind } from './photo'
import { FormatPick, useFormat, whereTo } from './formats'
import { startPhoto } from '../photo/start'
import { startStudio } from '../studio/start'
import { arrange, useCustom } from '../account/custom'
import { BUTTONS } from '../account/buttons'
import { openCustomize } from '../account/Customize'

export const SIZES: [string, string, number, number][] = [
  ['9:16', 'TikTok, Reels, Shorts', 9, 16],
  ['4:5', 'Instagram post', 4, 5],
  ['1:1', 'Square', 1, 1],
  ['3:4', 'Portrait photo', 3, 4],
  ['2:3', 'Pinterest', 2, 3],
  ['16:9', 'YouTube', 16, 9],
  ['4:3', 'Classic', 4, 3],
  ['3:2', 'Photo', 3, 2],
  ['21:9', 'Cinema', 21, 9],
]
/** The shape of the first video or photo in a project, for a "match the clip" format. */
export const clipShape = (p: { assets: Record<string, { kind: string; w: number; h: number }> }): [number, number] | null => {
  const a = Object.values(p.assets).find(x => (x.kind === 'video' || x.kind === 'image') && x.w && x.h)
  return a ? [a.w, a.h] : null
}
const even = (x: number) => Math.round(x / 2) * 2
interface Cfg {
  name: string
  w: number
  h: number
  fps: number
  dur: number
  bg: [number, number, number]
  shutter: number
}
function CompForm({ v, on, noDur }: { v: Cfg; on: (c: Cfg) => void; noDur?: boolean }) {
  const p = (o: Partial<Cfg>) => on({ ...v, ...o }),
    short = Math.min(v.w, v.h),
    ratio = SIZES.find(s => Math.abs(s[2] / s[3] - v.w / v.h) < 0.01)?.[0]
  const dim = (a: number, b: number, s: number) => (a >= b ? { h: s, w: even((s * a) / b) } : { w: s, h: even((s * b) / a) })
  return (
    <div className="form">
      <label className="f">
        <span>Name</span>
        <input value={v.name} maxLength={80} onChange={e => p({ name: e.target.value })} onKeyDown={e => e.stopPropagation()} />
      </label>
      <div className="f">
        <span>Shape</span>
        <div className="ratios">
          {SIZES.map(([n, t, a, b]) => (
            <button key={n} type="button" title={t} aria-pressed={ratio === n} onClick={() => p(dim(a, b, short))}>
              <i style={{ aspectRatio: `${a}/${b}`, [a > b ? 'width' : 'height']: 26 }} />
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="f">
        <span>Resolution</span>
        <div className="row">
          <Pick
            v={[720, 1080, 1440, 2160].includes(short) ? short : 0}
            label="Resolution"
            on={s => s && p(dim(v.w, v.h, s))}
            opts={[
              [720, '720p'],
              [1080, '1080p'],
              [1440, '1440p'],
              [2160, '4K'],
              ...([720, 1080, 1440, 2160].includes(short) ? [] : [[0, 'Custom'] as [number, string]]),
            ]}
          />
          <Num v={v.w} min={16} max={4096} label="Width" on={w => p({ w: even(w) })} />
          <em>×</em>
          <Num v={v.h} min={16} max={4096} label="Height" on={h => p({ h: even(h) })} />
        </div>
      </div>
      <div className="f">
        <span>Frame rate</span>
        <Pick
          v={v.fps}
          label="Frame rate"
          on={fps => p({ fps })}
          opts={[
            [24, '24 fps'],
            [25, '25 fps'],
            [30, '30 fps'],
            [50, '50 fps'],
            [60, '60 fps'],
            ...([24, 25, 30, 50, 60].includes(v.fps) ? [] : [[v.fps, `${v.fps} fps`] as [number, string]]),
          ]}
        />
      </div>
      {!noDur && (
        <div className="f">
          <span>Length</span>
          <Num v={v.dur} min={0.1} max={3600} step={0.5} unit="s" label="Length" on={dur => p({ dur })} />
        </div>
      )}
      <div className="f">
        <span>Background</span>
        <Color v={v.bg} label="Background color" on={c => p({ bg: c as Cfg['bg'] })} />
      </div>
    </div>
  )
}
const DEF: Cfg = { name: '', w: 1080, h: 1920, fps: 30, dur: 15, bg: [0, 0, 0], shutter: 180 }

const Curve = () => (
  <svg className="hero-curve" viewBox="0 0 800 300" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="hc">
        <stop offset="0" stopColor="#ff6b45" stopOpacity="0" />
        <stop offset=".5" stopColor="#ff6b45" />
        <stop offset="1" stopColor="#ffb03a" stopOpacity=".15" />
      </linearGradient>
    </defs>
    <path vectorEffect="non-scaling-stroke" d="M0 270C210 270 250 262 330 190S470 40 800 36" />
  </svg>
)
const HOME = (on: boolean): { id: string; icon: any; run: () => void; off?: boolean; main?: boolean; tag?: string }[] => [
  { id: 'Find clips with AI', icon: Scissors, run: startClipping, main: true },
  { id: 'Audio studio', icon: AudioLines, run: startStudio, main: true, tag: 'New' },
  { id: 'Templates', icon: LayoutTemplate, run: () => openTemplates(), main: true },
  { id: 'Edit a photo', icon: ImageIcon, run: startPhoto, main: true },
  { id: 'Challenges', icon: Trophy, run: openChallenge, off: !on, main: true },
  { id: 'Open or import', icon: FolderOpen, run: () => openBring() },
  { id: 'Recover projects', icon: LifeBuoy, run: openRecover },
  {
    id: 'Explore the example',
    icon: Sparkles,
    run: () => {
      void openSample().then(usedFonts)
    },
  },
  { id: 'Learn from an edit', icon: GraduationCap, run: openLook },
  { id: 'Mobile style', icon: Smartphone, run: () => void setMode('mobile') },
]
BUTTONS.home = () => HOME(true)
export function Home() {
  const [v, setV] = useState<Cfg>(DEF),
    [recent, setRecent] = useState<Recent[]>([]),
    [rec, setRec] = useState<Awaited<ReturnType<typeof recovery>>>(null),
    upd = useUpdate(),
    on = useNet(s => s.on),
    tab = useHomeTab(),
    lib = useProjects() ?? [],
    [all, setAll] = useState(false),
    [gone, setGone] = useState<Shown | null>(null),
    [name, setName] = useState<{ id: string; v: string } | null>(null)
  useEffect(() => {
    void getData<Recent[]>('recent', []).then(setRecent)
    void recovery().then(setRec)
    void getData<Cfg>('lastcomp', DEF).then(c => setV({ ...DEF, ...c, name: '' }))
  }, [])
  const go = () => {
    const { name, ...c } = v
    void setData('lastcomp', v)
    const p = mkProject(name.trim() || 'Untitled', { name: 'Main', ...c })
    openNew(p)
  }
  const cz = useCustom(),
    own = arrange('home', HOME(on), b => b.id, cz)
  return (
    <main className="home">
      <div className="hero">
        <Curve />
        <Mark s={44} />
        <h1>EditApp</h1>
        <p>Layers, keyframes, velocity, shakes and 3D, on one timeline.</p>
        <div className="ctas">
          {own
            .filter(b => b.main)
            .map(({ id, icon: I, run, off, tag }, i) => (
              <button key={id} className={i ? 'photocta' : 'clipcta'} disabled={off} onClick={run}>
                <I size={18} />
                {id}
                {tag && <em>{tag}</em>}
              </button>
            ))}
        </div>
        <div className="hl">
          {own
            .filter(b => !b.main)
            .map(({ id, icon: I, run, off }) => (
              <button key={id} disabled={off} onClick={run}>
                <I size={16} />
                {id}
              </button>
            ))}
          <button title="Change these buttons" aria-label="Change these buttons" onClick={() => openCustomize()}>
            <SlidersHorizontal size={16} />
          </button>
        </div>
        {lib.length < 4 && <TemplateRow />}
        <SharedHome />
        {desktop && upd.state === 'new' && (
          <div className="rec upd">
            <Download size={16} />
            <div>
              <b>Version {upd.version} is out</b>
              <span>You have {VERSION}. Your projects stay as they are.</span>
            </div>
            <button className="b2 pri" onClick={() => void installUpdate()}>
              Get it
            </button>
          </div>
        )}
        {rec && (
          <div className="rec">
            <History size={16} />
            <div>
              <b>Unsaved work from {new Date(rec.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</b>
              <span>“{rec.project.name}” wasn’t saved before the app closed.</span>
            </div>
            <button
              className="b2 pri"
              onClick={() => {
                try {
                  recover(rec)
                } catch (e) {
                  fail(e)
                }
              }}
            >
              Restore
            </button>
            <button
              className="b2"
              onClick={() => {
                void setData('recovery', null)
                setRec(null)
              }}
            >
              Discard
            </button>
          </div>
        )}
        <HomeTabs projects={lib.length} />
        {tab === 'clips' && (
          <div className="hm-page">
            <ClipsView onFind={startClipping} />
          </div>
        )}
        {tab !== 'clips' && !lib.length && <p className="c-note">Your projects show up here and save by themselves.</p>}
        {tab !== 'clips' && lib.length > 0 && (
          <div className="recent">
            <ul className="pj">
              {(all ? lib : lib.slice(0, 7)).map(i => (
                <li key={i.id}>
                  {name?.id === i.id ? (
                    <form
                      className="pj-n"
                      onSubmit={e => {
                        e.preventDefault()
                        const n = name.v.trim().slice(0, 80)
                        setName(null)
                        if (n) void renameShown(i, n)
                      }}
                    >
                      <input
                        autoFocus
                        value={name.v}
                        aria-label="Project name"
                        onFocus={e => e.target.select()}
                        onChange={e => setName({ id: i.id, v: e.target.value })}
                        onBlur={() => setName(null)}
                        onKeyDown={e => {
                          if (e.key === 'Escape') setName(null)
                        }}
                      />
                    </form>
                  ) : (
                    <>
                      <button className="o" onClick={() => void openShown(i)}>
                        <i>
                          <Thumb i={i} size={20} />
                        </i>
                        <div>
                          <b>{i.name}</b>
                          <span>
                            {i.photo ? 'Photo · ' : i.song && 'Song · '}
                            {new Date(i.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                          </span>
                        </div>
                        <Where i={i} />
                      </button>
                      <button
                        className="m"
                        aria-label={`Options for ${i.name}`}
                        onClick={e => {
                          const r = e.currentTarget.getBoundingClientRect()
                          popup(
                            [
                              { label: 'Rename', run: () => setName({ id: i.id, v: i.name }) },
                              i.where !== 'account' && { label: 'Duplicate', run: () => void copyShown(i) },
                              !i.photo && !i.song && { label: 'Same style, new clips', run: () => void styleFrom(i) },
                              !i.photo &&
                                !i.song &&
                                i.where !== 'account' && {
                                  label: 'Make a template',
                                  run: () =>
                                    void openShown(i).then(ok => {
                                      if (ok) makeTemplate()
                                    }),
                                },
                              '-',
                              { label: 'Delete', run: () => setGone(i) },
                            ],
                            r.right - 190,
                            r.bottom + 2,
                            190,
                          )
                        }}
                      >
                        <Ellipsis size={17} />
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {lib.length > 7 && (
              <button className="more" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : `Show all ${lib.length}`}
              </button>
            )}
          </div>
        )}
        {tab !== 'clips' && recent.length > 0 && (
          <div className="recent">
            <h2>Project files</h2>
            {recent.map(r => (
              <button key={r.path} title={r.path} onClick={() => openProject(r.path)}>
                <b>{r.name}</b>
                <span>{r.path}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <form
        className="new"
        onSubmit={e => {
          e.preventDefault()
          go()
        }}
      >
        <h2>New project</h2>
        <CompForm v={v} on={setV} noDur />
        <button className="big" type="submit">
          Create
          <ArrowRight size={16} />
        </button>
      </form>
      {gone && (
        <Modal
          title={`Delete “${gone.name}”?`}
          close={() => setGone(null)}
          foot={
            <>
              <button className="b2" onClick={() => setGone(null)}>
                Cancel
              </button>
              <button
                className="b2 pri"
                onClick={() => {
                  void removeShown(gone)
                  setGone(null)
                }}
              >
                Delete
              </button>
            </>
          }
        >
          <p>
            {gone.where === 'here'
              ? 'You can bring it back for 30 days from Recover projects.'
              : 'It goes from all your devices. You can bring it back for 30 days from Recover projects.'}
          </p>
        </Modal>
      )}
    </main>
  )
}
export const Mark = ({ s = 20 }: { s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#ff6b45" />
    <path d="M7 21.5C12 21.5 12.5 10.5 17 10.5S21 21.5 25 21.5" fill="none" stroke="#17110f" strokeWidth="3" strokeLinecap="round" />
    <rect x="14.4" y="7.9" width="5.2" height="5.2" rx="1" transform="rotate(45 17 10.5)" fill="#fff" />
  </svg>
)

function CompDialog({ fresh }: { fresh: boolean }) {
  const c = comp(),
    [v, setV] = useState<Cfg>(
      fresh
        ? { ...DEF, w: c.w, h: c.h, fps: c.fps, dur: c.dur, name: `Comp ${get().project.order.length + 1}` }
        : { name: c.name, w: c.w, h: c.h, fps: c.fps, dur: c.dur, bg: c.bg, shutter: c.shutter },
    ),
    close = () => set({ dialog: null })
  const ok = () => {
    if (fresh) {
      const k = mkComp({ ...v, work: [0, v.dur] })
      edit('New comp', p => {
        p.comps[k.id] = k
        p.order.push(k.id)
      })
      openComp(k.id)
    } else
      editComp('Comp settings', k => {
        if (v.dur !== k.dur) k.auto = false
        resizeComp(k, v)
      })
    close()
  }
  return (
    <Modal
      title={fresh ? 'New comp' : 'Comp settings'}
      close={close}
      foot={
        <>
          <button className="b2" onClick={close}>
            Cancel
          </button>
          <button className="b2 pri" onClick={ok}>
            {fresh ? 'Create' : 'Apply'}
          </button>
        </>
      }
    >
      <CompForm v={v} on={setV} />
      <div className="form">
        <div className="f">
          <span>Motion blur</span>
          <Num v={v.shutter} min={0} max={720} unit="°" label="Shutter angle" on={shutter => setV({ ...v, shutter })} />
        </div>
      </div>
    </Modal>
  )
}

function PhotoExportDialog() {
  const c = comp(),
    [kind, setKind] = useState<StillKind>('png'),
    close = () => set({ dialog: null })
  return (
    <Modal
      title="Save photo"
      close={close}
      foot={
        <>
          <button className="b2" onClick={close}>
            Cancel
          </button>
          <button
            className="b2 pri"
            onClick={() => {
              close()
              void exportStill(kind)
            }}
          >
            Save {kind === 'png' ? 'PNG' : 'JPG'}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="f">
          <span>Format</span>
          <Pick
            v={kind}
            label="Format"
            on={setKind}
            opts={[
              ['png', 'PNG, best quality'],
              ['jpeg', 'JPG, smaller file'],
            ]}
          />
        </div>
        <div className="f">
          <span>Size</span>
          <em>
            {c.w} × {c.h}
          </em>
        </div>
      </div>
    </Modal>
  )
}
function ExportDialog() {
  const c = comp(),
    res0 = setting('res'),
    def = setting('out'),
    [h, setH] = useState([480, 720, 1080].includes(res0) ? res0 : Math.min(1080, Math.min(c.w, c.h))),
    [fps, setFps] = useState(Math.min(60, def?.fps || c.fps)),
    [q, setQ] = useState(def?.q ?? 1),
    [all, setAll] = useState(c.work[0] < 0.01 && c.work[1] > c.dur - 0.01),
    [enc, setEnc] = useState(true),
    end = useSettings(s => s.ending),
    who = useAcc(s => s.me),
    x = useExport(320)
  const range: [number, number] = all ? [0, c.dur] : c.work,
    len = range[1] - range[0] + (end ? END : 0),
    k = h / Math.min(c.w, c.h),
    W = four(c.w * k),
    H = four(c.h * k),
    mbps = Math.max(1, Math.round((W * H * fps * [0.07, 0.13, 0.24][q]) / 1e5) / 10)
  useEffect(() => {
    void canEncodeVideo('avc', { width: W, height: H, bitrate: mbps * 1e6 }).then(setEnc)
  }, [W, H, mbps])
  const close = () => {
      if (x.st && !x.res) return
      set({ dialog: null })
    },
    f = useFormat(c, range, x),
    video = f.fmt === 'video'
  useEffect(() => {
    if (x.res?.blob) download(x.res.name, x.res.blob)
  }, [x.res])
  if (x.st)
    return (
      <Modal
        title={x.res ? 'Export finished' : 'Exporting'}
        close={close}
        foot={
          x.res ? (
            <>
              <button className="b2" onClick={x.reset}>
                Export again
              </button>
              {x.res.path && (
                <button className="b2" onClick={() => desktop!.reveal(x.res!.path!)}>
                  Show in folder
                </button>
              )}
              {x.res.blob && (
                <button className="b2" onClick={() => download(x.res!.name, x.res!.blob!)}>
                  <Download size={14} />
                  Save again
                </button>
              )}
              <button className="b2 pri" onClick={() => set({ dialog: null })}>
                Done
              </button>
            </>
          ) : (
            <button className="b2" onClick={x.cancel}>
              Cancel export
            </button>
          )
        }
      >
        <div className="expo">
          <canvas ref={x.cv} />
          <div
            className="pbar"
            role="progressbar"
            aria-valuenow={Math.round((x.st.d / x.st.n) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${(x.st.d / x.st.n) * 100}%` }} />
          </div>
          {x.res ? (
            <p>
              {whereTo(x.res)}
              {!!x.res.left?.length && ` These clips couldn’t be found, so they aren’t in it: ${x.res.left.join(', ')}.`}
            </p>
          ) : (
            <p>{x.wait}</p>
          )}
        </div>
      </Modal>
    )
  return (
    <Modal
      title="Export"
      close={close}
      foot={
        <>
          <button className="b2" onClick={() => f.keep({ h, fps: fps === c.fps ? 0 : fps, q })}>
            Save as my default
          </button>
          <span className="sp" />
          <button className="b2" onClick={close}>
            Cancel
          </button>
          <button
            className="b2 pri"
            disabled={!c.layers.length}
            onClick={() => (!video ? f.go() : void x.start({ comp: c.id, height: h, fps, mbps, range, samples: 16, ending: end }))}
          >
            {video ? 'Export MP4' : f.label}
          </button>
        </>
      }
    >
      <FormatPick v={f.fmt} on={f.pick} />
      {!video ? (
        <div className="form">
          <p className="note">{f.about}</p>
          {f.rows.map(r => (
            <div className="f" key={r.name}>
              <span>{r.name}</span>
              <Pick v={r.v} label={r.name} on={r.on} opts={r.opts} />
            </div>
          ))}
          {(f.fmt === 'gif' || f.fmt === 'frames') && (
            <div className="f">
              <span>Range</span>
              <Pick
                v={all ? 1 : 0}
                label="Range"
                on={x => setAll(!!x)}
                opts={[
                  [0, 'Work area'],
                  [1, 'Whole comp'],
                ]}
              />
            </div>
          )}
          {f.info && <p className="note">{f.info}</p>}
        </div>
      ) : (
        <div className="form">
          <div className="f">
            <span>Quick export</span>
            <div className="qx">
              {QUICK.map(t => (
                <button key={t} type="button" disabled={!c.layers.length} onClick={() => void x.start(quick(c.id, c, range, end, t))}>
                  {t}
                </button>
              ))}
            </div>
          </div>
          <p className="note">
            1080 × 1920, ready to post.
            {isTall(c) ? '' : ' Your edit isn’t phone-shaped, so it sits in the middle with a blurred copy behind it.'}
          </p>
          <div className="f">
            <span>Resolution</span>
            <Pick
              v={h}
              label="Resolution"
              on={setH}
              opts={[...new Set([480, 720, 1080, h])].sort((a, b) => a - b).map(v => [v, `${v}p`])}
            />
            <em>
              {W} × {H}
            </em>
          </div>
          <div className="f">
            <span>Frame rate</span>
            <Pick
              v={fps}
              label="Frame rate"
              on={setFps}
              opts={[...new Set([24, 25, 30, 50, 60, c.fps])]
                .filter(x => x <= 60)
                .sort((a, b) => a - b)
                .map(x => [x, `${x} fps`])}
            />
          </div>
          <div className="f">
            <span>Quality</span>
            <Pick
              v={q}
              label="Quality"
              on={setQ}
              opts={[
                [0, 'Small file'],
                [1, 'High'],
                [2, 'Best'],
              ]}
            />
            <em>
              {mbps} Mbps, about {Math.max(1, Math.round(((mbps + 0.25) * len) / 8))} MB
            </em>
          </div>
          <div className="f">
            <span>Range</span>
            <Pick
              v={all ? 1 : 0}
              label="Range"
              on={x => setAll(!!x)}
              opts={[
                [0, 'Work area'],
                [1, 'Whole comp'],
              ]}
            />
            <em>{len.toFixed(1)} s</em>
          </div>
          <label className="f">
            <span>Ending</span>
            <span className="chk">
              <input type="checkbox" checked={end} onChange={e => change({ ending: e.target.checked })} />
              Add “Made with EditApp”
            </span>
            <em>{who ? '+3 AI credits a day' : '1.5 s'}</em>
          </label>
          {!enc && (
            <p className="note">
              This computer can’t make standard H.264 at this size, so a newer video format will be used inside the MP4. Some apps may not
              play it.
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
const KEYS: [string, [string, string][]][] = [
  [
    'Playback',
    [
      ['Space', 'Play or pause'],
      ['Page Up / Down', 'One frame back or forward'],
      ['Shift+Page Up / Down', 'Ten frames'],
      ['Home / End', 'Start or end'],
      ['J / K', 'Previous or next keyframe'],
      ['B / N', 'Work area start or end'],
      ['M', 'Add marker'],
    ],
  ],
  [
    'Tools',
    [
      ['V', 'Select'],
      ['H, or hold Space', 'Hand'],
      ['Z', 'Zoom'],
      ['W', 'Rotate'],
      ['Y', 'Move anchor'],
      ['C', 'Camera'],
      ['Q', 'Shape'],
      ['G', 'Pen'],
      ['Ctrl+T', 'Text'],
    ],
  ],
  [
    'Layers',
    [
      ['[ / ]', 'Move start or end to playhead'],
      ['Alt+[ / Alt+]', 'Trim to playhead'],
      ['Ctrl+Shift+D', 'Split'],
      ['Ctrl+D', 'Duplicate'],
      ['Ctrl+Shift+C', 'Precompose'],
      ['Ctrl+Y', 'New solid'],
      ['Ctrl+Alt+Y', 'New adjustment layer'],
      ['Ctrl+Alt+F', 'Fill the frame'],
      ['Ctrl+[ / Ctrl+]', 'Move down or up'],
      ['Del', 'Delete'],
    ],
  ],
  [
    'Properties',
    [
      ['P S R T A', 'Position, scale, rotation, opacity, anchor'],
      ['U', 'Show animated properties'],
      ['F9', 'Easy ease'],
      ['Shift+F3', 'Graph editor'],
      ['Ctrl+F', 'Search effects'],
      ['Ctrl+Alt+T', 'Time remap'],
    ],
  ],
  [
    'Project',
    [
      ['Ctrl+I', 'Import'],
      ['Ctrl+S', 'Save'],
      ['Ctrl+Z / Ctrl+Shift+Z', 'Undo or redo'],
      ['Ctrl+N', 'New comp'],
      ['Ctrl+K', 'Comp settings'],
      ['Ctrl+M', 'Export'],
    ],
  ],
]
export function Dialogs() {
  const d = useS(s => s.dialog),
    off = useS(s => s.offline),
    [, tick] = useState(0),
    close = () => set({ dialog: null })
  useEffect(() => {
    const f = () => tick(x => x + 1)
    leave.listeners.add(f)
    return () => {
      leave.listeners.delete(f)
    }
  }, [])
  if (leave.open)
    return (
      <Modal
        title="Save your changes?"
        close={() => leave.answer('stay')}
        foot={
          <>
            <button className="b2" onClick={() => leave.answer('drop')}>
              Don’t save
            </button>
            <span className="sp" />
            <button className="b2" onClick={() => leave.answer('stay')}>
              Cancel
            </button>
            <button className="b2 pri" onClick={() => leave.answer('save')}>
              Save
            </button>
          </>
        }
      >
        <p>“{get().project.name}” has changes that aren’t saved yet.</p>
      </Modal>
    )
  if (d === 'comp' || d === 'newcomp') return <CompDialog key={d} fresh={d === 'newcomp'} />
  if (d === 'export') return comp().photo ? <PhotoExportDialog /> : <ExportDialog />
  if (d === 'savepreset') return <SavePreset />
  if (d === 'keys')
    return (
      <Modal wide title="Keyboard shortcuts" close={close}>
        <div className="keys">
          {KEYS.map(([n, l]) => (
            <section key={n}>
              <h3>{n}</h3>
              {l.map(([k, t]) => (
                <p key={k}>
                  <kbd>{k}</kbd>
                  <span>{t}</span>
                </p>
              ))}
            </section>
          ))}
        </div>
        <button
          className="b2"
          onClick={() => {
            close()
            openCustomize('keys')
          }}
        >
          Change shortcuts
        </button>
      </Modal>
    )
  if (d === 'about')
    return (
      <Modal
        title="About EditApp"
        close={close}
        foot={
          <>
            <button className="b2" onClick={() => desktop?.link('repo')}>
              Source code
            </button>
            <button className="b2 pri" onClick={close}>
              Close
            </button>
          </>
        }
      >
        <div className="about">
          <Mark s={48} />
          <p>
            <b>
              EditApp {VERSION}
              {desktop ? '' : ', web'}
            </b>
            <br />A free video editor. No watermark, and no account needed to edit.
            {off && (
              <>
                <br />
                <span id="offstate">
                  {off === 'ready'
                    ? 'Kept on this device, so it opens without a connection.'
                    : 'This browser won’t keep a copy, so it needs a connection to open.'}
                </span>
              </>
            )}
          </p>
        </div>
      </Modal>
    )
  return null
}
function SavePreset() {
  const l = selected()[0],
    [n, setN] = useState('My preset'),
    close = () => set({ dialog: null })
  if (!l) return null
  const ok = () => {
    void savePresets([...get().userPresets, presetFrom(JSON.parse(JSON.stringify(l)), n.trim() || 'My preset')])
    toast(`Saved “${n.trim()}” to My presets`)
    close()
  }
  return (
    <Modal
      title="Save as preset"
      close={close}
      foot={
        <>
          <button className="b2" onClick={close}>
            Cancel
          </button>
          <button className="b2 pri" onClick={ok}>
            Save
          </button>
        </>
      }
    >
      <div className="form">
        <label className="f">
          <span>Name</span>
          <input
            value={n}
            maxLength={60}
            onFocus={e => e.target.select()}
            onChange={e => setN(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation()
              if (e.key === 'Enter') ok()
              if (e.key === 'Escape') close()
            }}
          />
        </label>
      </div>
      <p className="note">
        Saves {l.effects.length} {l.effects.length === 1 ? 'effect' : 'effects'} from “{l.name}”, with keyframes. Right-click a preset later
        to save it as a file for friends.
      </p>
    </Modal>
  )
}
