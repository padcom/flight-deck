// The pictures the vehicle has taken.
import type { Shot } from '@flight-deck/contract'
import { CameraFeedback, MavLinkConnection, MemoryStream } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { Shots } from './shots'

it('tells each picture once', async () => {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  void conn.run()
  const told: Shot[][] = []
  const shots = new Shots({ connection: () => ({ conn, target: { system: 1, component: 1 } }) }, list => told.push(list))
  shots.round()
  const sender = new MavLinkConnection(far)
  const picture = Object.assign(new CameraFeedback(), { timeUsec: 7n, imgIdx: 3, lat: 52e7, lng: 21e7, altRel: 40, yaw: 90 })
  await sender.send(picture)
  await sender.send(picture)
  await vi.waitFor(() => {
    shots.round()
    expect(told.at(-1)).toEqual([{ index: 3, lat: 52, lon: 21, alt: 40, roll: 0, pitch: 0, yaw: 90 }])
  })
  near.close()
})
