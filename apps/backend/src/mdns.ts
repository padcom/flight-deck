// Finding the MAVLink links the local network tells of (mDNS: _mavlink._udp and _mavlink._tcp).
import type { LinkTarget } from '@flight-deck/contract'
import { type RemoteInfo, createSocket } from 'node:dgram'

/** Where the questions go. */
const [GROUP, PORT] = ['224.0.0.251', 5353]

/** How long answers are waited for (ms). */
const WAIT_MS = 1500

/** The services, and the link each is. */
const SERVICES = { '_mavlink._udp.local': 'udpout', '_mavlink._tcp.local': 'tcp' } as const

/** The records' types. */
const [A, PTR, SRV] = [1, 12, 33]

/** The most names pointed at by a name (a broken answer may go round). */
const MOST_JUMPS = 20

/** A record. */
interface DnsRecord {
  /** Its name. */
  name: string
  /** Its type. */
  type: number
  /** Where its data is. */
  at: number
}

/**
 * A question for the services.
 *
 * @returns its bytes
 */
export function question(): Uint8Array {
  const names = Object.keys(SERVICES).map(name => Buffer.concat([
    ...name.split('.').map(part => Buffer.from([part.length, ...Buffer.from(part)])), Buffer.from([0, 0, PTR, 0, 1]),
  ]))

  return Buffer.concat([Buffer.from([0, 0, 0, 0, 0, names.length, 0, 0, 0, 0, 0, 0]), ...names])
}

/** Reads an answer. */
class Answer {
  private at = 12

  /**
   * An answer.
   *
   * @param bytes its bytes
   */
  constructor(private readonly bytes: Buffer) {}

  /**
   * Its records.
   *
   * @returns the records
   */
  records(): DnsRecord[] {
    const [questions, ...counts] = [4, 6, 8, 10].map(at => this.bytes.readUInt16BE(at)) as [number, ...number[]]
    for (let i = 0; i < questions; i += 1) {
      this.at = this.nameAt(this.at, 0).end + 4
    }

    return Array.from({ length: counts.reduce((sum, n) => sum + n, 0) }, () => this.record())
  }

  /**
   * The name at a place.
   *
   * @param start the place
   * @param jumps how many names were pointed at on the way
   * @returns the name, and where it ends
   */
  nameAt(start: number, jumps: number): { name: string, end: number } {
    const length = this.bytes.readUInt8(start)
    if (length >= 0xC0) {
      return { name: this.nameAt(this.bytes.readUInt16BE(start) & 0x3FFF, jumps + 1).name, end: start + 2 }
    }

    return length === 0 || jumps > MOST_JUMPS ? { name: '', end: start + 1 } : this.labelAt(start, length, jumps)
  }

  /**
   * The name that starts with a word at a place.
   *
   * @param start the place
   * @param length the word's length
   * @param jumps how many words and names were read on the way
   * @returns the name, and where it ends
   */
  private labelAt(start: number, length: number, jumps: number): { name: string, end: number } {
    const rest = this.nameAt(start + 1 + length, jumps + 1)
    const name = [this.bytes.toString('utf8', start + 1, start + 1 + length), rest.name].filter(Boolean).join('.')

    return { name, end: rest.end }
  }

  /**
   * The next record.
   *
   * @returns it
   */
  private record(): DnsRecord {
    const { name, end } = this.nameAt(this.at, 0)
    this.at = end + 10 + this.bytes.readUInt16BE(end + 8)

    return { name, type: this.bytes.readUInt16BE(end), at: end + 10 }
  }
}

/**
 * The links an answer tells of.
 *
 * @param bytes the answer
 * @param sender who sent it
 * @returns the links (none when it can't be read)
 */
export function targetsIn(bytes: Buffer, sender: string): LinkTarget[] {
  try {
    const answer = new Answer(bytes)
    const records = answer.records()
    const addresses = new Map(records.filter(({ type }) => type === A)
      .map(({ name, at }) => [name, [...bytes.subarray(at, at + 4)].join('.')]))

    return records.filter(({ type }) => type === SRV).flatMap(({ name, at }) => {
      const service = Object.entries(SERVICES).find(([suffix]) => name.endsWith(suffix))
      const host = addresses.get(answer.nameAt(at + 6, 0).name) ?? sender

      return service === undefined ? [] : [{ kind: service[1], host, port: bytes.readUInt16BE(at + 4) }]
    })
  } catch {
    return []
  }
}

/**
 * Asks the network for links.
 *
 * @param ms how long answers are waited for
 * @returns the links
 */
export function askNetwork(ms = WAIT_MS): Promise<LinkTarget[]> {
  return new Promise(resolve => {
    const found = new Map<string, LinkTarget>()
    const socket = createSocket('udp4')
    const end = (): void => {
      socket.close()
      resolve([...found.values()])
    }
    const timer = setTimeout(end, ms)
    socket.on('error', () => {
      clearTimeout(timer)
      end()
    })
    socket.on('message', (bytes: Buffer, from: RemoteInfo) => {
      targetsIn(bytes, from.address).forEach(target => found.set(JSON.stringify(target), target))
    })
    // (no network: there is the error above)
    socket.send(question(), PORT, GROUP)
  })
}
