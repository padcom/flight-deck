// The catalogue: every command registered once, and what the asking dialogs start from.
import { expect, it } from 'vitest'
import { prefillOf } from './index'
import { testContext, testRegistry } from './testing'

it('registers every user action of Flight Data, Setup and Config', () => {
  const ids = testRegistry(testContext()).registry.list().map(c => c.id)
  expect(ids.toSorted()).toEqual([
    'app.palette',
    'link.connect',
    'link.connect-sim',
    'link.connect.ask',
    'link.disconnect',
    'nav.config',
    'nav.flight',
    'nav.page',
    'nav.setup',
    'params.download',
    'params.write',
    'vehicle.arm',
    'vehicle.disarm',
    'vehicle.mode',
    'vehicle.takeoff',
    'vehicle.takeoff.ask',
  ])
})

it('starts the dialogs from the values used last time, over the defaults', () => {
  const { registry } = testRegistry(testContext())
  const takeoff = registry.get('vehicle.takeoff')!
  expect(prefillOf(takeoff, {})).toEqual({ altitude: 10 })
  expect(prefillOf(takeoff, { altitude: 30 })).toEqual({ altitude: 30 })
  expect(prefillOf(registry.get('link.connect')!, {})).toEqual({ kind: 'udp', host: '127.0.0.1', port: 14_550 })
  expect(prefillOf(registry.get('link.disconnect')!, {})).toEqual({})
})
