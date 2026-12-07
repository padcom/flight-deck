// What is around the vehicle, the passthrough to its serial ports, and the moving base, as the UI has them.
import type {
  ControlOutcome, MovingBaseSetup, MovingBaseState, PassthroughSetup, PassthroughState, ProximityReading,
} from '@flight-deck/contract'
import { type ShallowRef, shallowRef } from 'vue'
import type { ToolClient } from './toolStores'

/** What is around the vehicle and this computer. */
export interface AroundStore {
  /** What the vehicle's sensors see. */
  readings: ShallowRef<readonly ProximityReading[]>
  /** The passthrough. */
  passthrough: ShallowRef<PassthroughState>
  /** The passthrough that is to be started. */
  passthroughForm: ShallowRef<PassthroughSetup>
  /** The moving base. */
  base: ShallowRef<MovingBaseState>
  /** The moving base that is to be followed. */
  baseForm: ShallowRef<MovingBaseSetup>
  /** Looks around, or no more. */
  look(on: boolean): Promise<ControlOutcome>
  /** Starts the passthrough, or stops it. */
  setPassthrough(on: boolean): Promise<ControlOutcome>
  /** Follows the moving base, or no more. */
  setBase(on: boolean): Promise<ControlOutcome>
}

/**
 * The store.
 *
 * @param client the backend client
 * @param offs what stops following the backend
 * @returns the store
 */
export function createAroundStore(client: ToolClient, offs: (() => void)[]): AroundStore {
  const refs = {
    readings: shallowRef<readonly ProximityReading[]>([]),
    passthrough: shallowRef<PassthroughState>({ on: false, toVehicle: 0, fromVehicle: 0 }),
    passthroughForm: shallowRef<PassthroughSetup>({ device: 2, baud: 0, port: 5001 }),
    base: shallowRef<MovingBaseState>({ on: false, place: null, rally: null }),
    baseForm: shallowRef<MovingBaseSetup>({ path: '', baud: 9600, rally: false, alt: 50 }),
  }
  const follow = <T>(to: ShallowRef<T>) => (now: T): void => {
    to.value = now
  }
  offs.push(
    client.on('around.readings', follow(refs.readings)),
    client.on('passthrough.state', follow(refs.passthrough)),
    client.on('base.state', follow(refs.base)),
  )

  return {
    ...refs,
    look: on => client.request('around.look', { on }),
    setPassthrough: on => (on
      ? client.request('passthrough.start', refs.passthroughForm.value)
      : client.request('passthrough.stop')),
    setBase: on => (on ? client.request('base.start', refs.baseForm.value) : client.request('base.stop')),
  }
}
