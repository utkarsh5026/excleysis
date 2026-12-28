import { useRef } from 'react'
import { usePopup } from './popup'
import { CHOICES, defaults, type ChoiceKey, type Settings } from './settings'
import { MOST_LINES } from './wrap'

interface Props {
  settings: Settings
  anchor: DOMRect
  flipped: boolean
  /** The row holding the column names, or null when it cannot be changed. */
  headerRow: number | null
  onHeader: (row: number) => void
  /** Missing when there is nothing to put back. */
  onResetWidths?: () => void
  onResetOrder?: () => void
  onChange: (settings: Settings) => void
  onClose: () => void
}

/** Display settings, beside the sheet rather than over it so each change can be seen as it is made. */
export function SettingsPanel({ settings, anchor, flipped, headerRow, onHeader, onResetWidths, onResetOrder, onChange, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLInputElement>(null)
  const readHeader = () => {
    const el = header.current
    if (el && el.value !== '' && el.value !== el.defaultValue) onHeader(Math.max(0, Math.floor(Number(el.value))))
  }
  usePopup(box, 'button', () => {
    // A press outside takes the box away before it can lose focus.
    readHeader()
    onClose()
  })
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
      {headerRow !== null && (
        <label className="header-row" data-tip="0 means the sheet has no headers">
          Headers in row
          <input ref={header} key={headerRow} type="number" min={0} defaultValue={headerRow} onBlur={readHeader} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        </label>
      )}
      <div className="resets">
        <button className="outline" onClick={() => onChange({ ...defaults, sidebar: settings.sidebar })}>
          Reset settings
        </button>
        {onResetWidths && (
          <button className="outline" data-tip="Put every column back to its first width" onClick={onResetWidths}>
            Reset widths
          </button>
        )}
        {onResetOrder && (
          <button className="outline" data-tip="Put the columns back in the order they came in" onClick={onResetOrder}>
            Reset order
          </button>
        )}
      </div>
    </div>
  )
}
