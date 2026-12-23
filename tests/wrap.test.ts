import { describe, expect, it } from 'vitest'
import { countLines } from '../src/wrap'

describe('countLines', () => {
  /** Every character is one wide, so the width is in characters. */
  const lines = (text: string, width: number, most?: number) => countLines(text, width, () => 1, most)

  it('wraps between words', () => {
    expect([lines('', 10), lines('one two', 10), lines('one two three', 7), lines('one two three', 5)]).toEqual([1, 1, 2, 3])
    // The space where a line ends takes no room, and spaces in a row show as one.
    expect([lines('one two', 3), lines('one    two', 7)]).toEqual([2, 1])
  })

  it('breaks a word only when it is wider than a line', () => {
    expect([lines('abcdefghij', 4), lines('ab cdefghij', 4), lines('ab cdef', 4)]).toEqual([3, 3, 2])
    expect(lines('😀😀😀😀', 2)).toBe(2)
  })

  it('starts a line at each line break, except at the very end', () => {
    expect([lines('a\nb\r\nc', 10), lines('a\n\nb', 10), lines('a\n\n', 10)]).toEqual([3, 3, 1])
  })

  it('stops at the most lines allowed', () => {
    expect([lines('a '.repeat(500), 1), lines('a\nb\nc\nd', 9, 3)]).toEqual([20, 3])
  })
})
