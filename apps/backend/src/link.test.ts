import type { LinkState, VehicleMessage } from '@flight-deck/contract'
import {
  ArdupilotmegaMavCmd, Attitude, CommandAck, CommandLong, Heartbeat, MavLinkConnection, MavLinkProtocolV2, MavModeFlag,
  MavResult, MavType, MemoryStream, StatusText,
} from '@flight-deck/mavlink'
import type { VehicleState } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { VehicleLink } from './link'

/** What the link said. */
interface Heard {
  states: LinkState[]
  vehicle: VehicleState[]
  messages: VehicleMessage[]
}

/**
 * How the scripted vehicle answers a command: an ACK, and its banner when that was asked for.
 *
 * @param conn the vehicle's connection
 * @param command the command
 * @param refuse whether it refuses commands
 */
function answer(conn: MavLinkConnection, command: number, refuse: boolean): void {
  const result = refuse ? MavResult.DENIED : MavResult.ACCEPTED
  void conn.send(Object.assign(new CommandAck(), { command, result }))

  if (command === ArdupilotmegaMavCmd.DO_SEND_BANNER) {
    void conn.send(Object.assign(new StatusText(), { severity: 6, text: 'ArduCopter V4.6.0 (abcdef01)' }))
  }
}

/**
 * A scripted vehicle (system 1) at the far end of a memory stream: heartbeats, an attitude, a status text, an ACK
 * of every command (accepted unless `refuse`), and its banner when asked for it.
 *
 * @param refuse whether to refuse commands
 * @returns the link's end of the stream, and a stop
 */
function fakeVehicle(refuse = false): { stream: MemoryStream, stop: () => void } {
  const [ours, theirs] = MemoryStream.pair()
  const conn = new MavLinkConnection(theirs, { protocol: new MavLinkProtocolV2(1, 1) })
  conn.on(r => {
    if (r.message instanceof CommandLong) {
      answer(conn, r.message.command, refuse)
    }
  })
  void conn.run()
  const beat = Object.assign(new Heartbeat(), { type: MavType.QUADROTOR, customMode: 5, baseMode: MavModeFlag.SAFETY_ARMED })
  const timer = setInterval(() => {
    void conn.send(beat)
    void conn.send(Object.assign(new Attitude(), { roll: 0.1 }))
  }, 20)
  setTimeout(() => void conn.send(Object.assign(new StatusText(), { severity: 4, text: 'PreArm: hello' })), 50)

  return { stream: ours, stop: () => clearInterval(timer) }
}

/**
 * A link and what it said.
 *
 * @param stream the stream it opens
 * @returns both
 */
function linkTo(stream: MemoryStream): { link: VehicleLink, heard: Heard } {
  const heard: Heard = { states: [], vehicle: [], messages: [] }
  const link = new VehicleLink(() => Promise.resolve(stream), {
    state: s => heard.states.push(s),
    vehicle: v => heard.vehicle.push(v),
    message: m => heard.messages.push(m),
  }, { heardWithinMs: 500 })

  return { link, heard }
}

const pause = (ms: number): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms)
})

it('connects once a vehicle is heard, follows its state and messages, and disconnects', async () => {
  const vehicle = fakeVehicle()
  const { link, heard } = linkTo(vehicle.stream)
  expect(await link.connect({ kind: 'sim' })).toEqual({ kind: 'connected', target: { kind: 'sim' }, system: 1 })
  await pause(250)
  expect(link.vehicle().heartbeat).toMatchObject({ modeName: 'LOITER', armed: true })
  expect(link.vehicle().attitude?.roll).toBeCloseTo(5.73, 1)
  expect(heard.vehicle.length).toBeGreaterThan(0)
  expect(link.messages().map(m => m.text)).toContain('PreArm: hello')
  expect(heard.messages.find(m => m.text === 'PreArm: hello')?.severity).toBe(4)
  expect(await link.disconnect()).toEqual({ kind: 'disconnected' })
  expect(heard.states.map(s => s.kind)).toEqual(['connecting', 'connected', 'disconnected'])
  expect(link.vehicle().heartbeat).toBeNull()
  vehicle.stop()
})

it('runs commands and says why the vehicle refused one', async () => {
  const accepting = fakeVehicle()
  const { link } = linkTo(accepting.stream)
  expect(await link.control(c => c.disarm())).toEqual({ ok: false, reasonKey: 'vehicle.notConnected' })
  await link.connect({ kind: 'sim' })
  expect(await link.control(c => c.setMode(4))).toEqual({ ok: true })
  await link.disconnect()
  accepting.stop()
  const refusing = fakeVehicle(true)
  const second = linkTo(refusing.stream)
  await second.link.connect({ kind: 'sim' })
  expect(await second.link.control(c => c.setMode(4)))
    .toEqual({ ok: false, reasonKey: 'vehicle.refused', reasonParams: { result: 'DENIED' } })
  await second.link.disconnect()
  refusing.stop()
})

it('fails when no vehicle is heard, or the stream cannot be opened', async () => {
  const [silent] = MemoryStream.pair()
  const { link } = linkTo(silent)
  expect(await link.connect({ kind: 'udp', port: 14_550 }))
    .toEqual({ kind: 'failed', target: { kind: 'udp', port: 14_550 }, error: 'No vehicle was heard' })
  const broken = new VehicleLink(() => Promise.reject(new Error('port in use')), {
    state: () => undefined, vehicle: () => undefined, message: () => undefined,
  })
  expect(await broken.connect({ kind: 'tcp', host: 'x', port: 1 })).toMatchObject({ kind: 'failed', error: 'port in use' })
})

it('asks the vehicle for its banner on connecting, so the firmware it said at boot is heard again', async () => {
  const vehicle = fakeVehicle()
  const { link, heard } = linkTo(vehicle.stream)
  await link.connect({ kind: 'sim' })
  await pause(100)
  expect(heard.messages.map(m => m.text)).toContain('ArduCopter V4.6.0 (abcdef01)')
  await link.disconnect()
  vehicle.stop()
})
