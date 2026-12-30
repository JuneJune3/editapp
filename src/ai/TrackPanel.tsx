import { useEffect, useRef, useState } from 'react'
import { Crop, EyeOff, Focus, ImagePlus, Layers2, Smile, Sparkles, Type, UsersRound, ZoomIn } from 'lucide-react'
import { sourceTime, vec } from '../core/anim'
import { layerFromAsset, mkLayer, pr } from '../core/factory'
import { stylize, TEXT_PRESETS } from '../core/textPresets'
import type { Asset, Comp, Layer } from '../core/types'
import { loadFont } from '../ui/persist'
import { comp, editComp, fail, findBeats, get, importMedia, set, toast, useS } from '../ui/store'
import { faces, thing } from './follow'
import { findFaces, type Face } from './face'
import { lookAt } from './frames'
import { bigHead, cover, glowEyes, keepIn, onCanvas, punch, stick, type Hold } from './stick'
import { Sheet, shut } from './Tools'
import type { Path, Spot } from './track'

type Box = { x: number; y: number; w: number; h: number }
const good = (l?: Layer) => !!l && (l.type === 'video' || l.type === 'image') && !!l.asset
/** The clip to look in: the selected one, or the one under the playhead. */
const target = () => {
  const s = get(),
    c = comp(),
    ok = (l: Layer) => good(l) && l.visible && !l.threeD
  return (
    c.layers.find(l => s.sel.includes(l.id) && ok(l)) ??
    c.layers.find(l => ok(l) && l.type === 'video' && s.time >= l.in && s.time < l.out) ??
    c.layers.find(l => ok(l) && l.type === 'video') ??
    c.layers.find(ok)
  )
}
const EMOJI: [string, number][] = [
  ['😂', 0],
  ['💀', 0],
  ['😎', 0],
  ['🔥', 0],
  ['👑', -0.82],
  ['❤️', -0.9],
]
/** Someone who turns away and back is still the same person, as long as nobody else is around to mix them up with. */
function whole(p: Path, all: Path[]): Path {
  let spots = p.spots
  for (const q of all) {
    if (q === p) continue
    const a = q.spots[0].t,
      b = q.spots.at(-1)!.t
    if (spots.some(s => s.t >= a - 0.05 && s.t <= b + 0.05)) continue
    if (all.some(o => o !== p && o !== q && o.spots.some(s => s.t >= a && s.t <= b))) continue
    spots = [...spots, ...q.spots].sort((x, y) => x.t - y.t)
  }
  return { spots, seen: p.seen }
}

export function Track() {
  useS(s => s.project)
  const l = target(),
    a = l?.asset ? (get().project.assets[l.asset] as Asset) : undefined
  const [at, setAt] = useState(() => (l ? Math.max(l.in, Math.min(l.out - 0.05, get().time)) : 0)),
    [found, setFound] = useState<Face[] | null>(null),
    [pick, setPick] = useState<{ box: Box; face: boolean } | null>(null),
    [drag, setDrag] = useState<Box | null>(null),
    [prog, setProg] = useState<[number, number] | null>(null),
    [err, setErr] = useState('')
  const cv = useRef<HTMLCanvasElement>(null),
    from = useRef<[number, number] | null>(null),
    stop = useRef(false),
    memo = useRef<{ key: string; me: Path; all: Path[] } | null>(null)
  useEffect(() => {
    if (!l || !a) return
    let live = true
    setFound(null)
    setErr('')
    const k = setTimeout(
      () =>
        void lookAt(a, [Math.max(0, Math.min(a.dur - 0.01, sourceTime(l, at, a.dur)))], 640, async (x, w, h) => {
          if (!live) return false
          const c = cv.current
          if (c) {
            c.width = w
            c.height = h
            c.getContext('2d')!.drawImage(x.canvas, 0, 0)
          }
          const r = a.w / w,
            f = (await findFaces(x, w, h)).map(o => ({ ...o, x: o.x * r, y: o.y * r, w: o.w * r, h: o.h * r })).sort((p, q) => q.w - p.w)
          if (!live) return false
          setFound(f)
          setPick(p => (p && !p.face ? p : f[0] ? { box: f[0], face: true } : null))
        }).catch(e => {
          if (live) {
            setErr((e as Error).message)
            setFound([])
          }
        }),
      90,
    )
    return () => {
      live = false
      clearTimeout(k)
    }
  }, [l?.id, a?.id, at])
  if (!l || !a)
    return (
      <Sheet title="Face and object tracking" back>
        <p className="c-lead">Add a video first. Then you can stick things to a face, hide it, or have the camera follow it.</p>
      </Sheet>
    )

  const spot = (e: React.PointerEvent): [number, number] => {
    const b = cv.current!.getBoundingClientRect()
    return [
      Math.max(0, Math.min(a.w, ((e.clientX - b.left) / b.width) * a.w)),
      Math.max(0, Math.min(a.h, ((e.clientY - b.top) / b.height) * a.h)),
    ]
  }
  const down = (e: React.PointerEvent) => {
    from.current = spot(e)
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    const f = from.current
    if (!f) return
    const p = spot(e)
    setDrag({ x: Math.min(f[0], p[0]), y: Math.min(f[1], p[1]), w: Math.abs(p[0] - f[0]), h: Math.abs(p[1] - f[1]) })
  }
  const up = (e: React.PointerEvent) => {
    const f = from.current,
      d = drag
    from.current = null
    setDrag(null)
    if (!f) return
    if (d && Math.min(d.w, d.h) > a.w * 0.025) return setPick({ box: d, face: false })
    const p = spot(e),
      hit = found?.find(o => p[0] >= o.x && p[0] <= o.x + o.w && p[1] >= o.y && p[1] <= o.y + o.h)
    if (hit) return setPick({ box: hit, face: true })
    const s = Math.min(a.w, a.h) * 0.16
    setPick({ box: { x: p[0] - s / 2, y: p[1] - s / 2, w: s, h: s }, face: false }) // a tap picks what's under the finger
  }
  const track = async (): Promise<{ key: string; me: Path; all: Path[] }> => {
    const b = pick!.box,
      key = [l.id, l.in, l.out, l.start, JSON.stringify(l.p.speed), pick!.face, Math.round(b.x), Math.round(b.y), at].join()
    if (memo.current?.key === key) return memo.current
    stop.current = false
    setProg([0, 1])
    let me: Path,
      all: Path[] = []
    if (pick!.face) {
      all = await faces(
        l,
        a,
        (d, n) => setProg([d, n]),
        () => stop.current,
      )
      const X = b.x + b.w / 2,
        Y = b.y + b.h / 2,
        far = (p: Path) => {
          const s = p.spots.reduce((m, q) => (Math.abs(q.t - at) < Math.abs(m.t - at) ? q : m))
          return Math.hypot(s.x - X, s.y - Y) / b.w + Math.abs(s.t - at) * 0.5
        }
      const p = [...all].sort((x, y) => far(x) - far(y))[0]
      if (!p) throw new Error('That face is only there for a moment, so there’s nothing to follow.')
      me = whole(p, all)
    } else {
      me = await thing(
        l,
        a,
        at,
        { x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h },
        (d, n) => setProg([Math.min(d, n), n]),
        () => stop.current,
      )
      if (me.spots.length < 3 && a.kind !== 'image')
        throw new Error('It got lost right away. Pick something bigger, or with clearer edges.')
    }
    return (memo.current = { key, me, all })
  }
  /** Track, then change the edit in one step that Undo takes back. */
  const go = (name: string, f: (c: Comp, l: Layer, s: Spot[], all: Path[], me: Path) => Layer[] | void, say: string) => async () => {
    setErr('')
    try {
      const { me, all } = await track()
      let ids: string[] = []
      editComp(name, c => {
        const x = c.layers.find(o => o.id === l.id)
        if (!x) return
        const add = f(c, x, onCanvas(x, me.spots), all, me)
        if (add?.length) {
          c.layers.splice(c.layers.indexOf(x), 0, ...add)
          ids = add.map(o => o.id)
        }
      })
      if (ids.length) set({ sel: ids })
      toast(say)
      shut()
    } catch (e) {
      if ((e as Error).message !== 'cancelled') setErr((e as Error).message)
    } finally {
      setProg(null)
    }
  }
  const face = !!pick?.face,
    on = (s: Spot[], pad = 0.05) => ({
      start: l.start,
      in: Math.max(l.in, s[0].t - pad),
      out: Math.min(l.out, a.kind === 'image' ? l.out : s.at(-1)!.t + pad),
    })
  const words = (c: Comp, s: Spot[], text: string, o: Hold, wide: number, look?: string) => {
    const t = mkLayer('text', c, { name: text, ...on(s) }),
      w = s.map(x => x.w).sort((x, y) => x - y)[s.length >> 1]
    t.text!.text = text
    if (look)
      stylize(
        t,
        TEXT_PRESETS.find(p => p.id === look)!,
      )
    t.text!.animIn = 'None'
    t.p.size = pr(Math.max(12, Math.round(w * wide)))
    stick(t, l, s, o)
    return [t]
  }
  const picture = async () => {
    try {
      const ids = await importMedia(undefined, false, 'image/*,video/*'),
        p = ids.map(i => get().project.assets[i]).find(x => x && x.kind !== 'audio')
      if (!p) return
      await go(
        'Stick a picture',
        (c, _l, s) => {
          const t = layerFromAsset(p, c, l.start),
            w = s.map(x => x.w).sort((x, y) => x - y)[s.length >> 1],
            k = ((w * 1.25) / p.w) * 100
          Object.assign(t, on(s))
          t.audio = false
          t.p.scale = pr([k, k, 100])
          stick(t, l, s, { dx: 0, dy: 0, tilt: face, grow: true })
          return [t]
        },
        'It’s stuck on. Move it with the Position keyframes.',
      )()
    } catch (e) {
      fail(e)
    }
  }
  const others = comp()
    .layers.filter(
      o => o.id !== l.id && o.p.pos && !['camera', 'adjust', 'audio', 'null'].includes(o.type) && !o.parent && o.in < l.out && o.out > l.in,
    )
    .slice(0, 12)
  const hold = (id: string) =>
    go(
      'Stick a layer',
      (c, _x, s) => {
        const t = c.layers.find(o => o.id === id)
        if (!t) return
        const n = s.reduce((m, q) => (Math.abs(q.t - at) < Math.abs(m.t - at) ? q : m)),
          p = vec(t.p.pos, at - t.start)
        stick(t, l, s, { dx: (p[0] - n.x) / n.w, dy: (p[1] - n.y) / n.h, tilt: false, grow: true })
      },
      'That layer follows along now.',
    )()
  const beats = async () => {
    let m = comp()
      .markers.filter(x => x.kind === 'beat')
      .map(x => x.t)
    if (!m.length) {
      await findBeats()
      m = comp()
        .markers.filter(x => x.kind === 'beat')
        .map(x => x.t)
    }
    if (!m.length) return setErr('This needs a song with a beat. Add one to the timeline first.')
    let n = 0
    await go(
      'Zoom on the beat',
      (_c, x, _s, _all, me) => {
        n = punch(x, me.spots, m, 1.22)
      },
      'It zooms in on every beat.',
    )()
    void n
  }
  const V = pick && !drag ? pick.box : drag,
    pc = (v: number, of: number) => `${(v / of) * 100}%`
  if (prog)
    return (
      <Sheet
        title="Following"
        back
        foot={
          <button
            className="c-b"
            onClick={() => {
              stop.current = true
            }}
          >
            Cancel
          </button>
        }
      >
        <div className="ai-prog">
          <div className="ai-spin" />
          <p>Looking at the clip, {Math.round((prog[0] / prog[1]) * 100)}%</p>
          <div className="pbar" style={{ width: '100%' }}>
            <i style={{ width: `${(prog[0] / prog[1]) * 100}%` }} />
          </div>
          <p className="c-note">This runs on your device, so nobody else sees the video.</p>
        </div>
      </Sheet>
    )
  const card = (I: any, name: string, what: string, run: () => void, off = false) => (
    <button className="ai-card" disabled={off || !pick} onClick={run}>
      <I size={19} />
      <span>
        <b>{name}</b>
        <small>{what}</small>
      </span>
    </button>
  )
  return (
    <Sheet title="Face and object tracking" back>
      <div>
        <div className="tr-pic" style={{ aspectRatio: `${a.w} / ${a.h}`, width: `min(100%, ${Math.round((250 * a.w) / a.h)}px)` }}>
          <canvas
            ref={cv}
            aria-label="Tap a face, or drag a box around anything"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
          />
          {found?.map((f, i) => (
            <i key={i} className="f" style={{ left: pc(f.x, a.w), top: pc(f.y, a.h), width: pc(f.w, a.w), height: pc(f.h, a.h) }} />
          ))}
          {V && <i className="on" style={{ left: pc(V.x, a.w), top: pc(V.y, a.h), width: pc(V.w, a.w), height: pc(V.h, a.h) }} />}
        </div>
      </div>
      {a.kind === 'video' && (
        <input
          type="range"
          aria-label="Moment"
          min={l.in}
          max={l.out - 0.04}
          step={0.02}
          value={at}
          style={{ '--f': `${((at - l.in) / (l.out - l.in)) * 100}%` } as any}
          onChange={e => {
            setAt(+e.target.value)
            if (pick && !pick.face) setPick(null)
          }}
        />
      )}
      <p className="c-note">
        {!found
          ? 'Looking for faces…'
          : pick
            ? face
              ? `Following this ${found.length > 1 ? 'face. Tap another one to switch' : 'face'}, or drag a box around anything else.`
              : 'Following what’s in the box.'
            : 'No face here. Drag a box around what you want to follow, or move to another moment.'}
      </p>
      {err && (
        <p className="ai-err" role="alert">
          {err}
        </p>
      )}
      <div className="tr-emoji" role="group" aria-label="Stick an emoji">
        {EMOJI.map(([e, dy]) => (
          <button
            key={e}
            aria-label={`Stick ${e}`}
            disabled={!pick}
            onClick={() =>
              void go(
                'Stick an emoji',
                (c, _x, s) => words(c, s, e, { dx: 0, dy: face ? dy : 0, tilt: face, grow: true }, 1.12),
                'It’s stuck on.',
              )()
            }
          >
            {e}
          </button>
        ))}
      </div>
      <div className="ai-cards">
        {card(
          Type,
          'Stick text',
          face ? 'Words that float above their head' : 'Words that follow it',
          () =>
            void loadFont('Montserrat', 800).then(() =>
              go(
                'Stick text',
                (c, _x, s) => words(c, s, 'Your text', { dx: 0, dy: -0.95, tilt: face, grow: true }, 0.34, 'punch'),
                'Change “Your text” to your own words.',
              )(),
            ),
        )}
        {card(ImagePlus, 'Stick a picture', 'A photo, sticker or video on top', () => void picture())}
        {others.length > 0 && (
          <div className="ai-card tr-pick">
            <Layers2 size={19} />
            <span>
              <b>Stick a layer you have</b>
              <span>
                {others.map(o => (
                  <button key={o.id} disabled={!pick} onClick={() => void hold(o.id)}>
                    {o.name.slice(0, 22)}
                  </button>
                ))}
              </span>
            </span>
          </div>
        )}
        {card(
          EyeOff,
          'Hide it',
          'Blocks that stay on it',
          go('Hide', (c, x, s) => [cover(c, x, s, 'blocks', face ? 'Hidden face' : 'Hidden')], 'Hidden.'),
        )}
        {card(
          Focus,
          'Blur it',
          'A soft blur that stays on it',
          go('Blur', (c, x, s) => [cover(c, x, s, 'blur', face ? 'Blurred face' : 'Blurred')], 'Blurred.'),
        )}
        {face &&
          card(
            UsersRound,
            'Hide everyone else',
            'Blocks on every face but this one',
            go(
              'Hide everyone else',
              (c, x, _s, all, me) => {
                const mine = new Set(me.spots),
                  rest = all.filter(p => !p.spots.some(q => mine.has(q)))
                if (!rest.length) throw new Error('There’s nobody else in this clip.')
                return rest.slice(0, 8).map(p => cover(c, x, onCanvas(x, p.spots), 'blocks'))
              },
              'Everyone else is hidden.',
            ),
          )}
        {a.kind === 'video' &&
          card(
            Crop,
            'Keep it in frame',
            'The picture slides to follow, great for vertical',
            go(
              'Keep in frame',
              (c, x, _s, _all, me) => {
                keepIn(c, x, me.spots, a, a.w / a.h > (c.w / c.h) * 1.05 ? 1 : 1.25)
              },
              'It stays in the frame now.',
            ),
          )}
        {a.kind === 'video' && card(ZoomIn, 'Zoom on every beat', 'A quick punch in, in time with the song', () => void beats())}
        {face &&
          card(
            Smile,
            'Big head',
            'For laughs',
            go('Big head', (c, x, s) => [bigHead(c, x, s, 0.75)], 'Undo takes it off again.'),
          )}
        {face &&
          card(
            Sparkles,
            'Glowing eyes',
            'Two lights that stay on the eyes',
            go('Glowing eyes', (c, x, s) => glowEyes(c, x, s, [0.25, 0.75, 1]), 'Change the color in the glow effect.'),
          )}
      </div>
    </Sheet>
  )
}
