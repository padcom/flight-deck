// Reading logs, expressions over them, findings and exports.
import { Heartbeat, GlobalPositionInt, TlogWriter } from '@flight-deck/mavlink'
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import {
  ExpressionError, type Log, evaluate, findings, modesOf, paramsOf, parseExpression, readDataFlash, readTlog, reduced, textsOf,
  toWaypoints, tracksOf,
  toCsv, toKml, toMatlab, trackOf,
} from './index'

const pause = (): Promise<void> => Promise.resolve()

/**
 * A DataFlash log of ten seconds.
 *
 * @returns the log
 */
function dataFlash(): Promise<Log> {
  const e = new DfEncoder()
  e.define(1, 'FMTU', 'QBNN', 'TimeUS,FmtType,UnitIds,MultIds')
  e.define(2, 'UNIT', 'QbZ', 'TimeUS,Id,Label')
  e.define(10, 'IMU', 'QBf', 'TimeUS,I,GyrX')
  e.define(11, 'MODE', 'QMB', 'TimeUS,Mode,ModeNum')
  e.define(12, 'MSG', 'QZ', 'TimeUS,Message')
  e.define(13, 'PARM', 'QNf', 'TimeUS,Name,Value')
  e.define(14, 'POS', 'QLLf', 'TimeUS,Lat,Lng,RelHomeAlt')
  e.define(15, 'GPS', 'QBIH', 'TimeUS,NSats,GMS,GWk')
  e.add(2, [1, 35, 0], ['', '', 'instance'])
  e.add(1, [1, 10, 0, 0], ['', '', 's#E', 'F--'])
  e.add(12, [1e6, 0], ['', 'ArduCopter V4.6.0'])
  e.add(11, [1e6, 5, 5], ['', '', ''])
  e.add(13, [1e6, 0, 3], ['', 'A_PARAM', ''])

  for (let i = 0; i <= 10; i++) {
    const us = 1e6 + i * 1e6
    e.add(10, [us, 0, i], [])
    e.add(10, [us + 5e5, 1, i * 2], [])
    e.add(14, [us, 52 + i / 1000, 21, i], [])
    e.add(15, [us, 5, 1000, 2300], [])
  }
  e.add(11, [6e6, 6, 6], ['', '', ''])
  e.raw(Uint8Array.of(1, 2, 3))

  return readDataFlash(e.bytes(), pause)
}

const of = (log: Log, text: string) => [...evaluate(log, parseExpression(text)).values]

it('reads a DataFlash log into tables, those of several apart', async () => {
  const log = await dataFlash()
  expect([...log.tables.keys()]).toEqual(expect.arrayContaining(['IMU[0]', 'IMU[1]', 'MODE', 'POS']))
  expect([...log.tables.get('IMU[1]')!.time.slice(0, 2)]).toEqual([0.5, 1.5])
  expect(modesOf(log).map(mode => mode.text)).toEqual(['LOITER', 'RTL'])
  expect(textsOf(log).map(one => one.text)).toEqual(['ArduCopter V4.6.0'])
  expect([...paramsOf(log)]).toEqual([['A_PARAM', 3]])
  expect(trackOf(log)).toHaveLength(11)
  expect(log.skipped).toBe(3)
  expect(new Date(log.beginsAt! * 1000).getUTCFullYear()).toBe(2024)
})

it('reads a tlog into tables, without the ground station', async () => {
  const w = new TlogWriter()
  const start = Date.UTC(2026, 0, 1) * 1000
  w.addMessage(start, Object.assign(new Heartbeat(), { type: 6, autopilot: 8 }), 0, { sysid: 255, compid: 190 })
  w.addMessage(start + 1e6, Object.assign(new Heartbeat(), { type: 2, autopilot: 3, customMode: 5 }))
  w.addMessage(start + 2e6, Object.assign(new GlobalPositionInt(), { lat: 52e7, lon: 21e7, relativeAlt: 3000 }))
  const log = await readTlog(w.bytes(), pause)
  expect([...log.tables.keys()]).toEqual(['GLOBAL_POSITION_INT', 'HEARTBEAT'])
  expect(modesOf(log)).toEqual([{ time: 1, text: 'LOITER' }])
  expect(trackOf(log)[0]).toMatchObject({ time: 2, alt: 3 })
})

it('calculates with fields, operators and functions', async () => {
  const log = await dataFlash()
  expect(of(log, 'IMU[0].GyrX * 2 + 1').slice(0, 3)).toEqual([1, 3, 5])
  expect(of(log, '-IMU.GyrX ^ 2').slice(0, 3)).toEqual([-0, -1, -4])
  expect(of(log, 'IMU[0].GyrX + IMU[1].GyrX').slice(0, 3)).toEqual([Number.NaN, 1, 4])
  expect(of(log, 'rate(POS.RelHomeAlt)').slice(0, 2)).toEqual([0, 1])
  expect(of(log, 'max(IMU.GyrX, 3) > 3').slice(2, 6)).toEqual([0, 0, 1, 1])
  expect(of(log, 'distance(POS.Lat, POS.Lng)')[1]).toBeCloseTo(111.2, 0)
  expect(of(log, 'integral(IMU.GyrX * 0 + 1)').at(-1)).toBeCloseTo(10)
  expect(of(log, 'median(IMU.GyrX)').slice(3, 6)).toEqual([4, 4, 5])
  expect(of(log, 'greatest(IMU.GyrX) - least(IMU.GyrX)')[0]).toBe(of(log, 'IMU.GyrX').at(-1))
  expect(of(log, 'turnrate(wrap360(IMU.GyrX - 3)) / rate(IMU.GyrX)').slice(1, 5).map(Math.round)).toEqual([1, 1, 1, 1])
  expect(of(log, 'bitand(IMU.GyrX, 6) + or(IMU.GyrX, 0) + 10 * and(not(IMU.GyrX), 1)').slice(0, 4)).toEqual([10, 1, 3, 3])
  expect(of(log, 'earthX(IMU.GyrX, 0, 0, 0, 0, 0) + bodyY(0, 1, 0, 0, 0, 0)').slice(0, 3)).toEqual([1, 2, 3])
})

it.each([
  ['', 'empty'],
  ['1 +', 'syntax'],
  ['(1', 'syntax'],
  ['IMU.GyrX $ 2', 'syntax'],
  ['nothing', 'field'],
  ['IMU.Nothing', 'field'],
  ['MSG.Message', 'field'],
  ['constructor(IMU.GyrX)', 'function'],
  ['sin(IMU.GyrX, 1)', 'function'],
  ['1 + 2', 'noField'],
])('says what is wrong with %o', async (text, code) => {
  const log = await dataFlash()
  expect(() => of(log, text)).toThrow(ExpressionError)
  expect(() => of(log, text)).toThrow(new RegExp(`^${code}`, 'u'))
})

it('draws a graph with fewer points, its peaks kept', () => {
  const time = Float64Array.from({ length: 10_000 }, (_, i) => i)
  const values = time.map(at => (at === 5555 ? 99 : Math.sin(at)))
  const few = reduced({ time, values }, { from: 0, to: 1e9 }, 100)
  expect(few.time.length).toBeLessThanOrEqual(100)
  expect(Math.max(...few.values)).toBe(99)
  expect([...reduced({ time, values }, { from: 10, to: 12 }, 100).time]).toEqual([9, 10, 11, 12])
})

it('finds what deserves a look', async () => {
  expect(findings(await dataFlash())).toEqual([
    { id: 'satellites', standing: 'bad', value: 5 }, { id: 'notNumbers', standing: 'good', value: 0 },
  ])
})

it('exports CSV, KML and MATLAB', async () => {
  const log = await dataFlash()
  expect(toCsv(log.tables.get('POS')!).split('\n').slice(0, 2))
    .toEqual(['time,TimeUS,Lat,Lng,RelHomeAlt', '0,1000000,52,21,0'])
  expect(toKml(log, 'a<b').match(/<Placemark><name>\w+/gu)).toEqual(['<Placemark><name>LOITER', '<Placemark><name>RTL'])
  const mat = toMatlab(log)
  expect(mat.length % 8).toBe(0)
  expect(new TextDecoder().decode(mat.subarray(0, 10))).toBe('MATLAB 5.0')
  expect([...mat.subarray(128, 132)]).toEqual([14, 0, 0, 0])
})

it('gives the mission of a log, and every track', async () => {
  const e = new DfEncoder()
  e.define(1, 'CMD', 'QHHHffffLLfB', 'TimeUS,CTot,CNum,CId,Prm1,Prm2,Prm3,Prm4,Lat,Lng,Alt,Frame')
  e.define(2, 'AHR2', 'QffLLf', 'TimeUS,Roll,Pitch,Lat,Lng,Alt')
  e.add(1, [1, 2, 1, 16, 0, 0, 0, 0, 52, 21, 30, 3], [])
  e.add(1, [2, 2, 0, 16, 0, 0, 0, 0, 52, 21, 0, 0], [])
  e.add(1, [3, 2, 1, 22, 0, 0, 0, 0, 52.5, 21, 40, 3], [])
  e.add(2, [4, 0, 0, 52, 21, 0], [])
  e.add(2, [5, 0, 0, 52.1, 21, 0], [])
  const log = await readDataFlash(e.bytes(), () => Promise.resolve())
  expect(toWaypoints(log)?.split('\n').slice(0, 3)).toEqual([
    'QGC WPL 110',
    '0\t1\t0\t16\t0\t0\t0\t0\t52.00000000\t21.00000000\t0\t1',
    '1\t0\t3\t22\t0\t0\t0\t0\t52.50000000\t21.00000000\t40\t1',
  ])
  expect(tracksOf(log).map(({ name, places }) => [name, places.length])).toEqual([['AHR2', 2]])
  expect(toWaypoints({ ...log, tables: new Map() })).toBeNull()
})
