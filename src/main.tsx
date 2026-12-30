import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource/anton'
import '@fontsource/bebas-neue'
import '@fontsource/oswald/400.css'
import '@fontsource/oswald/700.css'
import '@fontsource/montserrat/400.css'
import '@fontsource/montserrat/700.css'
import '@fontsource/montserrat/800.css'
import '@fontsource/montserrat/900.css'
import '@fontsource/poppins/400.css'
import '@fontsource/poppins/700.css'
import '@fontsource/poppins/900.css'
import '@fontsource/archivo-black'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/bangers'
import '@fontsource/permanent-marker'
import '@fontsource/pacifico'
import '@fontsource/playfair-display/700.css'
import '@fontsource/cinzel/700.css'
import '@fontsource/unifrakturcook'
import '@fontsource/press-start-2p'
import '@fontsource/vt323'
import '@fontsource/space-mono/700.css'
import '@fontsource/rubik-glitch'
import './ui/app.css'
import { App } from './ui/App'
import { boot } from './ui/persist'
import { preview } from './ui/playback'
import * as store from './ui/store'
import { startAccounts } from './cloud/supa'
import { startRooms } from './cloud/room'
import { startLinks } from './cloud/links'
import { openSignIn } from './cloud/Cloud'
import { openTalk, startFriends } from './cloud/friends'
import { startCalls } from './cloud/call'
import { startSync } from './cloud/sync'
import { openAccount } from './account/Account'
import { startProfile } from './account/profile'
import { loadSettings } from './account/settings'
import { startVersions } from './ui/history'
import { startUpdates } from './ui/update'
import { startPosting } from './ai/posting'
import { loadClips } from './ai/myclips'
import { loadBrand } from './ai/brand'
import { loadLooks } from './ui/looks'
import { loadStreak } from './ui/streak'
import { setData } from './ui/platform'
import { startAccent } from './account/accent'
import { startPlus } from './plus/pack'
import { startReady } from './ai/ready'
import { loadCustom } from './account/custom'
import './ui/look.css'
void boot()
void setData('ai-key', null)
/* own AI keys are gone: forget any that was saved */ void loadClips()
void loadBrand()
void loadLooks()
void loadStreak()
void loadCustom()
// the person's choices come first: they decide what may talk to the account at all
void loadSettings().then(() => {
  startPlus()
  void startAccounts()
  startRooms()
  startLinks(openSignIn)
  startProfile()
  startCalls()
  startSync()
  startVersions()
  startPosting()
  startAccent()
  startReady()
  void startUpdates()
  startFriends(id => {
    openAccount('friends')
    if (id) void openTalk(id)
  })
})
if (import.meta.env.DEV) Object.assign(window, { ea: { ...store, preview } })
/** If the screen ever breaks, the work is still saved: offer a way back in. */
class Guard extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false }
  static getDerivedStateFromError() {
    return { bad: true }
  }
  render() {
    return this.state.bad ? (
      <div className="crash">
        <b>Something went wrong on this screen</b>
        <span>Your project was saved a moment ago.</span>
        <button className="b2 pri" onClick={() => location.reload()}>
          Reload EditApp
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <Guard>
    <App />
  </Guard>,
)

// The web app keeps a copy of itself so it opens without a connection.
if (import.meta.env.MODE === 'web' && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('./sw.js').then(
    () => store.set({ offline: 'ready' }),
    (e: unknown) => {
      store.set({ offline: 'no' })
      console.warn('offline copy not kept:', e)
    },
  )
