import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin, type UserConfig } from 'vite'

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

const site: UserConfig = {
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
}

/** Packs the whole build into one page. Browsers refuse to load scripts from beside a page opened off the disk, so everything goes inside it. */
function onePage(): Plugin {
  return {
    name: 'one-page',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = Object.values(bundle)
      const scripts = files.filter((f) => f.type === 'chunk')
      const styles = files.filter((f) => f.type === 'asset' && f.fileName.endsWith('.css'))
      const page = bundle['index.html']
      if (page?.type !== 'asset' || scripts.length !== 1 || styles.length !== 1 || files.length !== 3) this.error(`Cannot pack into one page: ${files.map((f) => f.fileName).join(', ')}`)

      // Code holding "</script" or "<!--" would otherwise change where the script ends.
      const safe = (code: string) => code.trim().replace(/<(?=\/script|!--)/gi, '\\x3C')
      const theme = safe(readFileSync('public/theme.js', 'utf8'))
      const app = safe(scripts[0].code)
      const hashes = [theme, app].map((code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`).join(' ')
      // As strict as the site's policy: only these two scripts and the worker they start may run, and nothing can reach the network.
      const csp = `default-src 'none'; script-src ${hashes}; worker-src blob:; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`

      let html = String(page.source)
      const swap = (pattern: RegExp, text: string) => {
        if (!pattern.test(html)) this.error(`index.html has nothing matching ${pattern}`)
        html = html.replace(pattern, () => text)
      }
      swap(/<head>/, `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`)
      swap(/\s*<link rel="manifest"[^>]*>/, '')
      swap(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
      swap(/\s*<link rel="stylesheet"[^>]*>/, '')
      swap(/\s*<script type="module"[^>]*><\/script>/, '')
      swap(/<script src="[^"]*theme\.js"><\/script>/, `<script>${theme}</script>\n    <style>${String((styles[0] as { source: string | Uint8Array }).source)}</style>`)
      swap(/<\/body>/, `  <script type="module">${app}</script>\n  </body>`)

      for (const name of Object.keys(bundle)) delete bundle[name]
      this.emitFile({ type: 'asset', fileName: 'excleysis.html', source: html })
    },
  }
}

/** `vite build --mode single` adds excleysis.html to dist/. It runs after the site's build, so the service worker does not save a second copy of everything. */
const single: UserConfig = {
  base: './',
  plugins: [react(), onePage()],
  resolve: { alias: [{ find: /^\.\/startWorker$/, replacement: join(import.meta.dirname, 'src/startWorker.single.ts') }] },
  // Chrome refuses module workers on pages opened from disk, but runs classic ones.
  worker: { format: 'iife' },
  build: { emptyOutDir: false, copyPublicDir: false, assetsInlineLimit: () => true, modulePreload: false },
}

export default defineConfig(({ mode }) => (mode === 'single' ? single : site))
