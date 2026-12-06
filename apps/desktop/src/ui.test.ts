// Which file an address of the UI is.
import path from 'node:path'
import { expect, it } from 'vitest'
import { UI_ORIGIN, uiFile } from './ui'

const ROOT = path.resolve('/app/ui')

it('finds a file in the UI\'s folder', () => {
  expect(uiFile(ROOT, `${UI_ORIGIN}/assets/a%20b.js?x#y`)).toBe(path.join(ROOT, 'assets', 'a b.js'))
})

it('finds none out of the folder, or at another host', () => {
  expect(uiFile(ROOT, `${UI_ORIGIN}/..%2f..%2fetc/passwd`)).toBeNull()
  expect(uiFile(ROOT, 'flight-deck://other/index.html')).toBeNull()
})
