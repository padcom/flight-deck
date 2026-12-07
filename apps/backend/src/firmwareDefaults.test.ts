import { deflateSync, inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { firmwareWithDefaults } from './firmwareDefaults'

const MAGIC = Buffer.from([...Buffer.from('PARMDEF'), 0x55, 0x37, 0xF4, 0xA0, 0x38, 0x5D, 0x48, 0x5B])
const apj = (image: Uint8Array): string => JSON.stringify({ magic: 'APJFWv1', image: deflateSync(image).toString('base64') })

it('puts parameters into a firmware file', () => {
  const made = firmwareWithDefaults(apj(Buffer.concat([MAGIC, Buffer.of(3, 0, 0, 0, 9, 9, 9)])), 'A,1')
  const { magic, image } = JSON.parse(new TextDecoder().decode(made.ok ? made.data : new Uint8Array(0))) as Record<string, string>
  expect([magic, inflateSync(Buffer.from(image!, 'base64')).subarray(-3).toString()]).toEqual(['APJFWv1', 'A,1'])
  expect(firmwareWithDefaults(apj(MAGIC.subarray(1)), '')).toMatchObject({ reasonKey: 'firmware.reason.noRoom' })
  expect(firmwareWithDefaults('x', '')).toMatchObject({ reasonKey: 'firmware.reason.notFirmware' })
})
