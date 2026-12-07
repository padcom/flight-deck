// Where pictures were taken.
import { expect, it } from 'vitest'
import { placesAt, shotsAfter, shotsOf } from './shots'
import type { Log, LogTable } from './table'

/**
 * A table.
 *
 * @param name its name
 * @param columns its columns, the time first
 * @returns the table
 */
function table(name: string, columns: Record<string, number[]>): [string, LogTable] {
  const { time, ...rest } = columns

  return [name, {
    name, time: Float64Array.from(time!),
    columns: Object.entries(rest).map(([column, values]) => ({ name: column, unit: '', values: Float64Array.from(values) })),
  }]
}

const LOG: Log = {
  kind: 'dataflash', beginsAt: 0, skipped: 0,
  tables: new Map([
    table('CAM[0]', { time: [1, 2], Lat: [50, 0], Lng: [20, 0], Alt: [100, 0], R: [1, 0], P: [2, 0], Y: [3, 0] }),
    table('POS', { time: [0, 1, 2, 60, 61], Lat: [0, 50, 51, 52, 53], Lng: [0, 20, 22, 24, 26], Alt: [0, 100, 110, 120, 130] }),
  ]),
}

it('takes the camera\'s word', () => {
  expect(shotsOf(LOG, 'CAM[0]')).toEqual([{ lat: 50, lon: 20, alt: 100, attitude: { roll: 1, pitch: 2, yaw: 3 } }, null])
  expect(shotsOf(LOG, 'TRIG')).toEqual([])
})

it('finds where the vehicle was, unless that is not known', () => {
  expect(placesAt(LOG, [1.5])).toEqual([{ lat: 50.5, lon: 21, alt: 105, attitude: null }])
  // before it knew, in a gap, before the log and after it
  expect(placesAt(LOG, [0.5, 30, -1, 62])).toEqual([null, null, null, null])
  expect(placesAt({ ...LOG, tables: new Map() }, [1])).toEqual([null])
})

it('takes the shutter\'s delay into account, and the GPS that is named', () => {
  expect(shotsAfter(LOG, 'CAM[0]', 0.5)[0]).toEqual({ lat: 50.5, lon: 21, alt: 105, attitude: { roll: 1, pitch: 2, yaw: 3 } })
  const gps = table('GPS[1]', { time: [1, 2], Lat: [40, 42], Lng: [10, 12], Alt: [0, 0] })
  expect(placesAt({ ...LOG, tables: new Map([...LOG.tables, gps]) }, [1.5], 'GPS[1]')).toMatchObject([{ lat: 41, lon: 11 }])
})
