// Keeps a copy of the site so it opens with no connection. It only ever handles the site's own files:
// spreadsheets are read in the page and never pass through here.
// The build (vite.config.ts) fills in both constants. A changed build gives a changed version, and so a fresh copy.
const VERSION = '__VERSION__'
const FILES = ['__FILES__']

// Other sites can share this origin on GitHub Pages, so touch only caches with this prefix.
const PREFIX = 'excleysis-site-'
const CACHE = PREFIX + VERSION
const PATIENCE_MS = 3000

self.addEventListener('install', (event) => {
  // no-cache skips copies the browser kept from an earlier release.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'no-cache' })))))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key)))))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== location.origin) return
  // Files in assets/ have their content hash in the name, so a saved copy is never out of date.
  event.respondWith(pathname.includes('/assets/') ? savedFirst(request) : freshFirst(request))
})

const saved = async (request) => {
  const cache = await caches.open(CACHE)
  // Servers may vary responses by headers such as Origin, which make no difference to these files.
  return cache.match(request.mode === 'navigate' ? './' : request, { ignoreVary: true })
}

const savedFirst = async (request) => (await saved(request)) ?? fetch(request)

/** The newest release when online; the saved copy when offline, or when the connection is too slow to wait for. */
async function freshFirst(request) {
  const fresh = fetch(request)
  const settled = fresh.then((response) => (response.status < 500 ? response : null)).catch(() => null)
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS, null))
  return (await Promise.race([settled, late])) ?? (await saved(request)) ?? fresh
}
