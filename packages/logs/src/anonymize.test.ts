// Logs without where they were flown.
import {
  CommandLong, GlobalPositionInt, GpsRtcmData, Heartbeat, TlogReader, TlogWriter, defaultRegistry,
} from '@flight-deck/mavlink'
import { DfEncoder } from '@flight-deck/vehicle'
import { expect, it } from 'vitest'
import { anonymous, columnOf, readDataFlash } from './index'

const pause = () => Promise.resolve()
const move = { lat: 3, lon: 20 }

it('moves every place of a DataFlash log, and leaves the raw GPS data out', async () => {
  const e = new DfEncoder()
  e.define(1, 'POS', 'QLLff', 'TimeUS,Lat,Lng,Alt,Rlate')
  e.define(2, 'GRAW', 'Q', 'TimeUS')
  e.add(1, [1, 52, 170, 30, 1], [])
  e.add(2, [2], [])
  e.add(1, [3, 0, 0, 31, 1], [])
  const log = await readDataFlash(await anonymous('a.bin', e.bytes(), move, pause), pause)
  const values = (name: string): number[] => [...columnOf(log, 'POS', name)!.column.values]
  expect([values('Lat'), values('Lng'), values('Alt'), values('Rlate')]).toEqual([[55, 0], [-170, 0], [30, 31], [1, 1]])
  expect(log.tables.has('GRAW')).toBe(false)
})

it('moves every place of a recording, and leaves corrections out', async () => {
  const writer = new TlogWriter()
  const T0 = 1_794_500_000_000_000
  const heartbeat = Object.assign(new Heartbeat(), { type: 2 })
  writer.addMessage(T0, heartbeat, 1)
  writer.addMessage(T0 + 1, Object.assign(new GlobalPositionInt(), { lat: 52e7, lon: 21e7, alt: 100 }), 2)
  writer.addMessage(T0 + 2, new GpsRtcmData(), 3)
  writer.addMessage(T0 + 3, Object.assign(new CommandLong(), { param5: 52, param6: 290_876 }), 4)
  const reader = new TlogReader({ nowUs: T0 })
  reader.push(await anonymous('a.tlog', writer.bytes(), move, pause))
  reader.finish()
  const all = []
  for (let r = reader.next(); r !== null; r = reader.next()) {
    all.push(defaultRegistry().get(r.msgid)!.decode(r.payload()))
  }
  expect(all).toHaveLength(3)
  expect(all[1]).toMatchObject({ lat: 55e7, lon: 41e7, alt: 100 })
  expect(all[2]).toMatchObject({ param5: 55, param6: 290_876 })
})
