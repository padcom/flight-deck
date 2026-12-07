// What the vehicle is asked to do, and what it is sent.
import type { VehicleAction } from '@flight-deck/contract'
import {
  CommandAck, CommandInt, CommandLong, MavLinkConnection, MavLinkProtocolV2, MavResult, MemoryStream,
} from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { act } from './actions'
import { unknownState } from './firmware.testdata'

/**
 * A vehicle that answers every command.
 *
 * @param armed whether it is armed
 * @param result what it answers
 * @returns what does an action, and the commands the vehicle was sent
 */
function rig(armed = false, result: number = MavResult.ACCEPTED) {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  const vehicle = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 1) })
  const sent: number[][] = []
  vehicle.on(({ message: m }) => {
    if (m instanceof CommandLong || m instanceof CommandInt) {
      sent.push([m.command, m.param1, m.param2, m.param3, m.param5, m.param6, m.param7, ...(m.param4 > 0 ? [m.param4] : [])])
      void vehicle.send(Object.assign(new CommandAck(), { command: m.command, result }))
    }
  })
  void conn.run()
  void vehicle.run()
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(armed) }

  return { sent, done: (action: VehicleAction) => act(link, action) }
}

it.each<[VehicleAction, number[]]>([
  [{ do: 'missionStart' }, [300, 0, 0, 0, 0, 0, 0]],
  [{ do: 'missionCurrent', seq: 3, restart: true }, [224, 3, 1, 0, 0, 0, 0]],
  [{ do: 'pause' }, [193, 0, 0, 0, 0, 0, 0]],
  [{ do: 'homeHere' }, [179, 1, 0, 0, 0, 0, 0]],
  [{ do: 'look', lat: 52, lon: 21, alt: 5 }, [195, 0, 0, 0, 520_000_000, 210_000_000, 5]],
  [{ do: 'gimbal', pitch: -45, yaw: 10 }, [205, -45, 0, 10, 0, 0, 2]],
  [{ do: 'gimbal', pitch: -45, yaw: 10, roll: 5 }, [205, -45, 5, 10, 0, 0, 2]],
  [{ do: 'gimbal', pitch: -45, yaw: 10, lock: true }, [1000, -45, 10, Number.NaN, 16, 0, 0]],
  [{ do: 'speed', speed: 12 }, [178, 1, 12, -1, 0, 0, 0]],
  [{ do: 'speed', speed: 12, air: true }, [178, 0, 12, -1, 0, 0, 0]],
  [{ do: 'servo', channel: 9, pulse: 1100 }, [183, 9, 1100, 0, 0, 0, 0]],
  [{ do: 'relay', relay: 1, on: true }, [181, 1, 1, 0, 0, 0, 0]],
  [{ do: 'calibrate', what: 'baro' }, [241, 0, 0, 1, 0, 0, 0]],
  [{ do: 'compassFromHeading', heading: 270 }, [42_006, 270, 0, 0, 0, 0, 0]],
  [{ do: 'trustCalibration', what: 'accel' }, [241, 0, 0, 0, 76, 0, 0]],
  [{ do: 'trustCalibration', what: 'compass' }, [241, 0, 76, 0, 0, 0, 0]],
  [{ do: 'bootloader' }, [42_650, 0, 0, 0, 290_876, 0, 0]],
  [{ do: 'resetParams' }, [245, 2, 0, 0, 0, 0, 0]],
  [{ do: 'dfu' }, [246, 42, 24, 71, 0, 0, 0, 99]],
  [{ do: 'prearm' }, [401, 0, 0, 0, 0, 0, 0]],
  [{ do: 'forceArm' }, [400, 1, 2989, 0, 0, 0, 0]],
  [{ do: 'altitude', alt: 80 }, [186, 80, 3, 0, 0, 0, 0]],
  [{ do: 'parachute' }, [208, 2, 0, 0, 0, 0, 0]],
  [{ do: 'terminate' }, [185, 1, 0, 0, 0, 0, 0]],
  [{ do: 'aux', function: 22, position: 2 }, [218, 22, 2, 0, 0, 0, 0]],
  [{ do: 'mountMode', mode: 0 }, [205, 0, 0, 0, 0, 0, 0]],
  [{ do: 'record', on: false }, [2501, 0, 0, 0, 0, 0, 0]],
  [{ do: 'emergencyStop' }, [400, 0, 21_196, 0, 0, 0, 0]],
])('sends %o', async (action, command) => {
  const { sent, done } = rig()
  expect(await done(action)).toEqual({ ok: true })
  expect(sent).toEqual([command])
})

it('says what the vehicle refused, and sends nothing that makes no sense', async () => {
  const no = rig(false, MavResult.DENIED)
  expect(await no.done({ do: 'picture' })).toMatchObject({ reasonKey: 'vehicle.refused' })
  expect(await no.done({ do: 'goto', lat: 0, lon: 0, alt: 10 })).toMatchObject({ reasonKey: 'action.reason.invalid' })
  expect(no.sent).toHaveLength(1)
})

it('calibrates no sensor of an armed vehicle, and nothing without one', async () => {
  const { sent, done } = rig(true)
  expect(await done({ do: 'calibrate', what: 'gyro' })).toMatchObject({ reasonKey: 'action.reason.armed' })
  expect(await done({ do: 'resetParams' })).toMatchObject({ reasonKey: 'action.reason.armed' })
  expect(sent).toEqual([])
  expect(await act({ connection: () => null, vehicle: () => unknownState(false) }, { do: 'picture' }))
    .toMatchObject({ reasonKey: 'vehicle.notConnected' })
})

it('switches the safety, sets the clock and puts words in the log with messages', async () => {
  const [near, far] = MemoryStream.pair()
  const [conn, vehicle] = [new MavLinkConnection(near), new MavLinkConnection(far)]
  const heard: unknown[] = []
  vehicle.on(({ message }) => heard.push(message))
  void vehicle.run()
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(true) }
  expect(await act(link, { do: 'safety', on: true })).toEqual({ ok: true })
  await act(link, { do: 'clock' })
  await act(link, { do: 'note', text: 'here' })
  expect(await act(link, { do: 'formatCard' })).toMatchObject({ reasonKey: 'action.reason.armed' })
  await vi.waitFor(() => expect(heard).toMatchObject([
    { targetSystem: 1, baseMode: 128, customMode: 1 }, { timeBootMs: 0 }, { severity: 6, text: 'here' },
  ]))
})
