import type { TransponderState } from '@flight-deck/contract'
import { MavLinkConnection, MemoryStream, UavionixAdsbOutControl, UavionixAdsbOutStatus } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { Transponder } from './transponder'

it('says how the transponder is, and tells it what to send', async () => {
  const [near, far] = MemoryStream.pair()
  const [conn, vehicle] = [new MavLinkConnection(near), new MavLinkConnection(far)]
  const told: UavionixAdsbOutControl[] = []
  vehicle.on(({ message: m }) => {
    if (m instanceof UavionixAdsbOutControl) {
      told.push(m)
    }
  })
  void conn.run()
  void vehicle.run()
  const said: (TransponderState | null)[] = []
  const transponder = new Transponder({ connection: () => ({ conn }) as never }, state => said.push(state), 5)
  await vi.waitFor(() => expect(said).toEqual([null]))
  await vehicle.send(Object.assign(new UavionixAdsbOutStatus(), {
    state: 1 + 8 + 16 + 64, squawk: 40, NICNACp: 0x98, fault: 16 + 128, flightId: 'ABC     ',
  }))
  await vi.waitFor(() => expect(said).toHaveLength(2))
  expect(said[1]).toEqual({
    squawk: '0040', flight: 'ABC', modes: ['A', 'S'], ident: true, ground: true, integrity: 8, accuracy: 9,
    faults: ['transponder.fault.place', 'transponder.fault.maintenance'],
  })
  const to = { squawk: '1200', flight: 'ABC' }
  expect(await transponder.set({ ...to, mode: 'altitude' })).toEqual({ ok: true })
  await transponder.set({ ...to, mode: 'ident' })
  await transponder.set({ ...to, mode: 'standby' })
  expect(await transponder.set({ ...to, mode: 'on', squawk: '1289' })).toMatchObject({ ok: false })
  await vi.waitFor(() => expect(told).toHaveLength(3))
  expect(told.map(m => [m.state, m.squawk, m.baroAltMSL])).toEqual([240, 88, 0].map(state => [state, 1200, 0x7FFF_FFFF]))
})
