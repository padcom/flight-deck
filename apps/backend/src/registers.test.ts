import type { RegisterRead } from '@flight-deck/contract'
import { DeviceOpRead, DeviceOpReadReply, MavLinkConnection, MemoryStream } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { readRegisters } from './registers'

const READ: RegisterRead = { kind: 'spi', name: 'icm20689', bus: 0, address: 0, register: 0x75, count: 2 }

it('reads registers of a device', async () => {
  const [near, far] = MemoryStream.pair()
  const [conn, vehicle] = [new MavLinkConnection(near), new MavLinkConnection(far)]
  vehicle.on(({ message: m }) => {
    if (m instanceof DeviceOpRead && m.busname !== '') {
      const { requestId, regstart, count } = m
      const data = [0x98, 1, ...Array<number>(126).fill(0)]
      void vehicle.send(Object.assign(new DeviceOpReadReply(), {
        requestId, regstart, count, data, result: m.bustype === 1 ? 0 : 4,
      }))
    }
  })
  void conn.run()
  void vehicle.run()
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }) as never }
  expect(await readRegisters(link, READ)).toEqual({ ok: true, data: [0x98, 1] })
  expect(await readRegisters(link, { ...READ, kind: 'i2c' })).toMatchObject({ reasonParams: { code: 4 } })
  expect(await readRegisters(link, { ...READ, name: '' }, 20)).toMatchObject({ reasonKey: 'device.reason.silent' })
  expect(await readRegisters({ connection: () => null }, READ)).toMatchObject({ ok: false })
})
