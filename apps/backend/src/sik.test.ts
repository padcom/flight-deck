// The SiK radios' setup against two simulated radios.
import { MemoryStream, chunks } from '@flight-deck/mavlink'
import { expect, it } from 'vitest'
import { unknownState } from './firmware.testdata'
import { ToolPorts } from './ports'
import { Sik, signalOf } from './sik'
import { settingsOf, withRanges } from './sikSettings'

const WAITS = { guard: 5, quiet: 20, remoteQuiet: 25, limit: 60 }
const PORT = { path: '/dev/radio', baud: 57_600 }

/** A radio's settings as simulated: those in use, and those it keeps. */
interface Simulated { used: Record<string, number>, kept: Record<string, number> }

const NAMES: Record<string, string> = { 0: 'FORMAT', 1: 'SERIAL_SPEED', 3: 'NETID' }

/**
 * A radio with the settings a radio comes with.
 *
 * @returns the radio
 */
const fresh = (): Simulated => ({ used: { 0: 25, 1: 57, 3: 25 }, kept: { 0: 25, 1: 57, 3: 25 } })

/**
 * Sets one of a radio's settings.
 *
 * @param radio the radio
 * @param id the setting's number
 * @param value its value
 * @returns the answer
 */
function set(radio: Simulated, id: string, value: number): string {
  if (value > 500) {
    return 'ERROR'
  }
  radio.used[id] = value

  return 'OK'
}

/**
 * What a radio answers.
 *
 * @param radio the radio
 * @param verb the command, without AT or RT
 * @returns the answer
 */
function answer(radio: Simulated, verb: string): string {
  const pair = verb.slice(1).split('=')
  const acts: Record<string, () => string> = {
    'I': () => 'SiK 2.2 on HM-TRP',
    'I5': () => Object.entries(radio.used).map(([n, v]) => `S${n}:${NAMES[n]}=${v}`).join('\r\n'),
    'I7': () => 'L/R RSSI: 200/190',
    '&R': () => 'OK',
    '&F': () => {
      radio.used = { 0: 25, 1: 57, 3: 25 }

      return 'OK'
    },
    '&W': () => {
      radio.kept = { ...radio.used }

      return 'OK'
    },
    'Z': () => {
      radio.used = { ...radio.kept }

      return ''
    },
  }

  return pair.length === 2 ? set(radio, pair[0]!, Number(pair[1])) : acts[verb]?.() ?? ''
}

/** How the radios are: whether the far one is in reach, whether the vehicle is armed, whether a radio is there at all. */
interface Rig { far?: boolean, armed?: boolean, radio?: boolean }

/**
 * Two radios at a port, and their setup.
 *
 * @param options how they are
 * @returns the setup, the radios, and the commands they were told
 */
function rig(options: Rig = {}) {
  const how = { far: true, armed: false, radio: true, ...options }
  const radios = { AT: fresh(), RT: fresh() }
  const told: string[] = []
  const reply = (line: string): string => {
    const kind = line.slice(0, 2) as 'AT' | 'RT'
    told.push(line)

    return `${line}\r\n${kind === 'RT' && !how.far ? '' : answer(radios[kind], line.slice(2))}\r\n`
  }
  const radioAt = async (end: MemoryStream): Promise<void> => {
    for await (const bytes of chunks(end)) {
      const lines = new TextDecoder().decode(bytes).split('\r\n').filter(l => how.radio && /^[AR]T/u.test(l))
      await end.write(new TextEncoder().encode(lines.map(l => reply(l)).join('')))
    }
  }
  const open = (): Promise<MemoryStream> => {
    const [near, end] = MemoryStream.pair()
    void radioAt(end)

    return Promise.resolve(near)
  }
  const ports = new ToolPorts({ link: () => ({ kind: 'disconnected' }), busy: () => false, open })

  return { sik: new Sik(ports, () => unknownState(how.armed), WAITS), radios, told }
}

it('reads both radios', async () => {
  const { sik, told } = rig()
  const result = await sik.load(PORT)
  const settings = [
    { id: 0, name: 'FORMAT', value: 25 }, { id: 1, name: 'SERIAL_SPEED', value: 57 }, { id: 3, name: 'NETID', value: 25 },
  ]
  const side = { version: 'SiK 2.2 on HM-TRP', settings }
  expect(result).toEqual({ ok: true, local: side, remote: side, signal: 'L/R RSSI: 200/190' })
  expect(told.at(-1)).toBe('ATO')
})

it('reads the radio here when the other is out of reach, and says when there is none', async () => {
  expect(await rig({ far: false }).sik.load(PORT)).toMatchObject({ ok: true, remote: null })
  expect(await rig({ radio: false }).sik.load(PORT)).toEqual({ ok: false, reasonKey: 'sik.reason.noRadio' })
})

it('writes the far radio first and keeps both', async () => {
  const { sik, radios, told } = rig()
  expect(await sik.save({ ...PORT, local: { 3: 77 }, remote: { 3: 77 } })).toEqual({ ok: true })
  expect([radios.AT.kept[3], radios.RT.kept[3]]).toEqual([77, 77])
  expect(told.filter(c => /=|W|Z/u.test(c))).toEqual(['RTS3=77', 'ATS3=77', 'RT&W', 'RTZ', 'AT&W', 'ATZ'])
})

it('changes nothing when a radio refuses a setting or is out of reach', async () => {
  const { sik, radios } = rig()
  expect(await sik.save({ ...PORT, local: { 3: 501 }, remote: { 3: 77 } }))
    .toEqual({ ok: false, reasonKey: 'sik.reason.refused', reasonParams: { command: 'ATS3=501' } })
  expect(radios).toEqual({ AT: fresh(), RT: fresh() })
  const alone = rig({ far: false })
  expect(await alone.sik.save({ ...PORT, local: { 3: 77 }, remote: { 3: 77 } })).toMatchObject({ ok: false })
  expect(alone.radios.AT).toEqual(fresh())
})

it('gives the factory settings', async () => {
  const { sik, radios } = rig()
  radios.AT.kept[3] = 9
  radios.RT.kept[3] = 9
  expect(await sik.reset({ ...PORT, remote: false })).toEqual({ ok: true })
  expect([radios.AT.kept[3], radios.RT.kept[3]]).toEqual([25, 9])
})

it('changes no radio while the vehicle is armed', async () => {
  const { sik, told } = rig({ armed: true })
  expect(await sik.reset({ ...PORT, remote: true })).toEqual({ ok: false, reasonKey: 'sik.reason.armed' })
  expect(told).toEqual([])
})

it('opens no port that the link has, that another tool has, or while a firmware is written', async () => {
  const state = { busy: false, target: 'A' }
  const ports = new ToolPorts({
    link: () => ({ kind: 'connected', system: 1, target: { kind: 'serial', path: state.target, baud: 1 } }),
    busy: () => state.busy,
    open: () => Promise.resolve(MemoryStream.pair()[0]),
  })
  expect(await ports.open({ path: 'A', baud: 1 })).toMatchObject({ reasonKey: 'ports.reason.inUse' })
  expect(await ports.open({ path: '', baud: 1 })).toMatchObject({ reasonKey: 'ports.reason.none' })
  const first = await ports.open({ path: 'B', baud: 1 })
  expect(await ports.open({ path: 'B', baud: 1 })).toMatchObject({ reasonKey: 'ports.reason.inUse' })
  expect(first.ok).toBe(true)

  if (first.ok) {
    first.release()
  }
  expect((await ports.open({ path: 'B', baud: 1 })).ok).toBe(true)
  state.busy = true
  expect(await ports.open({ path: 'C', baud: 1 })).toMatchObject({ reasonKey: 'firmware.reason.busy' })
})

it('reads how well the radios hear', () => {
  expect(signalOf('L/R RSSI: 200/190  L/R noise: 50/52 pkts: 9')).toEqual([200, 190, 50, 52])
  expect(signalOf('ERROR')).toBeUndefined()
})

it('reads what the settings of a radio can be', () => {
  const said = settingsOf([
    '[1] S1:SERIAL_SPEED(L)[1..460]=57{1200,57600,460800,}',
    'S2:AIR_SPEED(L)[12..500]=64{12,64}',
    'S5:RESERVED=0',
    'S6:MAVLINK(N)[0..2]=1{RawData,Mavlink,LowLatency,}',
    'R0:TARGET_RSSI(N)[50..255]=255',
    'S16:GPI1_1R/CIN(N)[0..1]=0{Off,On}',
    'S22:Rate/FreqBand(N)[0..3]=0{a,b}',
    'nonsense',
  ].join('\n'))
  expect(said.map(({ id }) => id)).toEqual([1, 2, 6, 'R0', 16, 22])
  expect(said[0]!.choices!.map(({ value }) => value)).toEqual([1, 57, 460])
  expect(said[1]!.choices!.map(({ value }) => value)).toEqual([12, 64])
  expect(said[2]!.choices![2]).toEqual({ value: 2, label: 'LowLatency' })
  expect(said[3]).toEqual({ id: 'R0', name: 'TARGET_RSSI', value: 255, range: [50, 255] })
  expect(withRanges([{ id: 6, name: 'MAVLINK', value: 2 }, { id: 9, name: 'X', value: 1 }], said)).toEqual([
    { ...said[2], value: 2 }, { id: 9, name: 'X', value: 1 },
  ])
})

it('keeps the RC output of a radio for when it hears nothing', async () => {
  const { sik, told } = rig()
  expect(await sik.failsafe({ ...PORT, remote: true })).toEqual({ ok: true })
  expect(told.slice(-3)).toEqual(['RT&R', 'RT&W', 'RTZ'])
})
