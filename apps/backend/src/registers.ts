// Registers of the devices on the vehicle's buses (Mission Planner's device operations): read only.
import type { RegisterRead, Registers } from '@flight-deck/contract'
import { DeviceOpBustype, DeviceOpRead, DeviceOpReadReply } from '@flight-deck/mavlink'
import type { VehicleLink } from './link'
import { refusal } from './outcomes'

/** How long an answer is waited for (ms). */
const WAIT_MS = 3000

/** The number of the question, which the answer has too. */
let lastId = 0

/**
 * What an answer says.
 *
 * @param answer the answer; null for none
 * @returns the registers, or why not
 */
function registersOf(answer: DeviceOpReadReply | null): Registers {
  if (answer === null) {
    return refusal('device.reason.silent') as Extract<Registers, { ok: false }>
  }

  return answer.result === 0
    ? { ok: true, data: answer.data.slice(0, answer.count) }
    : refusal('device.reason.refused', { code: answer.result }) as Extract<Registers, { ok: false }>
}

/**
 * The question for registers.
 *
 * @param read which
 * @returns the question
 */
function questionOf(read: RegisterRead): DeviceOpRead {
  return Object.assign(new DeviceOpRead(), {
    bustype: read.kind === 'spi' ? DeviceOpBustype.SPI : DeviceOpBustype.I2C, bus: read.bus, address: read.address,
    busname: read.name, regstart: read.register, count: read.count,
  })
}

/**
 * Reads registers.
 *
 * @param link the link
 * @param read which
 * @param wait how long an answer is waited for (ms)
 * @returns what they hold, or why that is not known
 */
export async function readRegisters(
  link: Pick<VehicleLink, 'connection'>, read: RegisterRead, wait = WAIT_MS,
): Promise<Registers> {
  const at = link.connection()
  if (at === null) {
    return registersOf(null)
  }
  lastId += 1
  const requestId = lastId
  const heard = at.conn.waitFor(({ message: m }) => m instanceof DeviceOpReadReply && m.requestId === requestId, wait)
  await at.conn.send(Object.assign(questionOf(read), {
    requestId, targetSystem: at.target.system, targetComponent: at.target.component,
  }))
  const answer = await heard

  return registersOf(answer === null ? null : answer.message as DeviceOpReadReply)
}
