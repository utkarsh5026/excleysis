import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The built site is forbidden from making any network request, so an opened file cannot leave the browser.
const CSP = "default-src 'self'; connect-src 'none'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'"

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
    },
  ],
  worker: { format: 'es' },
})
