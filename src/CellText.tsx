import { isClipped } from './popup'
import type { Column } from './table'
import { isProse } from './wrap'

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
  if (!isProse(column, text)) return <span>{text}</span>
  return (
    <button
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
