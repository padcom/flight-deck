// Stopping the vehicle's scripts.
import { CommandAck, CommandLong, MavLinkConnection, MavLinkProtocolV2, MemoryStream } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { unknownState } from './firmware.testdata'
import { stopScripts } from './scripting'

it('stops the scripts, and starts them again, never while armed', async () => {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  const vehicle = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 1) })
  const sent: number[] = []
  vehicle.on(({ message }) => {
    if (message instanceof CommandLong) {
      sent.push(message.param1)
      void vehicle.send(Object.assign(new CommandAck(), { command: message.command, result: 0 }))
    }
  })
  void conn.run()
  void vehicle.run()
  const link = (armed: boolean) => ({
    connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(armed),
  })
  expect(await stopScripts(link(true), true)).toEqual({ ok: false, reasonKey: 'scripting.reason.armed' })
  expect(await stopScripts(link(false), true)).toEqual({ ok: true })
  expect(await stopScripts(link(false), false)).toEqual({ ok: true })
  expect(sent).toEqual([3, 2])
})
