// The joystick, the antenna tracker and the WiFi bridge, against simulated vehicles.
import type { JoystickState, TrackerSetup } from '@flight-deck/contract'
import {
  CommandAck, CommandLong, MavCmd, MavLinkConnection, type MavLinkData, MavLinkProtocolV2, MavParamType, MemoryStream,
  ParamRequestList, ParamRequestRead, ParamSet, ParamValue, RcChannelsOverride,
} from '@flight-deck/mavlink'
import { ParamEncoding, TypedParamValue, decodeParam, encodeParam } from '@flight-deck/vehicle'
import { expect, it, vi } from 'vitest'
import { Esp, packed, unpacked } from './esp'
import { unknownState } from './firmware.testdata'
import { Joystick } from './joystick'
import { ToolPorts } from './ports'
import { Tracker, directionOf, trackerBytes, trackerStart } from './tracker'

/**
 * A link to a vehicle that answers.
 *
 * @param component the vehicle's component
 * @param answer what it answers a message with, and the id that sent it
 * @returns the link, the connection, and whether the vehicle is armed
 */
function linkTo(component: number, answer: (message: MavLinkData, from: number) => MavLinkData[]) {
  const [near, far] = MemoryStream.pair()
  const conn = new MavLinkConnection(near)
  const vehicle = new MavLinkConnection(far, { protocol: new MavLinkProtocolV2(1, component) })
  vehicle.on(({ message, packet }) => {
    if (message !== null) {
      answer(message, packet.header.sysid).forEach(m => void vehicle.send(m))
    }
  })
  void conn.run()
  void vehicle.run()
  const state = { armed: false }
  const link = {
    connection: () => ({ conn, target: { system: 1, component: 1 } }), vehicle: () => unknownState(state.armed),
  }

  return { link, conn, state }
}

/**
 * A vehicle to fly.
 *
 * @param params its parameters
 * @returns the joystick, the overrides the vehicle got (who sent them and channels 1 and 3), and its states
 */
function flown(params: Record<string, number> = { RC_OVERRIDE_TIME: 3, MAV_GCS_SYSID: 255 }) {
  const got: number[][] = []
  const states: JoystickState[] = []
  const rig = linkTo(1, (message, from) => {
    if (message instanceof RcChannelsOverride) {
      got.push([from, message.chan1Raw, message.chan3Raw])
    }
    const known = message instanceof ParamRequestRead ? params[message.paramId] : undefined
    const { paramId } = message as ParamRequestRead

    return known === undefined
      ? []
      : [Object.assign(new ParamValue(), { paramId, paramValue: known, paramType: MavParamType.REAL32, paramCount: 1 })]
  })

  return { ...rig, joystick: new Joystick(rig.link, s => states.push(s)), got, states }
}

it('flies with the sticks, from the id the vehicle listens to, and gives it back', async () => {
  const { joystick, got, states } = flown()
  expect(joystick.sticks([1500])).toMatchObject({ ok: false })
  expect(await joystick.start()).toEqual({ ok: true })
  expect(joystick.sticks([1600, -1, 1200])).toEqual({ ok: true })
  await vi.waitFor(() => expect(got).toContainEqual([255, 1600, 1200]))
  expect(joystick.sticks([9000])).toMatchObject({ ok: false })
  expect(await joystick.stop()).toEqual({ ok: true })
  await vi.waitFor(() => expect(got.at(-1)).toEqual([255, 0, 0]))
  expect(states).toEqual([{ on: true }, { on: false }])
})

it('gives the vehicle back when the sticks stop coming, and says so', async () => {
  const { joystick, got, states } = flown()
  await joystick.start()
  joystick.sticks([1600])
  await vi.waitFor(() => expect(states.at(-1)).toEqual({ on: false, reasonKey: 'joystick.reason.silent' }))
  expect(got.at(-1)).toEqual([255, 0, 0])
})

it('takes the id only on the ground, and flies no vehicle that would never let go', async () => {
  const { joystick, state, conn } = flown()
  state.armed = true
  expect(await joystick.start()).toEqual({ ok: false, reasonKey: 'joystick.reason.armed' })
  expect(conn.protocol.sysid).toBe(254)
  state.armed = false
  await joystick.start()
  await joystick.stop()
  state.armed = true
  expect(await joystick.start()).toEqual({ ok: true })
  await joystick.stop()
  const forever = flown({ RC_OVERRIDE_TIME: -1, SYSID_MYGCS: 255 })
  expect(await forever.joystick.start()).toMatchObject({ reasonKey: 'joystick.reason.overrideTime' })
})

it('flies no vehicle that does not say what it needs', async () => {
  const { joystick } = flown({})
  expect(await joystick.start()).toEqual({ ok: false, reasonKey: 'joystick.reason.unknown' })
}, 15_000)

const AXIS = { range: 180, pulses: 1000, centre: 1500, trim: 0, reverse: false, speed: 100, accel: 5 }
const SETUP: TrackerSetup = { path: 'A', baud: 57_600, kind: 'ardutracker', pan: { ...AXIS, range: 360 }, tilt: AXIS }

it('knows where the vehicle is seen from home', () => {
  const home = { lat: 0, lon: 0 }
  const round = (d: { pan: number, tilt: number }): number[] => [Math.round(d.pan), Math.round(d.tilt)]
  expect(round(directionOf(home, { lat: 0, lon: 0.001, altRel: 111.2 }))).toEqual([90, 45])
  expect(round(directionOf(home, { lat: -0.001, lon: 0, altRel: 0 }))).toEqual([180, 0])
})

it('turns each kind of tracker', () => {
  const text = (setup: TrackerSetup, pan: number, tilt: number): string => (
    new TextDecoder().decode(trackerBytes(setup, { pan, tilt }))
  )
  expect(text(SETUP, 90, 45)).toBe('!!!PAN:1750,TLT:1750\n')
  expect(text(SETUP, 270, 0)).toBe('!!!PAN:1250,TLT:1500\n')
  expect(text({ ...SETUP, pan: { ...AXIS, reverse: true, trim: 10 } }, 190, 0)).toBe('!!!PAN:2000,TLT:1500\n')
  expect(text({ ...SETUP, kind: 'degrees' }, 271.55, -5)).toBe('!!!PAN:2715,TLT:-0050\n')
  const maestro: TrackerSetup = { ...SETUP, kind: 'maestro' }
  expect([...trackerBytes(maestro, { pan: 0, tilt: 0 })]).toEqual([0x84, 1, 112, 46, 0x84, 0, 112, 46])
  expect(trackerStart(maestro)).toHaveLength(16)
  expect(trackerStart(SETUP)).toHaveLength(0)
})

it('follows the vehicle, and refuses numbers that could break a servo', async () => {
  const ends: MemoryStream[] = []
  const ports = new ToolPorts({
    link: () => ({ kind: 'disconnected' }), busy: () => false,
    open: () => {
      const [near, far] = MemoryStream.pair()
      ends.push(far)

      return Promise.resolve(near)
    },
  })
  const at = { lat: 0, lon: 0, alt: 0, at: 0 }
  const position = { lat: 0, lon: 0.001, altRel: 0, altMsl: 0, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 }
  const tracker = new Tracker(ports, () => ({ ...unknownState(), home: at, position }), () => undefined, 5)
  expect(await tracker.start({ ...SETUP, pan: { ...AXIS, pulses: 4000 } })).toMatchObject({ reasonKey: 'tracker.reason.setup' })
  expect(await tracker.start(SETUP)).toEqual({ ok: true })
  expect(await tracker.start(SETUP)).toMatchObject({ ok: false })
  expect(new TextDecoder().decode((await ends[0]!.read())!)).toContain('!!!PAN:1750,TLT:1500')
  expect(tracker.stop()).toEqual({ ok: true })
})

it('packs the bridge\'s texts', () => {
  expect(packed('ABCD', 0)).toBe(0x44_43_42_41)
  expect(unpacked([packed('Drone', 0), packed('Drone', 1), 0, 0])).toBe('Drone')
})

const TEXTS = { WIFI_SSID: 'Drone', WIFI_PASSWORD: 'ardupilot', WIFI_SSIDSTA: '', WIFI_PWDSTA: '' }
const BRIDGE: Record<string, number> = Object.fromEntries([
  ...Object.entries(TEXTS).flatMap(([name, text]) => (
    [0, 1, 2, 3].map(i => [`${name}${i + 1}`, packed(text, i)] as const))),
  ['WIFI_CHANNEL', 11],
  ['UART_BAUDRATE', 921_600],
  ['WIFI_MODE', 0],
])

/**
 * A bridge.
 *
 * @param there whether there is one
 * @returns it, its parameters, and the commands it got
 */
function bridge(there = true) {
  const params = { ...BRIDGE }
  const commands: number[][] = []
  const value = (name: string): ParamValue => Object.assign(new ParamValue(), {
    paramId: name, paramType: MavParamType.UINT32, paramCount: Object.keys(params).length,
    paramIndex: Object.keys(params).indexOf(name),
    paramValue: encodeParam(TypedParamValue.int(params[name]!, MavParamType.UINT32), ParamEncoding.Bytewise),
  })
  const answers: [typeof ParamRequestList | typeof ParamSet | typeof CommandLong, (m: never) => MavLinkData[]][] = [
    [ParamRequestList, () => Object.keys(params).map(name => value(name))],
    [ParamSet, (m: ParamSet) => {
      params[m.paramId] = decodeParam(m.paramValue, m.paramType, ParamEncoding.Bytewise).value

      return [value(m.paramId)]
    }],
    [CommandLong, (m: CommandLong) => {
      commands.push([m.command, m.param1, m.param2])

      return [Object.assign(new CommandAck(), { command: m.command, result: 0 })]
    }],
  ]
  const rig = linkTo(240, message => {
    const found = there ? answers.find(([kind]) => message instanceof kind) : undefined

    return found === undefined ? [] : found[1](message as never)
  })

  return { ...rig, esp: new Esp(rig.link, { timeoutMs: 50, quietMs: 50, retries: 0 }), params, commands }
}

it('reads the bridge\'s settings, writes those that differ, and restarts it', async () => {
  const { esp, params, commands, state } = bridge()
  const read = await esp.load()
  const settings = {
    ssid: 'Drone', password: 'ardupilot', channel: 11, baud: 921_600, mode: 0, stationSsid: '', stationPassword: '',
  }
  expect(read).toEqual({ ok: true, settings })
  state.armed = true
  expect(await esp.save(settings)).toEqual({ ok: false, reasonKey: 'esp.reason.armed' })
  state.armed = false
  expect(await esp.save({ ...settings, password: 'short' })).toEqual({ ok: false, reasonKey: 'esp.reason.settings' })
  expect(await esp.save({ ...settings, ssid: 'Quadcopter', channel: 6 })).toEqual({ ok: true })
  expect(unpacked([1, 2, 3, 4].map(i => params[`WIFI_SSID${i}`]!))).toBe('Quadcopter')
  expect(params.WIFI_CHANNEL).toBe(6)
  expect(commands).toEqual([[MavCmd.PREFLIGHT_STORAGE, 1, 0], [MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, 0, 1]])
})

it('says when there is no bridge, and writes nothing then', async () => {
  const { esp, commands } = bridge(false)
  expect(await esp.load()).toEqual({ ok: false, reasonKey: 'esp.reason.none' })
  expect(await esp.save({
    ssid: 'A', password: '12345678', channel: 1, baud: 1, mode: 0, stationSsid: '', stationPassword: '',
  })).toEqual({ ok: false, reasonKey: 'esp.reason.none' })
  expect(commands).toEqual([])
})
