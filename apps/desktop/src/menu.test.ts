// The application's menu.
import { expect, it, vi } from 'vitest'
import { appMenu, readMenu } from './menu'

const MENU = { panels: [{ id: 'map', label: 'Map', open: true }], reset: 'Reset', words: { editMenu: 'Edycja', copy: 'Kopiuj' } }

it('lists the panels in Window, and tells which was chosen without changing its tick', () => {
  const choose = vi.fn()
  const { submenu } = appMenu(false, MENU, choose).find(item => item.label === 'Window')!
  const items = submenu as Electron.MenuItemConstructorOptions[]
  expect(items[0]).toMatchObject({ label: 'Map', type: 'checkbox', checked: true })
  const item = { checked: false }
  items[0]!.click!(item as never, undefined, {} as never)
  expect(item.checked).toBe(true)
  items.find(one => one.label === 'Reset')!.click!({} as never, undefined, {} as never)
  expect(choose.mock.calls).toEqual([['map'], ['']])
})

it('takes only a menu from the page', () => {
  expect(readMenu(MENU)).toBe(MENU)
  const others = [null, 3, {}, { ...MENU, panels: [{}] }, { ...MENU, words: { copy: 1 } }, { panels: [], reset: '' }]
  others.forEach(raw => expect(readMenu(raw)).toBeNull())
})

it('has the words of the user\'s language once the page said them', () => {
  const edit = appMenu(true, MENU, vi.fn()).find(item => item.role === 'editMenu')!
  expect(edit.label).toBe('Edycja')
  expect(edit.submenu).toContainEqual({ role: 'copy', label: 'Kopiuj' })
  expect(appMenu(true, null, vi.fn()).map(item => item.role)).toEqual(['appMenu', 'fileMenu', 'editMenu', 'viewMenu', 'window'])
})
