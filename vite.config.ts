import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The built site is forbidden from making any network request, so an opened file cannot leave the browser.
const CSP = "default-src 'self'; connect-src 'none'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'"

/** Tells the built service worker which files to save, and gives it a version that changes whenever any of them do. */
function fillServiceWorker(dir: string) {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file !== 'sw.js' && statSync(join(dir, file)).isFile())
    .map((file) => file.replaceAll('\\', '/'))
    .sort()
  const hash = createHash('sha256')
  for (const file of files) hash.update(file).update(readFileSync(join(dir, file)))
  const worker = join(dir, 'sw.js')
  const source = readFileSync(worker, 'utf8')
  hash.update(source)
  const urls = files.map((file) => (file === 'index.html' ? './' : file))
  writeFileSync(worker, source.replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace("['__FILES__']", JSON.stringify(urls)))
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    },
    { name: 'service-worker', apply: 'build', writeBundle: ({ dir }) => fillServiceWorker(dir!) },
  ],
  worker: { format: 'es' },
})
