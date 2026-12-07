// A u-blox GPS as a base.
import { expect, it } from 'vitest'
import { basePlace } from './rtcm'
import { UbxSplitter, baseSetup, refusesBase, surveyOf, ubx } from './ubx'

it('frames a message as u-blox does', () => {
  // MON-VER's poll, as u-blox's documents have it.
  expect([...ubx([0x0A, 0x04], [])]).toEqual([0xB5, 0x62, 0x0A, 0x04, 0, 0, 0x0E, 0x34])
})

it('sets up a survey, or a place to a hundredth of a unit', () => {
  const modes = (base: Parameters<typeof baseSetup>[0]) => baseSetup(base, 115_200)
    .flatMap(message => new UbxSplitter().push(message)).filter(({ kind }) => kind === 0x06_71).map(({ payload }) => (
      new DataView(payload.buffer, payload.byteOffset)))
  const [off, survey] = modes({ kind: 'survey', seconds: 60, accuracy: 2.5 })
  expect([off!.getUint16(2, true), survey!.byteLength]).toEqual([0, 40])
  expect([survey!.getUint16(2, true), survey!.getUint32(24, true), survey!.getUint32(28, true)]).toEqual([1, 60, 25_000])
  const fixed = modes({ kind: 'fixed', lat: -52.123_456_789, lon: 21.000_000_005, alt: 123.4567 })[1]!
  expect([fixed.getUint16(2, true), fixed.getInt32(4, true), fixed.getInt8(16)]).toEqual([258, -521_234_567, -89])
  expect([fixed.getInt32(8, true), fixed.getInt8(17)]).toEqual([210_000_000, 5])
  expect([fixed.getInt32(12, true), fixed.getInt8(18)]).toEqual([12_345, 67])
})

it('hears how the survey goes among other bytes, in pieces, and a refusal', () => {
  const payload = new Uint8Array(40)
  const view = new DataView(payload.buffer)
  view.setUint32(8, 75, true)
  view.setUint32(28, 18_000, true)
  payload[36] = 1
  const splitter = new UbxSplitter()
  const bytes = [0xB5, 1, 0xB5, 0x62, 1, 2, 255, 255, 0xD3, ...ubx([0x01, 0x3B], payload), ...ubx([0x05, 0x00], [0x06, 0x71])]
  const [survey, nak, ...rest] = bytes.flatMap(byte => splitter.push(Uint8Array.of(byte)))
  expect(surveyOf(survey!)).toEqual({ seconds: 75, accuracy: 1.8, valid: true, active: false })
  expect([refusesBase(survey!), refusesBase(nak!), rest]).toEqual([false, true, []])
})

it('reads where the base is', () => {
  // The RTCM standard's example: 1114104.5999, -4850729.7108, 3975521.4643
  const frame = Uint8Array.from(Buffer.from('D300133ED7D30202980EDEEF34B4BD62AC0941986F33360B98', 'hex'))
  const { lat, lon, alt } = basePlace(frame)!
  const [p, l] = [lat * Math.PI / 180, lon * Math.PI / 180]
  const n = 6_378_137 / Math.sqrt(1 - 0.006_694_379_990_14 * Math.sin(p) ** 2)
  expect((n + alt) * Math.cos(p) * Math.cos(l)).toBeCloseTo(1_114_104.5999, 3)
  expect((n + alt) * Math.cos(p) * Math.sin(l)).toBeCloseTo(-4_850_729.7108, 3)
  expect((n * (1 - 0.006_694_379_990_14) + alt) * Math.sin(p)).toBeCloseTo(3_975_521.4643, 3)
})

const SURVEY = { kind: 'survey', seconds: 60, accuracy: 2 } as const

it('tells of the satellites that are wanted, in the messages that are', () => {
  const told = (messages?: Parameters<typeof baseSetup>[2]) => baseSetup(SURVEY, 9600, messages)
    .flatMap(message => new UbxSplitter().push(message))
    .filter(({ kind, payload }) => kind === 0x06_01 && payload[0] === 0xF5 && payload[3] === 1)
    .map(({ payload }) => payload[1]! + 1000)
  expect(told()).toEqual([1077, 1087, 1097, 1127])
  expect(told({ systems: ['gps', 'galileo'], short: true })).toEqual([1074, 1094])
})
