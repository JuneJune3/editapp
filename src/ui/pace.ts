/**
 * Keeps playback smooth on slow devices: when pictures come out too late it draws them smaller, and when there's
 * time to spare it carefully goes back up. Only for playing; a paused picture and an export are never touched.
 */
export const STEPS = [1, 0.75, 0.55, 0.4, 0.28] as const
export class Pace {
  level = 0
  private from = 0
  private n = 0
  private want = 0
  private work = 0
  private calm = 0
  private hold = 0
  private tried = 0
  /** Starts counting afresh, at the level it was. */
  begin(now: number) {
    this.from = now
    this.n = this.want = this.work = 0
    this.calm = 0
  }
  /** After every new picture: how many frames the clock moved on, how long the picture took and how long a frame lasts (ms). True when the level changed. */
  frame(now: number, moved: number, took: number, per: number): boolean {
    this.n++
    this.want += Math.max(1, moved)
    this.work += took
    const span = now - this.from
    if (span < 450 || this.n < 3) return false
    const kept = this.n / this.want,
      load = this.work / this.n / per,
      was = this.level
    this.from = now
    this.n = this.want = this.work = 0
    if (kept < 0.84) {
      // far behind: go down two at once. If the last step up is what broke it, wait longer before trying that again
      if (this.tried && now - this.tried < 4000) this.hold = Math.min(16, Math.max(4, this.hold * 2))
      this.tried = 0
      this.level = Math.min(STEPS.length - 1, this.level + (kept < 0.5 ? 2 : 1))
      this.calm = 0
    } else if (this.level > 0 && kept > 0.95 && load < 0.5 && ++this.calm > 3 + this.hold) {
      this.level--
      this.calm = 0
      this.tried = now
    }
    return this.level !== was
  }
  reset() {
    this.level = 0
    this.hold = 0
    this.tried = 0
    this.calm = 0
  }
  get scale() {
    return STEPS[this.level]
  }
  /** Motion blur is drawn with fewer in-between pictures too. */
  get blur() {
    return [6, 5, 4, 3, 1][this.level]
  }
}
