import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import '@fontsource/anton'; import '@fontsource/bebas-neue'; import '@fontsource/oswald/400.css'; import '@fontsource/oswald/700.css'
import '@fontsource/montserrat/400.css'; import '@fontsource/montserrat/700.css'; import '@fontsource/montserrat/800.css'; import '@fontsource/montserrat/900.css'
import '@fontsource/poppins/400.css'; import '@fontsource/poppins/700.css'; import '@fontsource/poppins/900.css'; import '@fontsource/archivo-black'; import '@fontsource/barlow-condensed/700.css'
import '@fontsource/bangers'; import '@fontsource/permanent-marker'; import '@fontsource/pacifico'; import '@fontsource/playfair-display/700.css'; import '@fontsource/cinzel/700.css'; import '@fontsource/unifrakturcook'
import '@fontsource/press-start-2p'; import '@fontsource/vt323'; import '@fontsource/space-mono/700.css'; import '@fontsource/rubik-glitch'
import './ui/app.css'
import { App } from './ui/App'
import { boot } from './ui/persist'
import { preview } from './ui/playback'
import * as store from './ui/store'
void boot()
if (import.meta.env.DEV) Object.assign(window, { ea: { ...store, preview } })
createRoot(document.getElementById('root')!).render(<App />)
