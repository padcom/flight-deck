// The change log.
import { expect, it } from 'vitest'
import log from '../../../../CHANGELOG.md?raw'
import { releasesOf } from './changes'

it('reads the versions and what changed in each', () => {
  expect(releasesOf('# Log\n\nWords.\n\n## 2\n\n- One\n  more\n- Two\n\n## 1\n\nThe first.\n\n- Three\n')).toEqual([
    { version: '2', changes: ['One more', 'Two'] }, { version: '1', changes: ['Three'] },
  ])
})

it('reads the one there is', () => {
  expect(releasesOf(log).every(({ version, changes }) => /^\d+\.\d+\.\d+/u.test(version) && changes.length > 0)).toBe(true)
})
