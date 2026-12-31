export interface Ask<I, O> {
  system: string
  schema: object
  prompt(b: I): string
  read(r: unknown): O
}
export interface Moment {
  t: number
  emoji: string
  zoom: boolean
}
export interface Step {
  do: string
  at: string
  seconds: number
  amount: number
  words: string
}
export const DO: string[]
export const LOOKS: string[]
export const ASK: {
  clips: Ask<{ transcript: string; count: number; minSec: number; maxSec: number; want: string; dur: number }, any[]>
  hook: Ask<{ text: string }, string[]>
  moments: Ask<{ transcript: string; every?: number }, Moment[]>
  edit: Ask<{ ask: string; dur: number; now: number; song: boolean; sel: string; what: string }, { steps: Step[]; say: string }>
}
export function readJSON(x: unknown): any
