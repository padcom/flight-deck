import { expect, it } from 'vitest'
import { VehicleLink } from './link'
import { simOpener } from './sim'

const pause = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms)
})

it('connects to the simulator and gets what Flight Data shows: attitude, position, HUD, GPS, battery, home', async () => {
  const link = new VehicleLink(simOpener(20), { state: () => undefined, vehicle: () => undefined, message: () => undefined })
  expect(await link.connect({ kind: 'sim' })).toMatchObject({ kind: 'connected', system: 1 })
  await pause(400)
  expect(link.vehicle()).toMatchObject({
    heartbeat: { type: 2 },
    attitude: { roll: expect.any(Number) },
    position: { lat: expect.closeTo(52.2297, 3) },
    hud: { groundspeed: expect.any(Number) },
    gps: { fix: 3, satellites: 14 },
    battery: { voltage: expect.closeTo(12.6, 0) },
    home: { lat: expect.closeTo(52.2297, 3) },
  })
  expect(await link.control(c => c.setMode(4))).toEqual({ ok: true })
  await pause(100)
  expect(link.vehicle().heartbeat).toMatchObject({ modeName: 'GUIDED' })
  await link.disconnect()
})
