import { useRef } from 'react'
import { clampWidth } from './widths'

const STEP = 16

interface Props {
  name: string
  width: number
  /** Called while dragging, with null when the drag ends or is called off. */
  onDrag: (width: number | null) => void
  onResize: (width: number) => void
  /** Asked to fit the text; gets the column heading the edge belongs to. */
  onFit: (head: Element) => void
}

/** The right edge of a column name. Drag it, or focus it and use the arrow keys, to change the column's width. */
export function ColumnEdge({ name, width, onDrag, onResize, onFit }: Props) {
  const drag = useRef<{ x: number; from: number; width: number } | null>(null)
  const stop = () => {
    drag.current = null
    onDrag(null)
  }

  return (
    <div
      className="edge"
      role="separator"
      aria-orientation="vertical"
      aria-label={`Width of ${name}`}
      aria-valuenow={width}
      aria-valuemin={clampWidth(0)}
      aria-valuemax={clampWidth(Infinity)}
      tabIndex={0}
      data-tip="Drag to change the width. Double-click to fit the text."
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, from: width, width }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const next = clampWidth(d.from + e.clientX - d.x)
        if (next === d.width) return
        d.width = next
        onDrag(next)
      }}
      onPointerUp={() => {
        const d = drag.current
        if (!d) return
        stop()
        // A plain click must not fix the width.
        if (d.width !== d.from) onResize(d.width)
      }}
      onLostPointerCapture={() => drag.current && stop()}
      onDoubleClick={(e) => onFit(e.currentTarget.parentElement!)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && drag.current) stop()
        else if (e.key === 'ArrowLeft') onResize(clampWidth(width - STEP))
        else if (e.key === 'ArrowRight') onResize(clampWidth(width + STEP))
        else if (e.key === 'Enter') onFit(e.currentTarget.parentElement!)
        else return
        e.preventDefault()
      }}
    />
  )
}
