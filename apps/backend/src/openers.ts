// Opening a byte stream to a target: UDP listening (as Mission Planner's UDP connection: the vehicle sends first, to any
// of this computer's addresses), UDP sending first (Mission Planner's UDPCl: to a vehicle that waits to hear a ground
// station; our heartbeat goes out as soon as the link starts), TCP (a SITL or a telemetry bridge) and a serial port (a
// flight controller on USB, or a telemetry radio). The simulator's stream is made by whoever builds the link, as it lives
// in the backend itself.
import type { LinkTarget } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import {
  type SerialLines, type SerialPortClass, TcpStream, UdpStream, bind, connect, connectWs, openSerial,
} from '@flight-deck/transports'
import type { StreamOpener } from './link'

/** Every interface of this computer: where a listening link waits for its vehicle. */
export const ANY_ADDRESS = '0.0.0.0'

/** A target of one kind. */
type TargetOf<K extends LinkTarget['kind']> = Extract<LinkTarget, { kind: K }>

/** What the openers are made with besides the simulator (tests give a mock serial port). */
export interface OpenerParts {
  /** How a serial port is made (default: `serialport`'s). */
  serialPort?: SerialPortClass | undefined
  /** How a serial port's lines are set (none: as the system has them). */
  lines?: () => SerialLines | undefined
  /** Opens a link over Bluetooth LE. */
  ble?: (target: TargetOf<'ble'>) => Promise<ByteStream>
  /** Opens the recording that is to be played. */
  replay?: () => Promise<ByteStream>
}

/** The simulator as a target: how many vehicles. */
export type SimTarget = TargetOf<'sim'>

/** How each kind of target is opened. */
type Openers = { [K in LinkTarget['kind']]: (target: TargetOf<K>) => Promise<ByteStream> }

/**
 * Opens UDP to a computer, or from whoever sends to a port of this one's.
 *
 * @param host the computer; empty for this one's port
 * @param port the port
 * @returns the stream
 */
export async function openUdp(host: string, port: number): Promise<ByteStream> {
  if (host === '') {
    return new UdpStream(await bind(port, ANY_ADDRESS))
  }

  return new UdpStream(await bind(0, host.includes(':') ? '::' : ANY_ADDRESS), port, host)
}

/**
 * The opener of network and serial targets, with another for the simulator.
 *
 * @param sim opens the simulator's stream
 * @param parts what else it is made with
 * @returns the opener
 */
export function openerWith(sim: (target: SimTarget) => Promise<ByteStream>, parts: OpenerParts = {}): StreamOpener {
  const openers: Openers = {
    sim,
    udp: async target => new UdpStream(await bind(target.port, target.host ?? ANY_ADDRESS)),
    udpout: target => openUdp(target.host, target.port),
    tcp: async target => new TcpStream(await connect(target.port, target.host)),
    replay: () => parts.replay?.() ?? Promise.reject(new Error('There is no recording to play')),
    ble: target => parts.ble?.(target) ?? Promise.reject(new Error('There is no Bluetooth')),
    ws: target => connectWs(target.url),
    serial: target => openSerial(target.path, target.baud, parts.serialPort, parts.lines?.()),
  }

  return target => (openers[target.kind] as (target: LinkTarget) => Promise<ByteStream>)(target)
}
