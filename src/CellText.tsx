import type { CSSProperties } from 'react'
import { isClipped } from './popup'
import { tagColor, type Column } from './table'

/** A cell the reader has opened, and where it is on screen. */
export interface OpenCell {
  col: number
  row: number
  anchor: DOMRect
}

interface Props {
  column: Column
  text: string
  onKeep: () => void
  onOpen: (anchor: DOMRect) => void
}

/** The inside of a cell. Pressing text that fits filters by it; pressing text that is cut off opens it to read. */
export function CellText({ column, text, onKeep, onOpen }: Props) {
  if (!text) return null
  const filters = column.kind === 'text'
  // Number and date columns can still hold the odd long note.
  if (!filters && text.length <= 30) return <span>{text}</span>
  const color = tagColor(column, text)
  return (
    <button
      className={color && 'tag'}
      style={color ? ({ '--c': color } as CSSProperties) : undefined}
      data-tip={filters ? `Keep only rows where ${column.name} is ${text}` : undefined}
      onClick={(e) => {
        const cell = e.currentTarget.parentElement!
        if (!filters || isClipped(cell)) onOpen(cell.getBoundingClientRect())
        else onKeep()
      }}
    >
      {text}
    </button>
  )
}
