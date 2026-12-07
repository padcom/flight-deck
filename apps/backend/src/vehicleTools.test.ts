// The antenna tracker and the WiFi bridge, against simulated vehicles.
import type { TrackerSetup, TrackerState } from '@flight-deck/contract'
import {
  CommandAck, CommandLong, MavCmd, MavLinkConnection, type MavLinkData, MavLinkProtocolV2, MavParamType, MemoryStream,
  ParamRequestList, ParamSet, ParamValue,
} from '@flight-deck/mavlink'
import { ParamEncoding, TypedParamValue, decodeParam, encodeParam } from '@flight-deck/vehicle'
import { expect, it, vi } from 'vitest'
import { Esp, packed, unpacked } from './esp'
import { unknownState } from './firmware.testdata'
import { ToolPorts } from './ports'
import { chunksOf } from './tap'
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
  const tracker = new Tracker(ports, () => ({ ...unknownState(), home: at, position }), () => undefined, { every: 5, settle: 5 })
  expect(await tracker.start({ ...SETUP, pan: { ...AXIS, pulses: 4000 } })).toMatchObject({ reasonKey: 'tracker.reason.setup' })
  expect(await tracker.start(SETUP)).toEqual({ ok: true })
  expect(await tracker.start(SETUP)).toMatchObject({ ok: false })
  expect(new TextDecoder().decode((await ends[0]!.read())!)).toContain('!!!PAN:1750,TLT:1500')
  expect(tracker.stop()).toEqual({ ok: true })
})

it('finds where the radio hears the vehicle best', async () => {
  const [near, far] = MemoryStream.pair()
  const ports = { open: () => Promise.resolve({ ok: true as const, stream: near, release: () => near.close() }) }
  const at = { lat: 0, lon: 0, alt: 0, at: 0 }
  const position = { lat: 1, lon: 0, altRel: 0, altMsl: 0, vn: 0, ve: 0, vd: 0, heading: 0, at: 0 }
  let pulse = 0
  const said: TrackerState[] = []
  // (loudest where the pan's pulse is 1600: 36° from the middle)
  const vehicle = () => ({
    ...unknownState(), home: at, position, values: { radioRssi: 200 - Math.abs(pulse - 1600), radioNoise: 50 },
  })
  const tracker = new Tracker(ports, vehicle as never, state => said.push(state), { every: 1, settle: 15 })
  expect(tracker.find()).toMatchObject({ reasonKey: 'tracker.reason.off' })
  await tracker.start(SETUP)

  void (async () => {
    for await (const bytes of chunksOf(far)) {
      pulse = Number(new TextDecoder().decode(bytes).slice(7, 11))
    }
  })()
  expect(tracker.find()).toEqual({ ok: true })
  await vi.waitFor(() => expect(said.at(-1)).toMatchObject({ finding: false }), 10_000)
  expect(Math.abs(said.at(-1)!.found! + 36)).toBeLessThanOrEqual(2)
  tracker.stop()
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
