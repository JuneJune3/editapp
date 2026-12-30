import type { Area } from './custom'

/** The buttons each place has. The places themselves fill this in, so there is one list of them. */
export interface Button {
  id: string
  icon: any
}
export const BUTTONS: Record<Area, () => Button[]> = { phone: () => [], clip: () => [], quick: () => [], home: () => [], tools: () => [] }
