// The OSD's screens of parameters, against a simulated vehicle.
import {
  MavLinkConnection, MemoryStream, OsdParamConfig, OsdParamConfigReply, OsdParamShowConfig, OsdParamShowConfigReply,
} from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { OsdSlots } from './osdSlots'

it('reads which parameters a screen has, and sets one', async () => {
  const [near, far] = MemoryStream.pair()
  const [conn, vehicle] = [new MavLinkConnection(near), new MavLinkConnection(far)]
  const names = ['ATC_RAT_RLL_P']
  vehicle.on(({ message: m }) => {
    const { requestId, osdIndex } = m as OsdParamConfig
    if (m instanceof OsdParamShowConfig) {
      const { [osdIndex - 1]: paramId = '' } = names
      void vehicle.send(Object.assign(new OsdParamShowConfigReply(), {
        requestId, result: Number(paramId === '') * 2, paramId, maxValue: 4,
      }))
    } else if (m instanceof OsdParamConfig) {
      names[osdIndex - 1] = m.paramId
      void vehicle.send(Object.assign(new OsdParamConfigReply(), { requestId, result: Number(m.paramId === 'NONE') * 3 }))
    }
  })
  void conn.run()
  void vehicle.run()
  const slots = new OsdSlots({ connection: () => ({ conn, target: { system: 1, component: 1 } }) as never })
  const row = { screen: 5, index: 2, name: 'ATC_RAT_PIT_P', type: 0, min: 0, max: 1, increment: 0.1 }
  expect(await slots.set(row)).toEqual({ ok: true })
  expect(await slots.set({ ...row, index: 3, name: 'NONE' })).toMatchObject({ ok: false, reasonKey: 'osd.reason.refused' })
  names.pop()
  const read = await slots.read(5)
  expect(read.ok && read.slots.map(s => s.name)).toEqual(['ATC_RAT_RLL_P', 'ATC_RAT_PIT_P', '', '', '', '', '', '', ''])
  near.close()
  expect(await new OsdSlots({ connection: () => null }).read(5)).toMatchObject({ reasonKey: 'osd.reason.silent' })
})
