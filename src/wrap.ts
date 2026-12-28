import { useEffect, useMemo, useState } from 'react'
import { textAt, type Column, type Table } from './table'

/** A row stops growing here, so one very long note cannot fill the whole screen. */
export const MOST_LINES = 20
/** Other columns can hold the odd note too, and it wraps like one. */
const NOTE = 30
/** Wrapping a hair early costs a little space at worst; wrapping late would hide a line. */
const SAFETY = 0.99
/** Space beside the text of a cell, with its gridline. */
const SIDES = 25
/** Space beside a column's name: its padding and the menu button. */
const NAME_SIDES = 42
/** Names wrap too, up to this many lines. */
const MOST_NAME_LINES = 3
/** Wrapped columns widen until most of their texts take about this many lines, but only up to a width that is easy to read. */
const GOOD_LINES = 5
const WIDEST = 560

export const isProse = (column: Column, text: string) => column.kind === 'text' || text.length > NOTE

/** Whether a line may break after this character inside a word. Browsers do so after some of these only some of the time. */
const maybeBreak = (code: number) => code === 45 || code === 47 || code === 63 || (code >= 0x2010 && code <= 0x2014) || code >= 0x2e80

/**
 * How many lines a text takes at a width, up to `most`. Follows how the page wraps: at spaces and line breaks,
 * and inside a word only when the word is wider than a line. `widthOf` gives the drawn width of one character.
 */
export function countLines(text: string, width: number, widthOf: (code: number) => number, most = MOST_LINES): number {
  let lines = 1
  /** Width of the line so far, and of the parts of it after the last space and after the last other place to break. */
  let line = 0
  let word = 0
  let part = 0
  let spaced = false
  let parted = false
  for (let i = 0; i < text.length && lines < most; i++) {
    const code = text.codePointAt(i)!
    if (code > 0xffff) i++
    if (code === 10) {
      // Line breaks at the very end add nothing to see.
      if (!text.slice(i).trim()) break
      lines++
      line = word = part = 0
      spaced = parted = false
      continue
    }
    if (code === 32 || code === 9 || code === 13) {
      // Spaces in a row show as one, and none show at the start of a line.
      if (line && word) line += widthOf(32)
      word = part = 0
      spaced = line > 0
      parted = false
      continue
    }
    const w = widthOf(code)
    if (line + w > width && line) {
      lines++
      // Whatever came after the last place to break moves down with this character.
      line = spaced ? word : parted ? part : 0
      word = line
      if (!spaced) part = line
      spaced = false
      // The part that moved down can still be too wide on its own.
      if (line + w > width && line) {
        lines++
        line = word = parted && part < line ? part : 0
        part = line
      }
      parted = false
    }
    line += w
    word += w
    part += w
    if (maybeBreak(code)) {
      parted = true
      part = 0
    }
  }
  return Math.min(lines, most)
}

/** Measures single characters in a font, remembering each one. */
function measurer(font: string): (code: number) => number {
  const pen = document.createElement('canvas').getContext('2d')!
  pen.font = font
  const known = new Map<number, number>()
  return (code) => {
    // The page draws every digit equally wide.
    const c = code >= 48 && code <= 57 ? 48 : code
    let w = known.get(c)
    if (w === undefined) known.set(c, (w = pen.measureText(String.fromCodePoint(c)).width))
    return w
  }
}

let measurers = new Map<string, (code: number) => number>()
/** Lines of each row by column. Kept, so resizing one column does not work out the others again. */
let counted = new WeakMap<Column, { font: string; width: number; lines: Uint8Array }>()

function linesOf(column: Column, count: number, width: number, font: string): Uint8Array {
  const old = counted.get(column)
  if (old?.font === font && old.width === width && old.lines.length === count) return old.lines
  let widthOf = measurers.get(font)
  if (!widthOf) measurers.set(font, (widthOf = measurer(font)))
  const lines = new Uint8Array(count).fill(1)
  const room = Math.max(1, (width - SIDES) * SAFETY)
  // No character is wider than this, so most short texts need no measuring.
  const short = room / (2 * parseFloat(font))
  for (let r = 0; r < count; r++) {
    const text = textAt(column, r)
    if ((text.length > short || text.includes('\n')) && isProse(column, text)) lines[r] = countLines(text, room, widthOf)
  }
  counted.set(column, { font, width, lines })
  return lines
}

const usual = new WeakMap<Column, number>()

/** The length that nine in ten of a column's longer texts stay under, so one odd note does not decide the width. */
function usualLength(column: Column, count: number): number {
  let length = usual.get(column)
  if (length === undefined) {
    const lengths: number[] = []
    for (let r = 0; r < count; r++) {
      const text = textAt(column, r)
      if (text.length > NOTE) lengths.push(text.length)
    }
    length = lengths.sort((a, b) => a - b)[Math.floor(lengths.length * 0.9)] ?? 0
    usual.set(column, length)
  }
  return length
}

/** A better width for a column whose text wraps: long notes get more room, so their rows are not tall and mostly empty. */
export function wrappedWidth(column: Column, count: number, width: number, font: number, room: number): number {
  // Letters are about half as wide as the font is tall.
  const wanted = Math.round((usualLength(column, count) * font * 0.52) / GOOD_LINES) + SIDES
  return Math.max(width, Math.min(wanted, WIDEST, room))
}

/** Changes when a font arrives, because text measured before that has to be measured again. */
function useFonts(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const again = () => {
      measurers = new Map()
      counted = new WeakMap()
      setVersion((n) => n + 1)
    }
    document.fonts.addEventListener('loadingdone', again)
    return () => document.fonts.removeEventListener('loadingdone', again)
  }, [])
  return version
}

/** How many lines each column's name takes. */
export function useNameLines(names: string[], widths: number[], font: number, fit: boolean): number[] {
  const fonts = useFonts()
  const key = JSON.stringify([names, widths])
  return useMemo(() => {
    if (!fit) return names.map(() => 1)
    const widthOf = measurer(`600 ${font}px ${getComputedStyle(document.body).fontFamily}`)
    return names.map((name, i) => countLines(name, Math.max(1, (widths[i] - NAME_SIDES) * SAFETY), widthOf, MOST_NAME_LINES))
    // `key` stands for `names` and `widths`, and `fonts` for the measurements.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, font, fit, fonts])
}

interface Rows {
  table: Table
  rows: number[]
  cols: number[]
  /** Width of each of `cols`. */
  widths: number[]
  font: number
  lineHeight: number
  /** Height of a row with one line. */
  rowHeight: number
  /** False when every row has the same height. */
  fit: boolean
  /** Give each column a height instead of each row. */
  flipped?: boolean
  /** Fewest lines for each column of a flipped sheet, to fit its name. */
  nameLines?: number[]
}

/** Where each row starts and the last one ends, tall enough for its text; or the one height they share. */
export function useRowSizes({ table, rows, cols, widths, font, lineHeight, rowHeight, fit, flipped = false, nameLines }: Rows): number | Float64Array {
  const fonts = useFonts()
  const key = widths.join()
  return useMemo(() => {
    if (!fit) return rowHeight
    const css = `${font}px ${getComputedStyle(document.body).fontFamily}`
    const texts = cols.map((c, i) => linesOf(table.columns[c], table.rowCount, widths[i], css))
    const most = flipped
      ? texts.map((lines, i) => rows.reduce((n, r) => Math.max(n, lines[r]), nameLines?.[i] ?? 1))
      : rows.map((r) => {
          let n = 1
          for (const lines of texts) if (lines[r] > n) n = lines[r]
          return n
        })
    const starts = new Float64Array(most.length + 1)
    most.forEach((n, i) => (starts[i + 1] = starts[i] + rowHeight + (n - 1) * lineHeight))
    return starts
    // `key` stands for `widths`, and `fonts` for the measurements.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, rows, cols, key, font, lineHeight, rowHeight, fit, flipped, nameLines, fonts])
}
