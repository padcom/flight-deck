// What came on a link no vehicle was heard on.
import { expect, it } from 'vitest'
import { Heard, heardOf } from './heard'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)

it('tells nothing, text, MAVLink and bytes that are neither apart', () => {
  expect(heardOf(new Uint8Array(0), 0, 0)).toEqual({ kind: 'nothing', bytes: 0, lines: [] })
  expect(heardOf(bytes('a\r\n\r\nb\nc\nd\n'), 12, 0)).toEqual({ kind: 'text', bytes: 12, lines: ['b', 'c', 'd'] })
  expect(heardOf(Uint8Array.from([0xFD, 9, 0, 0, 1, 1, 1, 0, 0, 0]), 10, 1).kind).toBe('mavlink')
  expect(heardOf(Uint8Array.from({ length: 64 }, (_, i) => (i * 37) % 256), 64, 0).kind).toBe('noise')
  expect(heardOf(bytes(`${'x'.repeat(100)}\n`), 101, 0).lines).toEqual([`${'x'.repeat(79)}…`])
})

it('keeps the last bytes, and counts them all', () => {
  const heard = new Heard()
  heard.take(bytes('y'.repeat(3000)))
  heard.take(bytes('\nThe end\n'))
  heard.frame()
  expect(heard.now()).toEqual({ kind: 'mavlink', bytes: 3009, lines: [] })
  const text = new Heard()
  text.take(bytes(`${'z'.repeat(3000)}\nThe end\n`))
  expect(text.now()).toMatchObject({ kind: 'text', lines: [`${'z'.repeat(79)}…`, 'The end'] })
})
