import type { ParamEntry, ParamsState } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { VehicleLink } from './link'
import { simOpener } from './sim'

it('downloads the simulator\'s parameters, sets one, and refuses an unknown one', async () => {
  const states: ParamsState[] = []
  const changed: ParamEntry[][] = []
  const link = new VehicleLink(simOpener(20), {
    state: () => undefined,
    vehicle: () => undefined,
    message: () => undefined,
    params: { state: s => states.push(s), changed: c => changed.push(c) },
  })
  await link.connect({ kind: 'sim' })
  const params = link.params()!
  expect(await params.download()).toMatchObject({ kind: 'ready', count: 12, complete: true })
  expect(states[0]).toEqual({ kind: 'downloading', received: 0, total: 0 })
  expect(params.list().map(p => p.name)).toContain('FENCE_RADIUS')
  expect(params.list().find(p => p.name === 'BATT_LOW_VOLT')?.value).toBeCloseTo(10.5)
  expect(await params.set('RTL_ALT', 2000)).toEqual({ ok: true, value: 2000 })
  expect(changed.at(-1)).toEqual([{ name: 'RTL_ALT', value: 2000, type: 6 }])
  expect(await params.set('NOPE', 1)).toEqual({ ok: false, reasonKey: 'params.unknown', reasonParams: { name: 'NOPE' } })
  await link.disconnect()
  expect(link.params()).toBeNull()
})
