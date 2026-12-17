// The firmware requests against a simulated vehicle on a serial port, whose port gives a simulated bootloader once it reboots.
import { deflateSync, gzipSync } from 'node:zlib'
import type { Events, FirmwareState, Requests } from '@flight-deck/contract'
import { Boot, type FirmwareBuild, SimBootloader } from '@flight-deck/firmware'
import { type Client, createClient, portPair } from '@flight-deck/ipc'
import { CommandLong, Heartbeat, MavCmd, MavLinkConnection, MemoryStream } from '@flight-deck/mavlink'
import { SimulatedAutopilot } from '@flight-deck/sim'
import { SerialPortMock } from 'serialport'
import { expect, it } from 'vitest'
import { startBackend } from './backend'
import { Firmware, type FirmwareLink, type FirmwareParts } from './firmware'
import { unknownState } from './firmware.testdata'

const PORT = { path: '/dev/cu.usbmodem1', vendorId: '1209', productId: '5741' }
const IMAGE = Uint8Array.from({ length: 1000 }, (_, i) => i * 3)
const URL = 'https://firmware/copter.apj'

/**
 * A firmware file.
 *
 * @param board the board it is for
 * @returns its text
 */
function apj(board = 140): string {
  const image = Buffer.from(deflateSync(IMAGE)).toString('base64')

  return JSON.stringify({ magic: 'APJFWv1', board_id: board, image, image_size: IMAGE.length })
}

/** A flasher without a link, the board's bootloader, and what was told. */
interface Rig {
  firmware: Firmware
  boots: SimBootloader[]
  told: FirmwareState[]
  link: { -readonly [K in keyof FirmwareLink]: FirmwareLink[K] }
  ports: { value: FirmwareParts['ports'] extends () => Promise<infer P> ? P : never }
  opened: string[]
  /** Set up as each bootloader is made. */
  make: { value: (boot: SimBootloader) => void }
  /** The ports of a running ArduPilot, which answer no bootloader: the commands each was sent ([command, param1]). */
  running: Map<string, number[][]>
}

/** The build for the rig's board. */
const BUILD: FirmwareBuild = {
  platform: 'CubeOrange', boardId: 140, usb: ['1209:5741'], vehicle: 'Copter', channel: 'stable', version: '4.6.3',
  official: true, url: URL,
}

/** What the rig's server has. */
const BUILDS: FirmwareBuild[] = [BUILD, { ...BUILD, platform: 'Another', boardId: 9, usb: [], url: 'another' }]

/** The link of a rig: none. */
const NO_LINK: FirmwareLink = {
  state: () => ({ kind: 'disconnected' }), vehicle: unknownState, messages: () => [], connection: () => null, params: () => null,
  disconnect: () => Promise.resolve({ kind: 'disconnected' }),
}

/**
 * A running ArduPilot at a port: it sends heartbeats unasked, and its commands are noted.
 *
 * @param stream its end of the port
 * @param heard where they are noted ([command, param1])
 */
function listen(stream: MemoryStream, heard: number[][]): void {
  const conn = new MavLinkConnection(stream)
  conn.on(({ message }) => heard.push(...message instanceof CommandLong ? [[message.command, message.param1]] : []))
  const beat = setInterval(async () => {
    try {
      await conn.send(new Heartbeat())
    } catch {
      clearInterval(beat)
    }
  }, 2)
  conn.onClose(() => {
    clearInterval(beat)

    return Promise.resolve()
  })
  void conn.run()
}

/**
 * A flasher whose ports open bootloaders of board 140.
 *
 * @returns the rig
 */
function rig(): Rig {
  const [boots, told, opened]: [SimBootloader[], FirmwareState[], string[]] = [[], [], []]
  const ports: Rig['ports'] = { value: [PORT] }
  const link = { ...NO_LINK }
  const make: Rig['make'] = { value: () => undefined }
  const running = new Map<string, number[][]>()
  const firmware = new Firmware({
    link, ports: () => Promise.resolve(ports.value), wait: { boardMs: 200, everyMs: 5, syncMs: 20 },
    tell: state => told.push(state),
    source: { builds: () => Promise.resolve(BUILDS), file: () => Promise.resolve(apj()) },
    open: path => {
      const [near, far] = MemoryStream.pair()
      opened.push(path)
      const heard = running.get(path)
      if (heard === undefined) {
        const boot = new SimBootloader(far, { revision: 5, boardId: 140, boardRevision: 0, flashSize: 2048 })
        boots.push(boot)
        make.value(boot)
      } else {
        listen(far, heard)
      }

      return Promise.resolve(near)
    },
  })

  return { firmware, boots, told, link, ports, opened, make, running }
}

/**
 * Waits for a writing to end.
 *
 * @param r the rig
 * @returns where it ended
 */
async function ended(r: Rig): Promise<FirmwareState> {
  await expect.poll(() => r.firmware.busy()).toBe(false)

  return r.firmware.state()
}

it('writes a firmware to a board at the port given, and starts it', async () => {
  const r = rig()
  expect(await r.firmware.flash({ url: URL }, PORT.path)).toEqual({ ok: true })
  expect(await ended(r)).toMatchObject({ phase: 'done', erased: false })
  expect(r.boots[0]!.flash.subarray(0, 1000)).toEqual(IMAGE)
  expect(r.boots[0]!.rebooted).toBe(true)
  expect([...new Set(r.told.map(s => s.phase))]).toEqual(['download', 'wait', 'erase', 'write', 'verify', 'done'])
})

it('waits for a board to be plugged in, and asks nothing at the ports that were there and are no board\'s', async () => {
  const r = rig()
  const others = [{ path: '/dev/cu.Bluetooth-Incoming-Port' }, { path: '/dev/cu.radio', vendorId: '0403' }]
  r.ports.value = others
  await r.firmware.flash({ file: apj() }, null)
  await expect.poll(() => r.firmware.state().phase).toBe('wait')
  // eslint-disable-next-line require-atomic-updates -- nothing else sets it
  r.ports.value = [...others, { path: '/dev/cu.usbmodem2' }]
  expect(await ended(r)).toMatchObject({ phase: 'done' })
  expect(r.opened).toEqual(['/dev/cu.usbmodem2'])
})

it('asks a running ArduPilot plugged in already to restart in its bootloader, again until it answers, and writes', async () => {
  const r = rig()
  const heard: number[][] = []
  r.running.set(PORT.path, heard)
  await r.firmware.flash({ file: apj() }, null)
  // In MAVLink 1 and 2, and again while it does not answer (as a bootloader that missed its start on USB); then it is back,
  // in its bootloader, at the same port.
  await expect.poll(() => heard.length).toBeGreaterThanOrEqual(4)
  expect(new Set(heard.map(c => c.join()))).toEqual(new Set([`${MavCmd.PREFLIGHT_REBOOT_SHUTDOWN},3`]))
  r.running.delete(PORT.path)
  expect(await ended(r)).toMatchObject({ phase: 'done' })
  expect(r.boots[0]!.flash.subarray(0, 1000)).toEqual(IMAGE)
})

it('finds a board that was plugged in in its bootloader already', async () => {
  const r = rig()
  await r.firmware.flash({ file: apj() }, null)
  expect(await ended(r)).toMatchObject({ phase: 'done' })
  expect(r.opened).toEqual([PORT.path])
})

it('erases nothing on a board the firmware is not for, and starts what it has', async () => {
  const r = rig()
  await r.firmware.flash({ file: apj(9) }, PORT.path)
  expect(await ended(r)).toMatchObject({
    phase: 'failed', erased: false, reasonKey: 'firmware.reason.wrongBoard', reasonParams: { firmware: 9, board: 140 },
  })
  expect(r.boots[0]!.commands).not.toContain(Boot.CHIP_ERASE)
  await expect.poll(() => r.boots[0]!.rebooted).toBe(true)
})

it('does not start a firmware that is not as it was written, and says the board needs one', async () => {
  const r = rig()
  r.make.value = boot => {
    boot.breakAt = 3
  }
  await r.firmware.flash({ file: apj() }, PORT.path)
  expect(await ended(r)).toMatchObject({ phase: 'failed', erased: true, reasonKey: 'firmware.reason.mismatch' })
  expect(r.boots[0]!.commands).not.toContain(Boot.REBOOT)
})

it('gives up on a board that does not come, and touches nothing for a file that is no firmware', async () => {
  const r = rig()
  // A board that stays as it is (an armed ArduPilot refuses to restart).
  r.running.set(PORT.path, [])
  await r.firmware.flash({ file: apj() }, null)
  expect(await ended(r)).toMatchObject({ reasonKey: 'firmware.reason.noBoard', erased: false })
  const asked = r.opened.length
  await r.firmware.flash({ file: 'no' }, PORT.path)
  expect(await ended(r)).toMatchObject({ reasonKey: 'firmware.reason.notFirmware' })
  expect(r.opened).toHaveLength(asked)
})

it('can be stopped while it waits, not once it erases', async () => {
  const r = rig()
  expect(r.firmware.cancel()).toMatchObject({ reasonKey: 'firmware.reason.notRunning' })
  await r.firmware.flash({ file: apj() }, null)
  await expect.poll(() => r.firmware.state().phase).toBe('wait')
  expect(await r.firmware.flash({ file: apj() }, null)).toMatchObject({ reasonKey: 'firmware.reason.busy' })
  expect(r.firmware.cancel()).toEqual({ ok: true })
  expect(r.firmware.state().phase).toBe('idle')
  let late: unknown = null
  r.make.value = boot => {
    boot.refuses.add(Boot.CHIP_ERASE)
  }
  const tell = r.told.push.bind(r.told)
  r.told.push = (state: FirmwareState) => {
    late = state.phase === 'erase' ? r.firmware.cancel() : late

    return tell(state)
  }
  await r.firmware.flash({ file: apj() }, PORT.path)
  expect(await ended(r)).toMatchObject({ phase: 'failed', reasonKey: 'firmware.reason.refused' })
  expect(late).toMatchObject({ reasonKey: 'firmware.reason.tooLate' })
})

it('refuses a vehicle that is armed, is not on USB, or is behind a radio', async () => {
  const r = rig()
  r.link.state = () => ({ kind: 'connected', target: { kind: 'sim' }, system: 1 })
  expect(await r.firmware.flash({ file: apj() }, null)).toMatchObject({ reasonKey: 'firmware.reason.notUsb' })
  r.link.state = () => ({ kind: 'connected', target: { kind: 'serial', path: PORT.path, baud: 115_200 }, system: 1 })
  r.link.vehicle = () => unknownState(true)
  expect(await r.firmware.flash({ file: apj() }, null)).toMatchObject({ reasonKey: 'firmware.reason.armed' })
  r.link.vehicle = unknownState
  r.ports.value = [{ ...PORT, vendorId: '10C4' }]
  expect(await r.firmware.flash({ file: apj() }, null)).toMatchObject({ reasonKey: 'firmware.reason.adapter' })
})

it('does not reboot a vehicle whose board the firmware is not for', async () => {
  const r = rig()
  r.link.state = () => ({ kind: 'connected', target: { kind: 'serial', path: PORT.path, baud: 115_200 }, system: 1 })
  r.link.params = () => ({ boardId: () => Promise.resolve(9) })
  await r.firmware.flash({ file: apj() }, null)
  expect(await ended(r)).toMatchObject({ reasonKey: 'firmware.reason.wrongBoard', reasonParams: { firmware: 140, board: 9 } })
  expect(r.told.map(s => s.phase)).toEqual(['download', 'failed'])
})

/**
 * A simulated vehicle, and a connection that notes the commands sent on it.
 *
 * @returns them
 */
function vehicle(): { sim: SimulatedAutopilot, conn: MavLinkConnection, commands: number[][] } {
  const [near, far] = MemoryStream.pair()
  const sim = new SimulatedAutopilot(far)
  sim.start(20)
  const conn = new MavLinkConnection(near)
  void conn.run()
  const commands: number[][] = []
  const send = conn.send.bind(conn)
  conn.send = (message, ...rest) => {
    commands.push(...message instanceof CommandLong ? [[message.command, message.param1]] : [])

    return send(message, ...rest)
  }

  return { sim, conn, commands }
}

it('sends a connected vehicle to its bootloader, drops the link, and writes', async () => {
  const r = rig()
  const { sim, conn, commands } = vehicle()
  let dropped = 0
  r.link.state = () => ({ kind: 'connected', target: { kind: 'serial', path: PORT.path, baud: 115_200 }, system: 1 })
  r.link.connection = () => ({ conn, target: { system: 1, component: 1 } })

  r.link.disconnect = () => {
    dropped += 1

    return Promise.resolve({ kind: 'disconnected' })
  }
  await r.firmware.flash({ file: apj() }, null)
  expect(await ended(r)).toMatchObject({ phase: 'done' })
  expect(commands).toEqual([[MavCmd.PREFLIGHT_REBOOT_SHUTDOWN, 3]])
  expect([dropped, r.opened]).toEqual([1, [PORT.path]])
  sim.stop()
  await conn.close()
})

it('names the boards there are, the likely one first', async () => {
  const r = rig()
  expect(await r.firmware.catalog()).toEqual({
    ok: true, likely: ['CubeOrange'], sure: 'CubeOrange',
    boards: [{ platform: 'Another', vehicles: ['Copter'] }, { platform: 'CubeOrange', vehicles: ['Copter'] }],
  })
  r.link.params = () => ({ boardId: () => Promise.resolve(9) })
  expect(await r.firmware.catalog()).toMatchObject({ likely: ['Another'], sure: 'Another' })
  r.link.params = () => ({ boardId: () => Promise.resolve(140) })
  BUILDS.push({ ...BUILD, platform: 'CubeOrange-bdshot' })
  expect(await r.firmware.catalog()).toMatchObject({ likely: ['CubeOrange', 'CubeOrange-bdshot'], sure: null })
  r.link.messages = () => [{ system: 1, text: 'CubeOrange-bdshot 003A0024', severity: 6, at: 0 }]
  expect(await r.firmware.catalog()).toMatchObject({ sure: 'CubeOrange-bdshot' })
  BUILDS.pop()
  expect(await r.firmware.releases('CubeOrange', 'Copter')).toEqual([{
    channel: 'stable', version: '4.6.3', official: true, url: URL,
  }])
})

/**
 * A backend whose firmware server has an empty manifest, or fails.
 *
 * @param status what the server answers
 * @returns the UI's client
 */
function backend(status: number): Client<Requests, Events> {
  const [uiPort, backendPort] = portPair()
  const fetch = (): Promise<Response> => Promise.resolve(new Response(gzipSync('{"firmware":[]}'), { status }))
  startBackend(backendPort, { version: '0', platform: 'test', arch: 'test' }, {
    listPorts: () => Promise.resolve([]), firmware: { fetch }, serialPort: SerialPortMock,
    flasher: { wait: { boardMs: 500, everyMs: 5 } },
  })

  return createClient<Requests, Events>(uiPort)
}

it('makes no link while a firmware is written, and only fetches what the server lists', async () => {
  const client = backend(200)
  await client.request('firmware.flash', { firmware: { url: 'https://elsewhere/x.apj' }, port: null })
  await expect.poll(() => client.request('firmware.state')).toMatchObject({ phase: 'failed', reasonKey: 'firmware.reason.other' })
  await client.request('firmware.flash', { firmware: { file: apj() }, port: null })
  expect(await client.request('link.connect', { kind: 'sim' })).toMatchObject({ kind: 'failed' })
  expect(await client.request('firmware.cancel')).toEqual({ ok: true })
})

it('says when the server cannot be asked', async () => {
  expect(await backend(500).request('firmware.catalog')).toMatchObject({ ok: false, reasonKey: 'firmware.reason.server' })
})
