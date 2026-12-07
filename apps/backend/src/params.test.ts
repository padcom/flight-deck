import type { ParamEntry, ParamsState } from '@flight-deck/contract'
import { ParamDownload } from '@flight-deck/vehicle'
import { expect, it, vi } from 'vitest'
import { VehicleLink } from './link'
import { defaultsOf } from './params'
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
  expect(await params.download()).toMatchObject({ kind: 'ready', count: 120, complete: true })
  expect(states[0]).toEqual({ kind: 'downloading', received: 0, total: 0, method: null })
  expect(states.some(s => s.kind === 'downloading' && s.method === 'ftp')).toBe(true)
  expect(params.state()).toMatchObject({ source: 'ftp' })
  expect(params.list().map(p => p.name)).toContain('FENCE_RADIUS')
  expect(params.list().find(p => p.name === 'BATT_LOW_VOLT')?.value).toBeCloseTo(10.5)
  expect(await params.set('RTL_ALT', 2000)).toEqual({ ok: true, value: 2000 })
  expect(changed.at(-1)).toEqual([{ name: 'RTL_ALT', value: 2000, type: 6 }])
  expect(await params.read(['RTL_ALT', 'NOPE'])).toBe(1)
  expect(await params.set('NOPE', 1)).toEqual({ ok: false, reasonKey: 'params.unknown', reasonParams: { name: 'NOPE' } })
  await link.disconnect()
  expect(link.params()).toBeNull()
})

it('gives the firmware defaults the simulator sends with its parameter file: a value set differs from its default', async () => {
  const link = new VehicleLink(simOpener(20), {
    state: () => undefined,
    vehicle: () => undefined,
    message: () => undefined,
    params: { state: () => undefined, changed: () => undefined },
  })
  await link.connect({ kind: 'sim' })
  const params = link.params()!
  expect(params.defaults()).toBeNull()
  await params.download()
  const before = params.defaults()!
  expect(before).toHaveLength(120)
  const rtl = before.find(d => d.name === 'RTL_ALT')!.value
  await params.set('RTL_ALT', rtl + 500)
  await params.download()
  expect(params.defaults()!.find(d => d.name === 'RTL_ALT')?.value).toBe(rtl)
  expect(params.list().find(p => p.name === 'RTL_ALT')?.value).toBe(rtl + 500)
  await link.disconnect()
})

it('knows no defaults from a download that did not carry them', () => {
  const result = { params: [], count: 0, missing: [], complete: true, source: 'list', elapsedMs: 0, defaults: [] }
  expect(defaultsOf({ ...result, defaultsKnown: false })).toBeNull()
})

it('says a download that brought nothing has failed, so that it can be tried again', async () => {
  const nothing = {
    params: [], count: 0, missing: [], complete: false, source: 'list', elapsedMs: 0, defaults: [], defaultsKnown: false,
  }
  const run = vi.spyOn(ParamDownload.prototype, 'run').mockResolvedValue(nothing)
  const link = new VehicleLink(simOpener(20), { state: () => undefined, vehicle: () => undefined, message: () => undefined })
  await link.connect({ kind: 'sim' })
  expect(await link.params()!.download()).toEqual({ kind: 'failed', error: 'The vehicle sent none' })
  run.mockRestore()
  await link.disconnect()
})
