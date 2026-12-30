import { create } from 'zustand'
import { setting, useSettings } from '../../account/settings'
import { online, useNet } from '../../cloud/net'
import { getData, setData } from '../../ui/platform'

/** Whether the AI on this device does the work: without a connection, or always for people who chose that. */
export const onDevice = () => !online() || setting('here') === 'always'
export const useOnDevice = () => {
  const on = useNet(s => s.on),
    a = useSettings(s => s.here)
  return !on || a === 'always'
}

/** Whether this person may use the AI, as the server last said. It's what counts while there's no connection to ask it. */
export const useAllowed = create<{ yes: boolean | null }>(() => ({ yes: null }))
export const loadAllowed = async () => {
  if (useAllowed.getState().yes === null) useAllowed.setState({ yes: (await getData<{ yes: boolean }>('ai-allowed', { yes: false })).yes })
}
export function allow(yes: boolean) {
  if (useAllowed.getState().yes === yes) return
  useAllowed.setState({ yes })
  void setData('ai-allowed', { yes })
}
