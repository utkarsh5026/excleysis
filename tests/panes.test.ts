import { expect, it } from 'vitest'
import { addBeside, companions, paneColumns, remove, showTab } from '../src/panes'

it('shows a tab in the pane being used, without showing it twice', () => {
  expect(showTab({ panes: [], active: 0 }, 1)).toEqual({ panes: [1], active: 1 })
  expect(showTab({ panes: [1, 2], active: 2 }, 3)).toEqual({ panes: [1, 3], active: 3 })
  expect(showTab({ panes: [1, 2], active: 2 }, 1)).toEqual({ panes: [1, 2], active: 1 })
})

it('adds up to four panes', () => {
  expect(addBeside({ panes: [1], active: 1 }, 2)).toEqual({ panes: [1, 2], active: 1 })
  expect(addBeside({ panes: [1, 2], active: 1 }, 2).panes).toEqual([1, 2])
  expect(addBeside({ panes: [1, 2, 3, 4], active: 1 }, 5).panes).toEqual([1, 2, 3, 4])
})

it('always leaves a pane in use after removing some', () => {
  expect(remove({ panes: [1, 2, 3], active: 2 }, [2], 9)).toEqual({ panes: [1, 3], active: 1 })
  expect(remove({ panes: [1, 2], active: 2 }, [1], 9)).toEqual({ panes: [2], active: 2 })
  expect(remove({ panes: [1], active: 1 }, [1], 9)).toEqual({ panes: [9], active: 9 })
})

it('compares with other files first, then with the next sheet', () => {
  const tab = (id: number, book: number, table: unknown = null) => ({ id, book, table })
  expect(companions([tab(1, 1), tab(2, 1), tab(3, 2), tab(4, 2, {}), tab(5, 3)], 1)).toEqual([4, 5])
  expect(companions([tab(1, 1), tab(2, 1), tab(3, 1)], 3)).toEqual([1])
  expect(companions([tab(1, 1)], 1)).toEqual([])
})

it('puts panes in rows when the window is too narrow', () => {
  expect([paneColumns(2, 1280), paneColumns(3, 1280), paneColumns(4, 1500), paneColumns(4, 1920), paneColumns(2, 390)]).toEqual([2, 2, 2, 4, 1])
})
