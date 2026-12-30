import { describe, expect, it } from 'vitest'
import { Pace, STEPS } from '../src/ui/pace'
/** A pretend device: a picture at full size takes `cost` ms, less when it's smaller. */
function play(p: Pace, cost: () => number, secs: number, per = 1000 / 30, t = 0) {
  p.begin(t)
  let shown = 0,
    frames = 0
  const end = t + secs * 1000,
    levels: number[] = []
  while (t < end) {
    const took = 2 + cost() * p.scale ** 2,
      next = Math.max(t + took, (shown + 1) * per),
      f = Math.floor(next / per)
    t = next
    p.frame(t, f - shown, took, per)
    shown = f
    frames++
    levels.push(p.level)
  }
  return { t, fps: frames / secs, levels }
}
describe('preview that keeps up', () => {
  it('stays sharp on a fast device', () => {
    const p = new Pace()
    play(p, () => 12, 10)
    expect(p.level).toBe(0)
  })
  it('goes down until it plays smoothly', () => {
    const p = new Pace()
    const a = play(p, () => 110, 3)
    const b = play(p, () => 110, 5, 1000 / 30, a.t)
    expect(p.level).toBeGreaterThan(1)
    expect(b.fps).toBeGreaterThan(24)
  })
  it('comes back up when the heavy part is over', () => {
    const p = new Pace()
    const a = play(p, () => 110, 3)
    play(p, () => 6, 20, 1000 / 30, a.t)
    expect(p.level).toBe(0)
  })
  it('doesn’t flicker between two levels', () => {
    const p = new Pace()
    const a = play(p, () => 55, 40)
    let turns = 0
    a.levels.forEach((l, i) => {
      if (i && l !== a.levels[i - 1]) turns++
    })
    expect(turns).toBeLessThan(9)
  })
  it('never goes below the lowest step', () => {
    const p = new Pace()
    play(p, () => 5000, 60)
    expect(p.scale).toBe(STEPS[STEPS.length - 1])
  })
})
