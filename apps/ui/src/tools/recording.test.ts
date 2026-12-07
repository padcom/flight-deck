// The sensors' recording, and the graphs of messages' fields.
import type { HeardMessage } from '@flight-deck/contract'
import { expect, it } from 'vitest'
import { fieldValue, isNumber, pickOf } from './fieldGraph'
import { momentOf, recordingCsv } from './recording'

/**
 * A message.
 *
 * @param name its name
 * @param value its field's value
 * @returns the message
 */
function message(name: string, value: string): HeardMessage {
  return { system: 1, component: 1, id: 27, name, sent: false, count: 1, hz: 1, bytes: 1, fields: [['xacc', value, 'mG']] }
}

it('records what the sensors say as a table', () => {
  const moments = [momentOf([message('RAW_IMU', '5'), message('HEARTBEAT', '1')]), momentOf([])]
  expect(recordingCsv(moments).split('\n').map(line => line.replace(/^\d[^,]*/u, 'T'))).toEqual([
    'time,RAW_IMU.xacc', 'T,5', 'T,', '',
  ])
})

it('reads the fields that are drawn', () => {
  const one = message('RAW_IMU', '-5.5')
  expect(fieldValue([one], pickOf(one, 'xacc'))).toBe(-5.5)
  expect(fieldValue([], pickOf(one, 'xacc'))).toBeNull()
  expect(['1', '-2.5', '1e-7', '1 2', 'abc', ''].map(isNumber)).toEqual([true, true, true, false, false, false])
})
