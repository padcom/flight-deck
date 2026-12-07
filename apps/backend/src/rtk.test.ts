// The RTK corrections: the RTCM messages found in a stream, cut for the vehicle, and their sources.
import type { RtkState } from '@flight-deck/contract'
import { type GpsRtcmData, MemoryStream } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { unknownState } from './firmware.testdata'
import { ggaOf, ntripAnswer, ntripRequest } from './ntrip'
import { ToolPorts } from './ports'
import { Rtk } from './rtk'
import { ubx } from './ubx'
import { RtcmSplitter, crc24q, rtcmKind, rtcmParts, satellitesOf } from './rtcm'
import { septentrioSetup, unicoreSetup } from './textBases'

/**
 * A message.
 *
 * @param kind its number
 * @param length its bytes
 * @returns the frame
 */
function frame(kind: number, length = 19): Uint8Array {
  const body = Uint8Array.from({ length }, (_, i) => [kind >> 4, (kind & 15) << 4][i] ?? i & 255)
  const head = Uint8Array.of(0xD3, length >> 8, length & 255, ...body)
  const crc = crc24q(head)

  return Uint8Array.of(...head, crc >> 16, (crc >> 8) & 255, crc & 255)
}

it('computes the CRC of a known message', () => {
  // The example of the RTCM 3 standard's 1005.
  const hex = 'D300133ED7D30202980EDEEF34B4BD62AC0941986F33360B98'
  const bytes = Uint8Array.from(Buffer.from(hex, 'hex'))
  expect(new RtcmSplitter().push(bytes)).toEqual([bytes])
  expect(rtcmKind(bytes)).toBe(1005)
})

it('finds messages among other bytes, whole or in pieces, and drops damaged ones', () => {
  const [a, b] = [frame(1077, 300), frame(1005)]
  const damaged = b.slice()
  damaged[10]! ^= 1
  const all = Uint8Array.of(1, 2, 0xD3, ...a, ...damaged, 36, 71, ...b)
  expect(new RtcmSplitter().push(all)).toEqual([a, b])
  const splitter = new RtcmSplitter()
  expect([...all].flatMap(byte => splitter.push(Uint8Array.of(byte)))).toEqual([a, b])
})

it('cuts a message so that the vehicle knows its end', () => {
  const cut = (length: number) => rtcmParts(new Uint8Array(length), 3).map(p => [p.flags, p.len])
  expect(cut(180)).toEqual([[24, 180]])
  expect(cut(200)).toEqual([[25, 180], [27, 20]])
  expect(cut(360)).toEqual([[25, 180], [27, 180], [29, 0]])
  expect(cut(720)).toHaveLength(4)
  expect(cut(721)).toEqual([])
})

const CASTER = {
  kind: 'ntrip', host: 'caster', port: 2101, mount: 'BASE', user: 'me', password: 'secret', sendPosition: false,
} as const

it('asks a caster, and understands its answers', () => {
  expect(ntripRequest(CASTER)).toBe('GET /BASE HTTP/1.0\r\nUser-Agent: NTRIP GroundStation\r\nAccept: */*\r\n'
    + `Authorization: Basic ${Buffer.from('me:secret').toString('base64')}\r\n\r\n`)
  expect(ntripRequest({ ...CASTER, mount: 'A\r\nX: 1', user: '' })).not.toContain('\r\nX')
  expect(['ICY 200 OK', 'HTTP/1.1 200 OK', 'HTTP/1.0 401 Unauthorized', 'SOURCETABLE 200 OK', 'what'].map(l => ntripAnswer(l)))
    .toEqual(['ok', 'ok', 'rtk.reason.password', 'rtk.reason.mount', 'rtk.reason.caster'])
})

it('says where the vehicle is', () => {
  const gga = ggaOf({ lat: 52.5, lon: -0.999_999_99, alt: 100 }, new Date('2026-12-06T10:20:30Z'))
  expect(gga).toMatch(/^\$GPGGA,102030\.00,5230\.0000,N,00100\.0000,W,1,10,1\.0,100\.0,M,0\.0,M,,\*[0-9A-F]{2}\r\n$/u)
})

/**
 * Corrections over streams the test holds.
 *
 * @returns them, the far ends of the streams opened, what the vehicle was sent, and the states told
 */
function rig() {
  const ends: MemoryStream[] = []
  const sent: GpsRtcmData[] = []
  const states: RtkState[] = []
  const open = (): Promise<MemoryStream> => {
    const [near, far] = MemoryStream.pair()
    ends.push(far)

    return Promise.resolve(near)
  }
  const rtk = new Rtk({
    ports: new ToolPorts({ link: () => ({ kind: 'disconnected' }), busy: () => false, open }),
    connect: open, udp: open, vehicle: () => unknownState(), tell: state => states.push(state),
    send: message => {
      sent.push(message)

      return Promise.resolve()
    },
    wait: { retry: 5, tell: 1000, gga: 1000 },
  })

  return { rtk, ends, sent, states }
}

it('sends a base station\'s messages on, opens it again when it ends, and stops', async () => {
  const { rtk, ends, sent } = rig()
  expect(rtk.start({ kind: 'serial', path: 'A', baud: 1 })).toEqual({ ok: true })
  expect(rtk.start({ kind: 'serial', path: 'A', baud: 1 })).toMatchObject({ ok: false })
  await vi.waitFor(() => expect(ends).toHaveLength(1))
  await ends[0]!.write(frame(1005))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(rtk.state()).toMatchObject({ phase: 'on', bytes: 25, messages: { 1005: 1 } })
  expect(rtk.recorded()).toEqual(frame(1005))
  ends[0]!.close()
  await vi.waitFor(() => expect(ends).toHaveLength(2))
  expect(rtk.stop()).toEqual({ ok: true })
  expect(rtk.state().phase).toBe('off')
})

it('takes a caster\'s stream once it says yes', async () => {
  const { rtk, ends, sent } = rig()
  rtk.start(CASTER)
  await vi.waitFor(() => expect(ends).toHaveLength(1))
  await ends[0]!.write(Uint8Array.of(...new TextEncoder().encode('ICY 200 OK\r\n\r\n'), ...frame(1077, 400)))
  await vi.waitFor(() => expect(sent).toHaveLength(3))
  expect(rtk.state().phase).toBe('on')
  rtk.stop()
})

it('does not ask a caster again that says no', async () => {
  const { rtk, ends } = rig()
  rtk.start(CASTER)
  await vi.waitFor(() => expect(ends).toHaveLength(1))
  await ends[0]!.write(new TextEncoder().encode('HTTP/1.0 401 Unauthorized\r\n'))
  await vi.waitFor(() => expect(rtk.state()).toMatchObject({ phase: 'failed', reasonKey: 'rtk.reason.password' }))
  expect(rtk.start(CASTER)).toEqual({ ok: true })
  rtk.stop()
})

it('makes a u-blox GPS a base, shows how that goes, and gives up on one that can\'t be', async () => {
  const { rtk, ends } = rig()
  rtk.start({ kind: 'serial', path: 'A', baud: 1, base: { kind: 'survey', seconds: 60, accuracy: 2 } })
  await vi.waitFor(() => expect(rtk.state().phase).toBe('on'), 3000)
  const svin = new Uint8Array(40)
  svin[8] = 12
  await ends[0]!.write(ubx([0x01, 0x3B], svin))
  await vi.waitFor(() => expect(rtk.state().survey).toMatchObject({ seconds: 12, valid: false }))
  await ends[0]!.write(ubx([0x05, 0x00], [0x06, 0x71]))
  await vi.waitFor(() => expect(rtk.state()).toMatchObject({ phase: 'failed', reasonKey: 'rtk.reason.noBase' }))
})

it('counts the satellites of a message about them', () => {
  // All bits of the mask but the first and the last byte of it are those of the counting bytes.
  const about = frame(1077, 60)
  about.fill(0, 12, 21)
  about[14] = 0b1010_0000
  expect([satellitesOf(about), satellitesOf(frame(1005))]).toEqual([2, undefined])
})

it('makes other receivers bases', () => {
  const fixed = { kind: 'fixed', lat: 52.5, lon: 21, alt: 100 } as const
  expect(septentrioSetup(fixed).slice(0, 2)).toEqual([
    'setStaticPosGeodetic,Geodetic1,52.500000000,21.000000000,100.0000,WGS84', 'setPVTMode,Static,All,Geodetic1',
  ])
  expect(septentrioSetup({ kind: 'survey', seconds: 60, accuracy: 2 })[0]).toBe('setPVTMode,Static,All,Auto')
  expect(unicoreSetup({ kind: 'survey', seconds: 60, accuracy: 2 })[0]).toBe('mode base time 60 2 2.5')
  expect(unicoreSetup(fixed).slice(0, 2)).toEqual(['mode base 52.500000000 21.000000000 100.0000', 'rtcm1006 1'])
})

it('gives a u-blox the speed of the port, whichever it has', async () => {
  const { rtk, ends } = rig()
  const base = { kind: 'survey', seconds: 60, accuracy: 2 } as const
  rtk.start({ kind: 'serial', path: 'A', baud: 115_200, base, setSpeed: true })
  await vi.waitFor(() => expect(ends).toHaveLength(6), { timeout: 3000 })
  expect([...(await ends[0]!.read())!.subarray(0, 4)]).toEqual([0x55, 0x55, 0xB5, 0x62])
  rtk.stop()
})
