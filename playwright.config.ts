import { defineConfig } from '@playwright/test'

// SITE_URL points the same tests at a published site instead of a local build.
const site = process.env.SITE_URL

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: site ?? 'http://localhost:4173/',
    viewport: { width: 1280, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write'],
    // Colors are read off the page, so nothing may be halfway through an animation.
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'on-first-retry',
    // Uses an installed Chromium instead of the one Playwright downloads.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: site ? undefined : { command: 'npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173/', reuseExistingServer: !process.env.CI },
})
