import { useState } from 'react'
import { Icon } from './Icon'
import { currentTheme, nextTheme, setTheme, THEME_LABEL, useSystemDark } from './theme'

export function ThemeButton({ className = '' }: { className?: string }) {
  const [theme, setShown] = useState(currentTheme)
  const systemDark = useSystemDark()
  const next = nextTheme(theme, systemDark)
  const label = `Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[next]}`
  return (
    <button
      className={`icon ${className}`}
      aria-label={label}
      data-tip={label}
      onClick={() => {
        setTheme(next)
        setShown(next)
      }}
    >
      <Icon name={theme === 'system' ? 'auto' : theme} />
    </button>
  )
}
