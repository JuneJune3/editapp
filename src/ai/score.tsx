import { cx } from '../ui/bits'
import './ai.css'

/** How strong the AI thinks a clip is. A guess, not a promise, so it says so. */
export const Score = ({ n }: { n: number }) => (
  <i
    className={cx('score', n >= 75 ? 'hi' : n < 45 && 'lo')}
    title={`${n} out of 99. The AI’s guess at how likely people are to keep watching.`}
  >
    {n}
  </i>
)
