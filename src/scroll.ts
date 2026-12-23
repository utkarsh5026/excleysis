import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

// Browsers cap an element's size, so past this the scrollbar covers more items per pixel instead.
const MAX_LENGTH = 15_000_000
/** Items drawn beyond each edge, so quick scrolling shows no gaps. */
const SPARE = 4

/** Which of `count` equal items to draw along one axis, given how far it is scrolled and how much fits on screen. */
export function windowOf(count: number, size: number, room: number, scrolled: number) {
  const space = Math.max(size, room)
  const real = count * size
  const length = Math.min(real, MAX_LENGTH)
  const scale = length > space ? (real - space) / (length - space) : 1
  const offset = Math.max(0, Math.min(scrolled * scale, real - space))
  return {
    /** Length of the scrolling area in pixels. */
    length,
    first: Math.max(0, Math.floor(offset / size) - SPARE),
    last: Math.min(count, Math.ceil((offset + space) / size) + SPARE),
    /** Where item `i` starts, in pixels from the start of the scrolling area. */
    at: (i: number) => scrolled + i * size - offset,
  }
}

/** The scroll position and visible size of an element, kept up to date. */
export function usePort(box: RefObject<HTMLElement | null>) {
  const [port, setPort] = useState({ top: 0, left: 0, width: 1200, height: 800 })
  useLayoutEffect(() => {
    const el = box.current!
    const read = () => setPort({ top: el.scrollTop, left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight })
    read()
    const watcher = new ResizeObserver(read)
    watcher.observe(el)
    el.addEventListener('scroll', read, { passive: true })
    return () => {
      watcher.disconnect()
      el.removeEventListener('scroll', read)
    }
  }, [box])
  return port
}

/** Keeps the same rows on screen when their height changes. `length` is that of the scrolling area, `top` how far it was scrolled. */
export function useKeepPlace(box: RefObject<HTMLElement | null>, rowHeight: number, length: number, top: number) {
  const before = useRef({ rowHeight, length })
  useLayoutEffect(() => {
    const old = before.current
    if (old.rowHeight !== rowHeight && old.length) box.current!.scrollTo({ top: (top * length) / old.length })
    before.current = { rowHeight, length }
  }, [box, rowHeight, length, top])
}
