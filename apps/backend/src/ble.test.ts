// Links over Bluetooth LE.
import { expect, it, vi } from 'vitest'
import { Ble } from './ble'

it('carries the bytes of the UI\'s connection', async () => {
  const tell = vi.fn()
  const ble = new Ble(tell)
  ble.heard(1, Uint8Array.of(1))
  const stream = await ble.open({ kind: 'ble', name: 'Radio', id: 1 })
  ble.heard(7, Uint8Array.of(2))
  ble.heard(1, Uint8Array.of(3))
  expect(await stream.read()).toEqual(Uint8Array.of(3))
  await stream.write(Uint8Array.of(4))
  stream.close()
  stream.close()
  expect(tell.mock.calls).toEqual([['ble.write', { id: 1, data: Uint8Array.of(4) }], ['ble.close', { id: 1 }]])
})

it('ends with the connection', async () => {
  const tell = vi.fn()
  const ble = new Ble(tell)
  const stream = await ble.open({ kind: 'ble', name: 'Radio', id: 2 })
  ble.heard(2, null)
  expect(await stream.read()).toBeNull()
  stream.close()
  expect(tell).not.toHaveBeenCalled()
})
