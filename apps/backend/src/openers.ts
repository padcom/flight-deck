// Opening a byte stream to a target: UDP (listening, as Mission Planner's UDP connection: the vehicle sends first) and
// TCP (connecting to a SITL or a telemetry bridge). The simulator's stream is made by whoever builds the link, as it
// lives in the backend itself.
import type { LinkTarget } from '@flight-deck/contract'
import type { ByteStream } from '@flight-deck/mavlink'
import { TcpStream, UdpStream, bind, connect } from '@flight-deck/transports'
import type { StreamOpener } from './link'

/**
 * The opener of network targets, with another for the simulator.
 *
 * @param sim opens the simulator's stream
 * @returns the opener
 */
export function openerWith(sim: () => Promise<ByteStream>): StreamOpener {
  return async (target: LinkTarget): Promise<ByteStream> => {
    switch (target.kind) {
      case 'udp':
        return new UdpStream(await bind(target.port, target.host ?? '0.0.0.0'))
      case 'tcp':
        return new TcpStream(await connect(target.port, target.host))
      default:
        return sim()
    }
  }
}
