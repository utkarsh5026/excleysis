import { expect, it } from 'vitest'
import { arrange, moveColumn, slotAt } from '../src/order'

const columns = ['a', 'b', 'c', 'd'].map((name) => ({ name }))

it('shows columns in the kept order, with new ones last and missing ones skipped', () => {
  expect(arrange(columns, [])).toEqual([0, 1, 2, 3])
  expect(arrange(columns, ['c', 'gone', 'a'])).toEqual([2, 0, 1, 3])
})

it('moves a column to a gap', () => {
  const all = [0, 1, 2, 3]
  expect(moveColumn(all, all, 0, 2)).toEqual([1, 0, 2, 3])
  expect(moveColumn(all, all, 3, 0)).toEqual([3, 0, 1, 2])
  expect(moveColumn(all, all, 0, 4)).toEqual([1, 2, 3, 0])
  expect(moveColumn(all, all, 1, 1)).toBe(all)
  expect(moveColumn(all, all, 1, 2)).toBe(all)
})

it('moves among the columns in view while others are hidden', () => {
  expect(moveColumn([0, 1, 2, 3], [0, 2], 0, 2)).toEqual([1, 2, 0, 3])
  expect(moveColumn([0, 1, 2, 3], [1, 3], 3, 0)).toEqual([0, 3, 1, 2])
})

it('finds the nearest gap', () => {
  const lefts = [50, 150, 350]
  expect([0, 99, 101, 249, 251, 900].map((x) => slotAt(lefts, x))).toEqual([0, 0, 1, 1, 2, 2])
})
