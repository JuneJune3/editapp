import { create } from 'zustand'
import { desktop, getData, isNative, setData } from '../ui/platform'
import { readLink, type Go } from './linkparse'
import { finish, me, useAcc } from './supa'

/** What to do once a link into the app is opened. The screens fill this in. */
export const doors: Partial<Record<Go['to'] | 'password', (id: string) => void>> = {}
/** Set while we're waiting for someone to sign in before following a link. */
export const useAfter = create<{ go: Go | null }>(() => ({ go: null }))
const needsAccount: Go['to'][] = ['join', 'friend', 'invite']

export async function follow(g: Go, askToSignIn: () => void) {
  if (!needsAccount.includes(g.to) || me()) return doors[g.to]?.(g.id)
  // signing in on the web leaves the page, so this has to survive a reload
  useAfter.setState({ go: g })
  await setData('after-signin', { go: g, at: Date.now() })
  askToSignIn()
}
export const forgetAfter = () => {
  useAfter.setState({ go: null })
  void setData('after-signin', null)
}

export function startLinks(askToSignIn: () => void) {
  const ready = () =>
    new Promise<void>(ok => {
      if (useAcc.getState().ready) return ok()
      const off = useAcc.subscribe(s => {
        if (s.ready) {
          off()
          ok()
        }
      })
    })
  const got = (u: string) => {
    if (u.startsWith('editapp://auth')) return void finish(u)
    const g = readLink(u)
    if (g) void ready().then(() => follow(g, askToSignIn))
  }
  if (desktop) desktop.onAuth(got)
  else if (isNative) void import('@capacitor/app').then(({ App }) => App.addListener('appUrlOpen', e => got(e.url)))
  else {
    const see = () => {
      const g = readLink(location.hash)
      if (g) {
        history.replaceState(null, '', location.pathname)
        void ready().then(() => follow(g, askToSignIn))
      }
    }
    see()
    addEventListener('hashchange', see)
  }
  const resume = async () => {
    const w = await getData<{ go: Go; at: number } | null>('after-signin', null)
    if (!w) return
    forgetAfter()
    if (Date.now() - w.at < 20 * 60e3) doors[w.go.to]?.(w.go.id)
  }
  void ready().then(() => {
    if (me()) void resume()
  })
  useAcc.subscribe((a, b) => {
    if (a.me && !b.me && b.ready) setTimeout(() => void resume(), 50)
  })
}
