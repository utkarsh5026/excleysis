import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

// Browsers cap an element's size, so past this the scrollbar covers more items per pixel instead.
const MAX_LENGTH = 15_000_000
/** Items drawn beyond each edge, so quick scrolling shows no gaps. */
const SPARE = 4

/** The last item that starts at or before `px`. */
function itemAt(starts: Float64Array, px: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (starts[mid] <= px) low = mid
    else high = mid - 1
  }
  return low
}

/**
 * Which of `count` items to draw along one axis, given how far it is scrolled and how much fits on screen.
 * `size` is the one size they share, or where each item starts followed by where the last one ends.
 */
export function windowOf(count: number, size: number | Float64Array, room: number, scrolled: number) {
  const even = typeof size === 'number'
  const start = (i: number) => (even ? i * size : size[i])
  /** The item at a distance from the start, with the part of it already passed as a fraction. */
  const find = (px: number) => {
    if (even) return px / size
    const i = itemAt(size, px)
    return i < count ? i + (px - size[i]) / (size[i + 1] - size[i]) : count
  }
  const space = Math.max(even ? size : 1, room)
  const real = start(count)
  const length = Math.min(real, MAX_LENGTH)
  const scale = length > space ? (real - space) / (length - space) : 1
  const offset = Math.max(0, Math.min(scrolled * scale, real - space))
  return {
    /** Length of the scrolling area in pixels. */
    length,
    first: Math.max(0, Math.floor(find(offset)) - SPARE),
    last: Math.min(count, Math.ceil(find(offset + space)) + SPARE),
    /** Where item `i` starts, in pixels from the start of the scrolling area. */
    at: (i: number) => scrolled + start(i) - offset,
    sizeOf: (i: number) => start(i + 1) - start(i),
    /** The item at the edge of the screen, with a fraction for how much of it is already past. */
    place: find(offset),
    /** How far to scroll to bring a `place` to the edge. */
    scrollTo: (place: number) => {
      const i = Math.min(count, Math.floor(place))
      return (start(i) + (i < count ? (place - i) * (start(i + 1) - start(i)) : 0)) / scale
    },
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

/** Keeps the same rows on screen when their heights change. */
export function useKeepPlace(box: RefObject<HTMLElement | null>, size: number | Float64Array, down: ReturnType<typeof windowOf>) {
  const before = useRef({ size, place: down.place })
  useLayoutEffect(() => {
    const old = before.current
    if (old.size !== size && old.place) {
      box.current!.scrollTo({ top: down.scrollTo(old.place) })
      // The scroll event that follows brings the new place.
      before.current = { size, place: old.place }
    } else before.current = { size, place: down.place }
  }, [box, size, down])
}
