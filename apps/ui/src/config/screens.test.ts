import { expect, it } from 'vitest'
import { pageById } from './pages'
import { screenOf } from './screens'

it('gives Flight Modes and both Frame Type pages a screen of their own, and other pages none', () => {
  const ids = ['setup.flight-modes', 'setup.frame-type', 'setup.frame-type-legacy']
  expect(ids.map(id => pageById(id)?.screen)).toEqual(['ConfigFlightModes', 'ConfigFrameClassType', 'ConfigFrameType'])
  expect(ids.every(id => screenOf(id) !== undefined)).toBe(true)
  expect(screenOf('setup.frame-type-legacy')?.props).toEqual({ legacy: true })
  expect(screenOf('setup.failsafe')).toBeUndefined()
})

it('gives the Full Parameter List its screen, shown before the download', () => {
  expect(pageById('config.full-parameter-list')!.screen).toBe('ConfigRawParams')
  expect(screenOf('config.full-parameter-list')?.always).toBe(true)
})
