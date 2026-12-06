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

it('gives the Full Parameter List its screen, shown before the download, and Standard and Advanced Params its views', () => {
  const [full, standard, advanced] = ['config.full-parameter-list', 'config.standard-params', 'config.advanced-params']
    .map(id => screenOf(id)!)
  expect(pageById('config.full-parameter-list')!.screen).toBe('ConfigRawParams')
  expect([full!.always, standard!.props, advanced!.props]).toEqual([true, { view: 'standard' }, { view: 'full' }])
  expect(standard!.component).toBe(full!.component)
})
