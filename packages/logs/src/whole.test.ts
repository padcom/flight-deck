// Whole logs: as text and back, as CSV and GPX; what they are of, and the files inside them.
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import {
  cellsOf, filesIn, folderOf, orderOf, readDataFlash, readTextLog, toAllCsv, toGpx, toTextLog, toWideCsv,
} from './index'

const pause = (): Promise<void> => Promise.resolve()
const text = (data: Uint8Array): string => new TextDecoder().decode(data)
const TEXT = `FMT, 1, 0, GPS, QLLf, TimeUS,Lat,Lng,Alt
FMT, 2, 0, MSG, QZ, TimeUS,Message
FMT, 3, 0, IMU, QBf, TimeUS,I,GyrX
FMT, 4, 0, PARM, QNf, TimeUS,Name,Value
FMTU, 1, 3, s#E, F--
MSG, 1000000, ArduCopter V4.6.0, with commas, two
IMU, 1500000, 1, 0.25
GPS, 2000000, 52.1, 21.2, 100
IMU, 2500000, 0, 0.5
PARM, 3000000, SYSID_THISMAV, 7
NOPE, 1
`
const read = () => readTextLog(new TextEncoder().encode(TEXT), pause)

it('reads a log that is text', async () => {
  const log = await read()
  expect([...log.tables.keys()]).toEqual(['GPS', 'IMU[0]', 'IMU[1]', 'MSG', 'PARM'])
  expect(log.tables.get('MSG')!.columns[1]!.texts).toEqual(['ArduCopter V4.6.0, with commas, two'])
  expect([log.tables.get('GPS')!.time[0], log.tables.get('GPS')!.columns[1]!.values[0]]).toEqual([1, 52.1])
  expect(log.skipped).toBe(8)
  expect(folderOf(log)).toBe('Copter/7')
})

it('has the messages in order', async () => {
  const order = orderOf(await read())
  const names = Array.from({ length: order.count }, (_, i) => cellsOf(order.at(i))[1])
  expect(names).toEqual(['MSG', 'IMU[1]', 'GPS', 'IMU[0]', 'PARM'])
  expect(cellsOf(order.at(1))).toEqual(['0.500', 'IMU[1]', 'TimeUS 1500000, I 1, GyrX 0.25'])
})

it('writes a log as text, as CSV and as GPX', async () => {
  const log = await read()
  const again = await readTextLog(toTextLog(log), pause)
  expect([...again.tables.keys()]).toEqual(['GPS', 'IMU', 'MSG', 'PARM'])
  expect(again.tables.get('IMU')!.columns[2]!.values).toEqual(Float64Array.of(0.25, 0.5))
  expect(text(toAllCsv(log)).split('\n')[0]).toBe('0.000000,MSG,TimeUS,1000000,Message,"ArduCopter V4.6.0, with commas, two"')
  expect(text(toWideCsv(log, ['IMU', 'GPS'])).split('\n').slice(0, 2)).toEqual([
    'TimeMS,GPS_TimeUS,GPS_Lat,GPS_Lng,GPS_Alt,IMU[0]_TimeUS,IMU[0]_I,IMU[0]_GyrX,IMU[1]_TimeUS,IMU[1]_I,IMU[1]_GyrX',
    '500,,,,,,,,1500000,1,0.25',
  ])
  expect(toGpx({ ...log, beginsAt: 0 })).toContain(
    '<trkpt lat="52.1000000" lon="21.2000000"><ele>100.00</ele><time>1970-01-01T00:00:01.000Z</time></trkpt>',
  )
  expect(toGpx({ ...log, tables: new Map() })).toBeNull()
})

it('has the files inside a log', async () => {
  const e = new DfEncoder()
  e.define(10, 'FILE', 'NIBZ', 'FileName,Offset,Length,Data')
  e.add(10, [0, 64, 2, 0], ['a.txt', '', '', 'bc'])
  e.add(10, [0, 0, 64, 0], ['a.txt', '', '', 'a'.repeat(64)])
  const [file] = filesIn(e.bytes())
  expect([file!.name, text(file!.data)]).toEqual(['a.txt', `${'a'.repeat(64)}bc`])
  expect(folderOf(await readDataFlash(e.bytes(), pause))).toBe('Unknown')
})
