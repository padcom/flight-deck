// The tree and the list of the vehicle's files.
import { expect, it } from 'vitest'
import { pressed, sorted, treeRows } from './ftpList'

const FOLDERS = new Map([['/', ['@SYS', 'APM', 'empty']], ['/APM', ['logs']], ['/empty', []]])

it('makes a tree of the directories listed, and leaves out what is in a folded one', () => {
  const shown = (folded: string[]) => treeRows({ folders: FOLDERS, folded: new Set(folded) })
    .map(({ path, depth, open }) => [path, depth, open])
  const others = ['@ROMFS', '@MISSION'].map(path => [path, 0, null])

  expect(shown([])).toEqual([
    ['/', 0, true], ['/@SYS', 1, null], ['/APM', 1, true], ['/APM/logs', 2, null], ['/empty', 1, null], ...others,
  ])
  expect(shown(['/APM'])).toEqual([['/', 0, true], ['/@SYS', 1, null], ['/APM', 1, false], ['/empty', 1, null], ...others])
})

it('orders the list by a column, the other way round once it is pressed again', () => {
  const file = (name: string, size: number, directory = false) => ({ name, size, directory, time: null })
  const entries = [file('a10', 1), file('a9', 2), file('z', 0, true)]
  const names = (order: Parameters<typeof sorted>[1]) => sorted(entries, order).map(entry => entry.name)
  const bySize = pressed({ column: 'name', down: false }, 'size')

  expect(names({ column: 'name', down: false })).toEqual(['z', 'a9', 'a10'])
  expect(names(bySize)).toEqual(['z', 'a10', 'a9'])
  expect(names(pressed(bySize, 'size'))).toEqual(['z', 'a9', 'a10'])
  expect(names({ column: 'type', down: true })).toEqual(['a10', 'a9', 'z'])
})
