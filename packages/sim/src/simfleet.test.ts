// Several simulated vehicles on one link: each heard with its own system id and place, each answering only what is for it.
import { Attitude, GlobalPositionInt, MavLinkConnection, delay } from '@flight-deck/mavlink'
import { CommandCall, VehicleDiscovery } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { FLEET_SPACING_E7, SimulatedFleet } from './simfleet'

it('puts three vehicles on one stream, each with its own system id and place, each answering for itself', async () => {
  const fleet = new SimulatedFleet(3)
  const gcs = new MavLinkConnection(fleet.stream())
  const seen = new VehicleDiscovery(gcs)
  const lons = new Map<number, number>()
  gcs.on(r => {
    if (r.message instanceof GlobalPositionInt) {
      lons.set(r.packet.header.sysid, r.message.lon)
    }
  })
  void gcs.run()
  fleet.start(10)
  fleet.vehicles.forEach(v => {
    v.positionStream = true
  })
  await delay(60)
  expect(seen.vehicles().map(v => v.sysid)).toEqual([1, 2, 3])
  expect(lons.get(3)! - lons.get(1)!).toBe(2 * FLEET_SPACING_E7)

  expect(await new CommandCall(gcs, { system: 2, component: 1 }, { timeoutMs: 200 }).setMessageInterval(Attitude.MSG_ID, 20_000))
    .toBe(0)
  expect(fleet.vehicles.map(v => v.intervals.get(Attitude.MSG_ID) ?? 0)).toEqual([0, 20, 0])
  fleet.stop()
  gcs.close()
})

it('makes at least one vehicle', () => {
  expect(new SimulatedFleet(0).vehicles).toHaveLength(1)
})
