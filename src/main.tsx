import '@fontsource-variable/ibm-plex-sans'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { HOSTED } from './hosted'
import { Tip } from './Tip'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <Tip />
  </>,
)

// public/sw.js saves the site for offline use. It waits for the page to finish loading, and the page works without it.
if (HOSTED && 'serviceWorker' in navigator) addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}))
