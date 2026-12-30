import { useState } from 'react'
import { filter, MIX } from '../filters'
import { Params, Row, Seg, Tab } from './kit'
/** Light and color in one place. Every setting comes from the filter itself; the color mixer gets a table of its own. */
export function LightPanel({
  v,
  on,
  many,
}: {
  v: Record<string, any>
  on: (k: string, v: any) => void
  many: (v: Record<string, any>) => void
}) {
  const [tab, setTab] = useState('0'),
    [m, setM] = useState('h'),
    all = filter('light')!.params,
    secs: { name: string; ps: typeof all }[] = []
  for (const p of all) {
    if (p.t === 'head') secs.push({ name: p.name, ps: [] })
    else if (!/^[hsl]_/.test(p.k)) (secs[secs.length - 1] ?? (secs.push({ name: 'Basic', ps: [] }), secs[0])).ps.push(p)
  }
  const list = secs.filter(s => s.ps.length),
    mix = MIX as unknown as [string, string, number][],
    col = (h: number, i: number) =>
      m === 'h'
        ? `linear-gradient(90deg,hsl(${h - 40} 80% 55%),hsl(${h} 80% 55%),hsl(${h + 40} 80% 55%))`
        : m === 's'
          ? `linear-gradient(90deg,#808080,hsl(${h} 95% 52%))`
          : `linear-gradient(90deg,#000,hsl(${h} 80% 50%),#fff)` + (i ? '' : '')
  const autoP = () => many({ con: 12, hi: -22, sh: 24, wh: 8, bl: -8, vib: 18, cla: 10 })
  return (
    <>
      <Tab v={tab} on={setTab} opts={[...list.map((s, i) => [String(i), s.name] as [string, string]), ['mix', 'Color Mixer']]} />
      {tab === 'mix' ? (
        <>
          <Seg
            v={m}
            on={setM}
            opts={[
              ['h', 'Hue'],
              ['s', 'Saturation'],
              ['l', 'Luminance'],
            ]}
          />
          {mix.map(([k, n, h], i) => (
            <Row key={k} name={n} v={v[`${m}_${k}`] ?? 0} on={x => on(`${m}_${k}`, x)} min={-100} max={100} paint={col(h, i)} />
          ))}
        </>
      ) : (
        <>
          {tab === '0' && (
            <button className="b2" onClick={autoP}>
              Auto
            </button>
          )}
          <Params ps={list[+tab]?.ps ?? []} v={v} on={on} />
        </>
      )}
    </>
  )
}
