// Writing over DFU, as the firmware store tells it.
import { expect, it } from 'vitest'
import type { BackendClient } from './client'
import { createFirmwareStore } from './firmware'

it('tells why a file was not written over DFU', async () => {
  const client = { on: () => () => undefined } as unknown as BackendClient
  const store = createFirmwareStore(client, { getDevices: () => Promise.resolve([]) })
  await store.dfu('a.hex', Uint8Array.of(1))
  expect(store.state.value).toMatchObject({ phase: 'failed', erased: false, reasonKey: 'firmware.reason.other' })
  await store.dfu('a.bin', Uint8Array.of(1))
  expect(store.state.value).toMatchObject({ phase: 'failed', reasonKey: 'firmware.dfu.none' })
})
