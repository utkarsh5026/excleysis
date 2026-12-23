import { expect, it } from 'vitest'
import { NEWS, unread } from '../src/news'

it('lists news once each, newest first', () => {
  expect(new Set(NEWS.map((n) => n.id)).size).toBe(NEWS.length)
  const dates = NEWS.map((n) => n.date)
  expect(dates).toEqual([...dates].sort().reverse())
})

it('counts what was added since the last look', () => {
  const news = ['c', 'b', 'a'].map((id) => ({ id, date: '2026-01-01', title: id, text: id }))
  expect(unread(news, 'a')).toEqual(['c', 'b'])
  expect(unread(news, 'c')).toEqual([])
  expect(unread(news, null)).toEqual(['c'])
})
