import { useEffect, type RefObject } from 'react'

const GAP = 6
const EDGE = 8
/** Text can be a pixel or two taller than its box without a line being hidden. */
const ROUNDING = 4

/** Whether some of an element's text is hidden, because it is too long or has lines that one row cannot show. */
export const isClipped = (el: Element) => (!el.matches('.wrap') && /\n/.test((el.textContent ?? '').trim())) || [el, ...el.children].some((x) => x.clientWidth > 0 && (x.scrollWidth > x.clientWidth || x.scrollHeight > x.clientHeight + ROUNDING))

/** Puts a fixed box under its anchor, or above it where there is more room, always inside the window. */
export function placeBy(box: HTMLElement, anchor: DOMRect) {
  const { offsetWidth: width, offsetHeight: height } = box
  const below = anchor.bottom + GAP
  const above = anchor.top - GAP - height
  const top = below + height > window.innerHeight - EDGE && above >= EDGE ? above : below
  box.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`
  box.style.left = `${Math.max(EDGE, Math.min(anchor.left, window.innerWidth - width - EDGE))}px`
}

/** Moves focus into a box when it opens, closes it on Escape or a press outside, then gives focus back. */
export function usePopup(box: RefObject<HTMLElement | null>, first: string, onClose: () => void) {
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    box.current?.querySelector<HTMLElement>(first)?.focus()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const down = (e: PointerEvent) => !box.current?.contains(e.target as Node) && onClose()
    document.addEventListener('keydown', key)
    document.addEventListener('pointerdown', down)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('pointerdown', down)
      opener?.focus({ preventScroll: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
