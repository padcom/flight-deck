// The chip in its DFU mode, over a simulated WebUSB.
import { expect, it, vi } from 'vitest'
import { type UsbDevice, chunkOf, dfuBlocks, withDfu } from './dfu'

/** The descriptors of an H7: a configuration, an interface, and the DFU's own with its 1024 bytes at once. */
const DESCRIPTORS = [9, 2, 27, 0, 1, 1, 0, 0xC0, 50, 9, 4, 0, 0, 0, 0xFE, 1, 2, 0, 9, 0x21, 0x0B, 0xFF, 0, 0, 4, 0x1A, 1]

/**
 * A device.
 *
 * @param interfaceName what it calls its memory
 * @returns the device
 */
function device(interfaceName: string): UsbDevice {
  const done = (): Promise<void> => Promise.resolve()

  return {
    vendorId: 0x0483, productId: 0xDF11,
    configuration: { interfaces: [{ interfaceNumber: 0, alternates: [{ alternateSetting: 1, interfaceName }] }] },
    open: vi.fn(done),
    close: vi.fn(() => Promise.reject(new Error('gone'))), selectConfiguration: done, claimInterface: vi.fn(done),
    selectAlternateInterface: vi.fn(done), controlTransferOut: () => Promise.resolve({ status: 'stall' }),
    controlTransferIn: () => Promise.resolve({ status: 'ok', data: new DataView(Uint8Array.from(DESCRIPTORS).buffer) }),
  }
}

it('finds the chip, its memory and how much it takes at once', async () => {
  const usb = device('@Internal Flash  /0x08000000/08*128Kg')
  const found = withDfu({ getDevices: () => Promise.resolve([usb]) }, async ({ chunk, layout, wire }) => {
    expect([chunk, layout, (await wire.ask(3, 0, 6)).length]).toEqual([1024, '@Internal Flash  /0x08000000/08*128Kg', 27])
    await expect(wire.send(1, 0, new Uint8Array(0))).rejects.toThrow('stall')
  })
  expect(await found).toBe(true)
  expect(usb.selectAlternateInterface).toHaveBeenCalledWith(0, 1)
  expect(usb.close).toHaveBeenCalledOnce()
})

it('finds none', async () => {
  const work = vi.fn()
  expect(await withDfu({ getDevices: () => Promise.resolve([{ ...device(''), vendorId: 1 }]) }, work)).toBe(false)
  expect(await withDfu({ getDevices: () => Promise.resolve([device('@OTP')]) }, work)).toBe(false)
  expect(work).not.toHaveBeenCalled()
})

it('reads files and descriptors', () => {
  expect(dfuBlocks('a.bin', Uint8Array.of(1))).toEqual([{ at: 0x08000000, data: Uint8Array.of(1) }])
  expect(() => dfuBlocks('a.HEX', Uint8Array.of(1))).toThrow('Intel HEX')
  expect(chunkOf(Uint8Array.of(9, 2, 9, 0, 1, 1, 0, 0, 0))).toBe(1024)
})
