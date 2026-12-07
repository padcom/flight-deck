// Signing the link's messages (Mission Planner's MAVLink signing): with a passphrase, from which the key is made as Mission
// Planner makes it. Neither the passphrase nor the key is kept.
import type { ControlOutcome } from '@flight-deck/contract'
import { SigningKey, SigningPolicy, UnsignedPolicy } from '@flight-deck/mavlink'
import { SigningSetup } from '@flight-deck/vehicle'
import type { VehicleLink } from './link'
import { DONE, refusal } from './outcomes'

/** RADIO and RADIO_STATUS: what a telemetry radio says of itself, which is never signed. */
const RADIO = [109, 166]

/**
 * The signing of a passphrase.
 *
 * @param passphrase the passphrase
 * @returns the signing
 */
const policyOf = (passphrase: string): SigningPolicy => new SigningPolicy(
  SigningKey.fromPassphrase(passphrase), UnsignedPolicy.acceptListed(RADIO),
)

/**
 * Signs what is sent on the link.
 *
 * @param link the link
 * @param passphrase the passphrase ('' none)
 * @returns how it went
 */
export function useSigning(link: Pick<VehicleLink, 'connection'>, passphrase: string): ControlOutcome {
  const at = link.connection()
  if (at === null) {
    return refusal('vehicle.notConnected')
  }
  at.conn.useSigning(passphrase === '' ? null : policyOf(passphrase))

  return DONE
}

/**
 * Gives a vehicle a passphrase.
 *
 * @param at the vehicle
 * @param passphrase the passphrase ('' takes away the one it has)
 * @returns how it went
 */
async function given(at: NonNullable<ReturnType<VehicleLink['connection']>>, passphrase: string): Promise<ControlOutcome> {
  try {
    const setup = new SigningSetup(at.conn, at.target)
    const { confirmed } = await (passphrase === '' ? setup.disable() : setup.provision(policyOf(passphrase)))

    return confirmed ? DONE : refusal('signing.reason.notConfirmed')
  } catch (error) {
    return refusal('signing.reason.failed', { error: String(error) })
  }
}

/**
 * Gives the vehicle a passphrase to sign with; from then on it answers nothing that isn't signed with it, except on its USB.
 *
 * @param link the link
 * @param passphrase the passphrase ('' takes away the one it has)
 * @returns how it went
 */
export function giveSigning(
  link: Pick<VehicleLink, 'connection' | 'vehicle'>, passphrase: string,
): Promise<ControlOutcome> {
  const at = link.connection()
  if (at === null) {
    return Promise.resolve(refusal('vehicle.notConnected'))
  }

  return link.vehicle().heartbeat?.armed === true ? Promise.resolve(refusal('action.reason.armed')) : given(at, passphrase)
}
