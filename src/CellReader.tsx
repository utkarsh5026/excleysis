import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { OpenCell } from './CellText'
import { Icon } from './Icon'
import { placeBy, usePopup } from './popup'
import { plural, textAt, type Table } from './table'

interface Props {
  table: Table
  cell: OpenCell
  onKeep: (col: number, text: string) => void
  onClose: () => void
}

/** The whole text of one cell, laid out for reading. */
export function CellReader({ table, cell, onKeep, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState('')
  const column = table.columns[cell.col]
  const text = textAt(column, cell.row)

  usePopup(box, '.reader-text', onClose)
  useLayoutEffect(() => placeBy(box.current!, cell.anchor), [cell])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(''), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => setCopied('Copied'),
      () => setCopied('Copy was blocked'),
    )

  return (
    <div ref={box} className="reader" role="dialog" aria-label={`${column.name}, row ${cell.row + 1}`}>
      <header>
        <div>
          <strong>{column.name}</strong>
          <small>
            Row {(cell.row + 1).toLocaleString('en-US')}, {plural(text.length, 'character')}
          </small>
        </div>
        <button className="icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="reader-text" tabIndex={0} role="document" aria-label="Full text">
        {text}
      </div>
      <footer>
        <button className="outline" onClick={copy}>
          {copied || 'Copy text'}
        </button>
        {column.kind === 'text' && (
          <button
            className="plain"
            onClick={() => {
              onKeep(cell.col, text)
              onClose()
            }}
          >
            Keep matching rows
          </button>
        )}
      </footer>
    </div>
  )
}
