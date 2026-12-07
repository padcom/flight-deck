// The commands of the ground, and KMZ files.
import { expect, it } from 'vitest'
import { unzipped } from '../kmz'
import { testContext, testRegistry } from './testing'

const KML = '<kml><Placemark><LineString><coordinates>1,0,5 1.01,0,5</coordinates></LineString></Placemark></kml>'

/**
 * A KMZ.
 *
 * @returns its bytes
 */
async function kmz(): Promise<Uint8Array> {
  const squeezed = new Response(KML).body!.pipeThrough(new CompressionStream('deflate-raw'))
  const packed = new Uint8Array(await new Response(squeezed).arrayBuffer())
  const file = new Uint8Array(30 + packed.length + 46 + 5 + 22)
  const view = new DataView(file.buffer)
  const at = 30 + packed.length
  file.set(packed, 30)
  view.setUint32(at, 0x02014b50, true)
  view.setUint16(at + 10, 8, true)
  view.setUint32(at + 20, packed.length, true)
  view.setUint16(at + 28, 5, true)
  file.set(new TextEncoder().encode('a.kml'), at + 46)
  view.setUint32(at + 51, 0x06054b50, true)
  view.setUint32(at + 51 + 16, at, true)

  return file
}

it('takes a route from a KMZ, looks at the ground under it, and flies over it', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  expect(registry.availability('mission.elevation')).toMatchObject({ reasonKey: 'plan.reason.noLegs' })
  ctx.chosenBytes.value = { name: 'a.KMZ', data: await kmz() }
  await registry.invoke('mission.import')
  expect(ctx.plan.pins.value).toHaveLength(2)
  ctx.tools.ground.heights = places => Promise.resolve(places.map(({ lon }) => (lon - 1) * 1000 + 100))
  await registry.invoke('mission.overGround', { altitude: 30 })
  expect(ctx.plan.plan.value.items.map(({ alt }) => alt)).toEqual([30, 40])
  await registry.invoke('mission.saveKml')
  expect(ctx.saved[0]!.text).toContain('1.01,0,40')
  ctx.tools.ground.heights = places => Promise.resolve(places.map(() => null))
  await registry.invoke('mission.overGround', { altitude: 30 })
  expect(ctx.pushed).toMatchObject([{ severity: 'error' }])
})

it('measures between two places', async () => {
  const ctx = testContext()
  const { registry } = testRegistry(ctx)
  ctx.pressed.value = { lat: 0, lon: 0 }
  await registry.invoke('map.measure')
  ctx.pressed.value = { lat: 0, lon: 0.001 }
  await registry.invoke('map.measure')
  expect(ctx.pushed).toHaveLength(2)
  expect(ctx.tools.ground.from.value).toBeNull()
})

it('has nothing of a KMZ that is none', async () => {
  expect((await unzipped({ name: 'a.kmz', data: new Uint8Array(40) }))[0]!.data).toHaveLength(0)
})
