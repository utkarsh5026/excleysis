import { useRef } from 'react'
import { usePopup } from './popup'
import { CHOICES, defaults, type ChoiceKey, type Settings } from './settings'
import { MOST_LINES } from './wrap'

interface Props {
  settings: Settings
  anchor: DOMRect
  flipped: boolean
  onChange: (settings: Settings) => void
  onClose: () => void
}

/** Display settings, beside the sheet rather than over it so each change can be seen as it is made. */
export function SettingsPanel({ settings, anchor, flipped, onChange, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  usePopup(box, 'button', onClose)
  const top = anchor.bottom + 6

  const choice = (key: ChoiceKey, hint?: string, disabled = false) => (
    <fieldset disabled={disabled}>
      <legend>{CHOICES[key].label}</legend>
      <div className="segments">
        {Object.entries(CHOICES[key].options).map(([value, label]) => (
          <button key={value} aria-pressed={settings[key] === value} onClick={() => onChange({ ...settings, [key]: value })}>
            {label}
          </button>
        ))}
      </div>
      {hint && <small>{hint}</small>}
    </fieldset>
  )
  const check = (key: 'stripes' | 'negatives', label: string) => (
    <label>
      <input type="checkbox" checked={settings[key]} onChange={(e) => onChange({ ...settings, [key]: e.target.checked })} />
      {label}
    </label>
  )

  return (
    <div ref={box} className="menu settings" role="dialog" aria-label="Settings" style={{ top, left: Math.max(8, anchor.right - 340), maxHeight: `calc(100dvh - ${top + 8}px)` }}>
      {choice('spacing')}
      {choice('widths', flipped ? undefined : 'To resize one column, drag the right edge of its name. Double-click the edge to fit the text.')}
      {choice('size')}
      {choice('lines', `Long text wraps onto the extra lines. All makes each row as tall as its text, up to ${MOST_LINES} lines.`)}
      {choice('gridlines')}
      {choice('freeze', flipped ? 'Not used while the sheet is flipped.' : 'They stay in view as you scroll sideways, if they leave room for the rest.', flipped)}
      {check('stripes', 'Shade every other row')}
      {check('negatives', 'Show negative numbers in red')}
      <button className="outline" onClick={() => onChange(defaults)}>
        Reset settings
      </button>
    </div>
  )
}
