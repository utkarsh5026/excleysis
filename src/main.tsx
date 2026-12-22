import '@fontsource-variable/hanken-grotesk'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)

// public/sw.js saves the site for offline use. It waits for the page to finish loading, and the page works without it.
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}))
