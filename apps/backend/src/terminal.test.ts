// The terminal, and the Bluetooth modules' setup, over ports that are not there.
import { MemoryStream, chunks } from '@flight-deck/mavlink'
import { expect, it, vi } from 'vitest'
import { ToolPorts } from './ports'
import { Bluetooth, Terminal, bluetoothCommands } from './terminal'

/**
 * The ports, with what is at the other end.
 *
 * @param device gets the other end, and the speed
 * @returns the ports
 */
function portsTo(device: (end: MemoryStream, baud: number) => void): ToolPorts {
  return new ToolPorts({
    link: () => ({ kind: 'disconnected' }), busy: () => false,
    open: (_, baud) => {
      const [near, far] = MemoryStream.pair()
      device(far, baud)

      return Promise.resolve(near)
    },
  })
}

it('shows what a device says, tells it what is typed, and ends with it', async () => {
  const ends: MemoryStream[] = []
  const states: (string | null)[] = []
  let heard = ''
  const terminal = new Terminal(portsTo(end => ends.push(end)), {
    state: s => states.push(s.path),
    data: text => {
      heard += text
    },
  })
  expect(await terminal.write('x')).toMatchObject({ ok: false })
  expect(await terminal.open({ path: 'A', baud: 9600 })).toEqual({ ok: true })
  expect(await terminal.open({ path: 'A', baud: 9600 })).toMatchObject({ ok: false })
  await ends[0]!.write(new TextEncoder().encode('hello'))
  await vi.waitFor(() => expect(heard).toBe('hello'))
  await terminal.write('hi\r\n')
  expect(new TextDecoder().decode((await ends[0]!.read())!)).toBe('hi\r\n')
  ends[0]!.close()
  await vi.waitFor(() => expect(terminal.state()).toEqual({ path: null }))
  expect(states).toEqual(['A', null])
})

const SETUP = { path: 'A', name: 'Drone', pin: '1234', moduleBaud: 57_600 }

/**
 * A Bluetooth module.
 *
 * @param speed the speed it answers at
 * @returns the programming of it, and what it heard
 */
function module(speed: number) {
  const told: string[] = []
  const listen = async (end: MemoryStream): Promise<void> => {
    for await (const bytes of chunks(end)) {
      const text = new TextDecoder().decode(bytes)

      if (text !== '\r\n') {
        told.push(text)
        await end.write(new TextEncoder().encode('OK'))
      }
    }
  }
  const ports = portsTo((end, baud) => {
    if (baud === speed) {
      void listen(end)
    }
  })

  return { bluetooth: new Bluetooth(ports, 5), told }
}

it('finds a module\'s speed and sets it up', async () => {
  const { bluetooth, told } = module(9600)
  expect(await bluetooth.setUp(SETUP)).toEqual({ ok: true })
  expect(told).toEqual(['AT', ...bluetoothCommands(SETUP)])
  expect(told).toEqual(expect.arrayContaining(['AT+NAMEDrone', 'AT+PIN1234', 'AT+BAUD7']))
})

it('says when no module answers, and refuses settings none takes', async () => {
  const { bluetooth, told } = module(1)
  expect(await bluetooth.setUp(SETUP)).toEqual({ ok: false, reasonKey: 'bluetooth.reason.silent' })
  expect(await bluetooth.setUp({ ...SETUP, pin: '12' })).toEqual({ ok: false, reasonKey: 'bluetooth.reason.settings' })
  expect(await bluetooth.setUp({ ...SETUP, name: 'a\r\nAT' })).toEqual({ ok: false, reasonKey: 'bluetooth.reason.settings' })
  expect(told).toEqual([])
})
