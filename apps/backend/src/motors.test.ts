// The motor test against the simulated vehicle.
import {
  CommandAck, CommandLong, MavCmd, MavLinkConnection, MavLinkProtocolV2, MavResult, MemoryStream,
} from '@flight-deck/mavlink'
import { afterEach, expect, it, vi } from 'vitest'
import { unknownState } from './firmware.testdata'
import { Motors } from './motors'

afterEach(() => {
  vi.useRealTimers()
})

/**
 * Motors over a vehicle that answers every command.
 *
 * @param result what it answers; null for nothing
 * @param armed whether it is armed
 * @returns the motors, and the tests the vehicle was sent (motor, throttle, seconds)
 */
function rig(result: number | null, armed = false) {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  const vehicle = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, 1) })
  const sent: number[][] = []
  vehicle.on(({ message }) => {
    if (message instanceof CommandLong && message.command === MavCmd.DO_MOTOR_TEST) {
      sent.push([message.param1, message.param3, message.param4])

      if (result !== null) {
        void vehicle.send(Object.assign(new CommandAck(), { command: message.command, result }))
      }
    }
  })
  void conn.run()
  void vehicle.run()
  const link = { connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(armed) }

  return { motors: new Motors(link), sent }
}

const SPIN = { motor: 2, throttle: 5, seconds: 1 }

it('spins a motor for its time, one at a time', async () => {
  const { motors, sent } = rig(MavResult.ACCEPTED)
  expect(await motors.test(SPIN)).toEqual({ ok: true })
  expect(await motors.test(SPIN)).toMatchObject({ reasonKey: 'motors.reason.busy' })
  expect(sent).toEqual([[2, 5, 1]])
})

it('stops the test that runs, and sends nothing when none does', async () => {
  const { motors, sent } = rig(MavResult.ACCEPTED)
  expect(await motors.stop()).toEqual({ ok: true })
  expect(sent).toEqual([])
  await motors.test(SPIN)
  expect(await motors.stop()).toEqual({ ok: true })
  expect(sent.at(-1)).toEqual([2, 0, 0])
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000)
  await motors.stop()
  expect(sent).toHaveLength(2)
  vi.restoreAllMocks()
})

it('spins nothing on an armed vehicle', async () => {
  const { motors, sent } = rig(MavResult.ACCEPTED, true)
  expect(await motors.test(SPIN)).toMatchObject({ reasonKey: 'motors.reason.armed' })
  expect(sent).toEqual([])
})

it('refuses more than a fifth of the throttle or two seconds, sending nothing', async () => {
  const { motors, sent } = rig(MavResult.ACCEPTED)
  expect(await motors.test({ ...SPIN, throttle: 50 })).toMatchObject({ reasonKey: 'motors.reason.limits' })
  expect(await motors.test({ ...SPIN, seconds: 10 })).toMatchObject({ reasonKey: 'motors.reason.limits' })
  expect(await motors.test({ ...SPIN, seconds: NaN })).toMatchObject({ reasonKey: 'motors.reason.limits' })
  expect(sent).toEqual([])
})

it('stops a motor that may be turning when the start was not answered', async () => {
  const { motors, sent } = rig(null)
  expect(await motors.test(SPIN)).toMatchObject({ ok: false })
  expect(sent[0]).toEqual([2, 5, 1])
  expect(sent[1]).toEqual([2, 0, 0])
}, 10_000)

it('says when the vehicle refuses', async () => {
  expect(await rig(MavResult.FAILED).motors.test(SPIN)).toMatchObject({ reasonKey: 'vehicle.refused' })
})
