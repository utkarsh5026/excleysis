// Runs before the page draws, so a picked theme shows at once with no flash of the other one.
// The key matches THEME_KEY in src/theme.ts.
try {
  const theme = localStorage.getItem('excleysis-theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch {
  // Storage is off; the page follows the system theme.
}
