import { isNative } from '../ui/platform'
import { fail } from '../ui/store'
import { allowUpdates, installUpdate, skipAsk, useUpdate } from '../ui/update'
import { useSettings } from '../account/settings'

/** Android: asks for the one-time permission to update by itself, and offers the button on phones that need a tap. */
export function UpdateCard() {
  const u = useUpdate(),
    auto = useSettings(s => s.updates)
  if (!isNative) return null
  if (auto && !u.allowed && !u.asked)
    return (
      <div className="m-upd">
        <div>
          <b>Let EditApp update itself?</b>
          <span>Android asks once. Turn on “Allow from this source” and new versions install while you’re not using the app.</span>
        </div>
        <button className="no" onClick={skipAsk}>
          Not now
        </button>
        <button
          onClick={() => {
            skipAsk()
            void allowUpdates().catch(fail)
          }}
        >
          Allow
        </button>
      </div>
    )
  if (u.state === 'ready' && (u.tap || !u.allowed || !auto))
    return (
      <div className="m-upd">
        <div>
          <b>Version {u.version} is ready</b>
          <span>Your projects stay as they are.</span>
        </div>
        <button onClick={() => void installUpdate().catch(fail)}>Install</button>
      </div>
    )
  return null
}
