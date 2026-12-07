// The serial stream against serialport's mock binding (@serialport/binding-mock, through SerialPortMock: importing it on its
// own loads a second copy, as ESM, that SerialPortMock doesn't see): a port that echoes what is written, and one that isn't
// there.
import { SerialPortMock } from 'serialport'
import { afterEach, expect, it } from 'vitest'
import { listPorts, openSerial, preferredPath } from './serial'

const MockBinding = SerialPortMock.binding

afterEach(() => {
  MockBinding.reset()
})

it('opens a port, reads what it sends, writes to it and ends reads when closed', async () => {
  MockBinding.createPort('/dev/cu.usbmodem1', { echo: true })
  const stream = await openSerial('/dev/cu.usbmodem1', 115_200, SerialPortMock)
  await stream.write(Uint8Array.of(0xFD, 1, 2))
  expect([...(await stream.read())!]).toEqual([0xFD, 1, 2])
  stream.close()
  expect(await stream.read()).toBeNull()
})

it('opens the port at the baud rate asked for', async () => {
  MockBinding.createPort('/dev/ttyUSB0')
  const stream = await openSerial('/dev/ttyUSB0', 57_600, SerialPortMock)
  const port = stream.port as unknown as SerialPortMock
  expect(port.baudRate).toBe(57_600)
  stream.close()
})

it('fails to open a port that is not there', async () => {
  await expect(openSerial('/dev/cu.nothing', 115_200, SerialPortMock)).rejects.toThrow(/does not exist/u)
})

it('ends reads with the error the port fails with', async () => {
  MockBinding.createPort('/dev/ttyACM0')
  const stream = await openSerial('/dev/ttyACM0', 115_200, SerialPortMock)
  const port = stream.port as unknown as SerialPortMock
  port.emit('error', new Error('unplugged'))
  await expect(stream.read()).rejects.toThrow('unplugged')
  stream.close()
})

it('lists ports USB devices first, on macOS at their call-up paths, without empty fields', async () => {
  const ports = await listPorts(() => Promise.resolve([
    { path: '/dev/tty.Bluetooth-Incoming-Port', manufacturer: '' },
    { path: '/dev/tty.usbmodem1101', manufacturer: 'ArduPilot', vendorId: '1209', productId: '5741', serialNumber: '3A' },
  ]), 'darwin')
  expect(ports).toEqual([
    { path: '/dev/cu.usbmodem1101', manufacturer: 'ArduPilot', vendorId: '1209', productId: '5741', serialNumber: '3A' },
    { path: '/dev/cu.Bluetooth-Incoming-Port' },
  ])
})

it('lists the binding\'s ports', async () => {
  MockBinding.createPort('/dev/ttyACM0', { manufacturer: 'Holybro', vendorId: '3162', productId: '004b' })
  const ports = await listPorts(() => SerialPortMock.list(), 'linux')
  expect(ports).toEqual([expect.objectContaining({ path: '/dev/ttyACM0', manufacturer: 'Holybro', vendorId: '3162' })])
})

it('keeps paths as they are off macOS', () => {
  expect(preferredPath('/dev/tty.usbmodem1', 'linux')).toBe('/dev/tty.usbmodem1')
  expect(preferredPath('/dev/tty.usbmodem1', 'darwin')).toBe('/dev/cu.usbmodem1')
})

// (the native part of `serialport` is loaded: there is one for this system and its processor)
it('lists the ports of this computer', async () => {
  expect(await listPorts()).toBeInstanceOf(Array)
})
