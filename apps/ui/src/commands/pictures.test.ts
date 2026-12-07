// The pictures a flight took.
import type { LogPlace, OpenLog } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { testContext, testRegistry } from './testing'

const LOG: OpenLog = {
  name: 'a.bin', seconds: 60, beginsAt: 1000, skipped: 0, modes: [], notes: [], texts: [], params: [], track: [],
  tracks: [], findings: [], compasses: [],
  tables: [{ name: 'CAM', count: 3, fields: [] }],
}
const at = (lat: number): LogPlace => ({ lat, lon: 2, alt: 3, attitude: null })
const JPEG = Uint8Array.of(0xFF, 0xD8, 0xFF, 0xDA, 0, 2)

it('saves copies of the pictures once there are as many places, in the order of their names', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('pictures.choose')).toMatchObject({ enabled: false })
  ctx.tools.logs.log.value = LOG
  ctx.chosenMany.push(...['p10.jpg', 'p9.jpg', 'p11.jpg'].map(name => new File([JPEG], name)))
  await registry.invoke('pictures.choose')
  const { pictures } = ctx.tools
  expect(pictures.pictures.value.map(one => one.file.name)).toEqual(['p9.jpg', 'p10.jpg', 'p11.jpg'])
  ctx.outcome.value = [at(0.5), at(1), null, at(3)] as never
  await registry.invoke('pictures.find')
  expect([pictures.places.value, registry.availability('pictures.save')?.enabled]).toEqual([null, false])
  pictures.edit({ skip: 1 })
  await registry.invoke('pictures.find')
  await registry.invoke('pictures.save')
  expect(ctx.saved.map(one => one.name)).toEqual(['p9.jpg', 'p11.jpg', 'pictures.csv', 'pictures.kml'])
  expect(ctx.saved.at(-2)!.text).toContain('"p11.jpg",3.00000000,2.00000000,3.000,,,\n')
  // another log
  ctx.tools.logs.log.value = { ...LOG }
  expect(pictures.places.value).toBeNull()
})

it('asks where the vehicle was by when the pictures were taken', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  const { pictures } = ctx.tools
  ctx.tools.logs.log.value = { ...LOG, tables: [] }
  expect(pictures.way.value).toBe('time')
  pictures.pictures.value = [{ file: new File([JPEG], 'a.jpg'), taken: 1010 }, { file: new File([], 'b.jpg'), taken: null }]
  pictures.edit({ offset: -3 })
  ctx.outcome.value = [at(1), null] as never
  await registry.invoke('pictures.find')
  expect(ctx.calls.at(-1)!.param).toEqual({ times: [7, -1] })
})
