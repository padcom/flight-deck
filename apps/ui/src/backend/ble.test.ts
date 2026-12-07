// Links over Bluetooth LE, with a device that isn't there.
import { expect, it, vi } from 'vitest'
import { type BleDevice, type FoundDevice, createBleStore } from './ble'
import type { ToolClient } from './toolStores'

/**
 * A device.
 *
 * @returns it, and its parts
 */
function fakeDevice() {
  const from = Object.assign(new EventTarget(), {
    value: new DataView(Uint8Array.of(9, 8, 7).buffer, 1), startNotifications: () => Promise.resolve(),
    writeValueWithoutResponse: vi.fn<(data: Uint8Array) => Promise<void>>(() => Promise.resolve()),
  })
  const gatt = {
    connect: () => Promise.resolve({
      getPrimaryService: () => Promise.resolve({ getCharacteristic: () => Promise.resolve(from) }),
    }),
    disconnect: vi.fn(),
  }
  const device: BleDevice = Object.assign(new EventTarget(), { name: 'Radio', gatt })

  return { device, gatt, from }
}

/**
 * A device, a client, and the store.
 *
 * @param request what Web Bluetooth answers
 * @returns them
 */
function setUp(request?: () => Promise<BleDevice>) {
  const { device, gatt, from } = fakeDevice()
  const listeners = new Map<string, (what: unknown) => void>()
  const client = {
    request: vi.fn(() => Promise.resolve({ ok: true })),
    on: (event: string, listener: (what: unknown) => void) => {
      listeners.set(event, listener)

      return () => undefined
    },
  }
  const shell = { choose: vi.fn(), found: null as null | ((devices: FoundDevice[]) => void) }
  const store = createBleStore(client as unknown as ToolClient, [], {
    bluetooth: { requestDevice: request ?? (() => Promise.resolve(device)) },
    shell: {
      choose: shell.choose,
      onDevices: listener => {
        shell.found = listener
      },
    },
  })

  return { store, client, device, gatt, from, listeners, shell }
}

it('carries a device\'s bytes to the backend, and back', async () => {
  const { store, client, device, gatt, from, listeners } = setUp()
  expect(await store.open()).toEqual({ id: 1, name: 'Radio' })
  from.dispatchEvent(new Event('characteristicvaluechanged'))
  expect(client.request).toHaveBeenCalledWith('ble.heard', { id: 1, data: Uint8Array.of(8, 7) })
  listeners.get('ble.write')!({ id: 1, data: new Uint8Array(45) })
  listeners.get('ble.write')!({ id: 2, data: new Uint8Array(45) })
  await vi.waitFor(() => expect(from.writeValueWithoutResponse.mock.calls.map(([data]) => data.length)).toEqual([20, 20, 5]))
  device.dispatchEvent(new Event('gattserverdisconnected'))
  expect(client.request).toHaveBeenCalledWith('ble.ended', { id: 1 })
  listeners.get('ble.close')!({ id: 2 })
  expect(gatt.disconnect).not.toHaveBeenCalled()
  listeners.get('ble.close')!({ id: 1 })
  expect(gatt.disconnect).toHaveBeenCalledOnce()
})

it('has the user choose a device, or none', async () => {
  let refuse: ((error: unknown) => void) | undefined
  const { store, shell } = setUp(() => new Promise((_resolve, reject) => {
    refuse = reject
  }))
  const opened = store.open()
  expect(store.choosing.value).toEqual([])
  shell.found!([{ id: 'a', name: 'Radio' }])
  expect(store.choosing.value).toHaveLength(1)
  store.choose('')
  expect(shell.choose).toHaveBeenCalledWith('')
  refuse!(new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'))
  expect(await opened).toBeNull()
  expect(store.choosing.value).toBeNull()
})

it('says why it can\'t', async () => {
  const { store } = setUp(() => Promise.reject(new DOMException('Bluetooth adapter not available.', 'NotFoundError')))
  await expect(store.open()).rejects.toThrow('not available')
  expect(store.choosing.value).toBeNull()
})
