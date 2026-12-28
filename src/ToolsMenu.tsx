import { useRef } from 'react'
import { usePopup } from './popup'

export interface Tool {
  name: string
  about: string
  disabled?: boolean
  run: () => void
}

interface Props {
  tools: Tool[]
  anchor: DOMRect
  onClose: () => void
}

/** The commands that change or reuse the data, kept out of the way until they are wanted. */
export function ToolsMenu({ tools, anchor, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null)
  usePopup(box, 'button:enabled', onClose)
  const top = anchor.bottom + 6
  return (
    <div ref={box} className="menu tools-menu" role="dialog" aria-label="Tools" style={{ top, left: Math.max(8, Math.min(anchor.left, window.innerWidth - 308)), maxHeight: `calc(100dvh - ${top + 8}px)` }}>
      {tools.map(({ name, about, disabled, run }) => (
        <button
          key={name}
          aria-label={name}
          aria-describedby={`about-${name}`}
          disabled={disabled}
          onClick={() => {
            onClose()
            run()
          }}
        >
          <strong>{name}</strong>
          <small id={`about-${name}`}>{about}</small>
        </button>
      ))}
    </div>
  )
}
