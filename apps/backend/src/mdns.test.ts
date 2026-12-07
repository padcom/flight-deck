// Finding links on the network.
import { expect, it } from 'vitest'
import { question, targetsIn } from './mdns'

/**
 * A name as it is sent.
 *
 * @param name the name
 * @returns its bytes
 */
function wire(name: string): number[] {
  return [...name.split('.').flatMap(part => [part.length, ...Buffer.from(part)]), 0]
}

it('asks for both services', () => {
  const bytes = Buffer.from(question())
  expect(bytes.readUInt16BE(4)).toBe(2)
  expect(bytes.toString('latin1')).toContain('_mavlink')
})

it('reads where a link is, its names shortened', () => {
  const service = wire('drone._mavlink._udp.local')
  // (the host's name points at the service's "local")
  const local = 12 + service.length - 7
  const host = [3, ...Buffer.from('fcu'), 0xC0, local]
  const hex = (text: string): Buffer => Buffer.from(text, 'hex')
  const bytes = Buffer.concat([
    hex('000084000000000200000000'),
    Buffer.from(service),
    hex('002100010000000900'),
    Buffer.from([6 + host.length]),
    hex('0000000038d6'),
    Buffer.from([...host, ...host]),
    hex('00010001000000090004c0a80401'),
  ])
  expect(targetsIn(bytes, '10.0.0.9')).toEqual([{ kind: 'udpout', host: '192.168.4.1', port: 14_550 }])
  expect(targetsIn(bytes.subarray(0, 30), '10.0.0.9')).toEqual([])
})
