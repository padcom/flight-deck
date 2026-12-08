// Whether the vehicle can still get home, worked out every second while it flies, on whatever screen.
import type { VehicleState } from '@flight-deck/contract'
import { useIntervalFn } from '@vueuse/core'
import { type Ref, type ShallowRef, shallowRef } from 'vue'
import type { ParamStore } from '../backend/params'
import type { VehicleStore } from '../backend/vehicle'
import { injectable } from '../injectable'
import { type Homeward, homewardOf, isAway, levelIn } from './homeward'

/** What a battery says for longer than this ago is not known (ms). */
const FRESH_MS = 10_000

/** Over how long the current is taken together (s): what is done now, and the flight of late. The larger counts. */
const SPANS = [15, 120]

/** Whether it can still get home; null while it doesn't fly. */
export type HomewardRef = ShallowRef<Homeward | null>

/**
 * The current, taken together over some time, with what it is now.
 *
 * @param before what it was, over each time (none: it begins)
 * @param current the current now (A)
 * @returns what it is
 */
export function averaged(before: readonly number[], current: number): number[] {
  return SPANS.map((span, i) => {
    const was = before[i] ?? current

    return was + (current - was) / span
  })
}

/**
 * The current, with what the battery says now.
 *
 * @param before what it was
 * @param battery the battery
 * @returns what it is: not known when the battery has said nothing lately
 */
function nextCurrents(before: readonly number[], battery: VehicleState['battery']): number[] {
  return battery === null || Date.now() - battery.at > FRESH_MS ? [] : averaged(before, battery.current ?? 0)
}

/**
 * Whether the vehicle can still get home, worked out every second.
 *
 * @param vehicle the vehicle
 * @param params its parameters
 * @param reserve the part of the battery that is to be left (%)
 * @returns whether
 */
export function createHomeward(
  vehicle: Pick<VehicleStore, 'link' | 'state'>, params: Pick<ParamStore, 'values'>, reserve: Ref<number>,
): HomewardRef {
  const homeward: HomewardRef = shallowRef(null)
  let currents: number[] = []
  useIntervalFn(() => {
    const [connected, { value: state }] = [vehicle.link.value.kind === 'connected', vehicle.state]
    currents = isAway(state) ? nextCurrents(currents, state.battery) : []
    const charge = { current: Math.max(0, ...currents), reserve: reserve.value }
    homeward.value = connected && isAway(state)
      ? homewardOf(state, params.values.value, charge, levelIn(homeward.value))
      : null
  }, 1000)

  return homeward
}

/** Whether the vehicle can still get home: what makes and provides it, what injects it, and its key. */
export const [provideHomeward, useHomeward, HOMEWARD] = injectable('way home', createHomeward)
