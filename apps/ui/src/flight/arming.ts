// Why the vehicle does not arm: the reasons it says ("PreArm: …" whenever its checks are run, "Arm: …" when arming is tried), as
// long as they hold; and what the user is putting right. The checks are run again and again while the reasons are looked at, so
// that a reason goes as soon as it is put right.
import type { VehicleMessage, VehicleState } from '@flight-deck/contract'
import { type Ref, ref, watch } from 'vue'
import type { VehicleStore } from '../backend/vehicle'
import { injectable } from '../injectable'

/** How often the checks are run while the reasons are looked at (ms). */
export const CHECK_MS = 10_000

/** How long what a run of the checks says may take to come (ms). */
const COMING_MS = 3000

/** How long a reason holds that is not said again (ms): the vehicle says them every 30 s by itself. */
const HOLDS_MS = 35_000

/** How long what was said when arming was tried is shown (ms). */
const TRIED_MS = 300_000

/** How far apart the reasons of one try may be said (ms). */
const TRY_MS = 5000

/** The reasons. */
export interface Reasons {
  /** What the checks say now. */
  now: string[]
  /** What only arming checks, and was said when it was last tried. */
  tried: string[]
}

/** Since when reasons count. */
export interface Since {
  /** The time now (ms). */
  now: number
  /** When the vehicle was armed last. */
  armed: number
  /** When the last run of the checks whose reasons have come began (0: none). */
  run: number
}

/**
 * What a reason is known by: its words, but not what it measured.
 *
 * @param text the reason
 * @returns the words
 */
export function sameAs(text: string): string {
  return text.replaceAll(/(?<![\w.])-?(?:\d+\.\d+|\d{2,})/gu, '#')
}

/**
 * The reasons said in some way since some time, each once as it was said last.
 *
 * @param messages the vehicle's messages, oldest first
 * @param way how they begin
 * @param since the time (ms)
 * @returns the reasons, by what they are known by
 */
function saidSince(messages: readonly VehicleMessage[], way: string, since: number): Map<string, string> {
  const said = messages.filter(({ at, text }) => at >= since && text.startsWith(way)).map(({ text }) => text.slice(way.length))

  return new Map(said.map(text => [sameAs(text), text]))
}

/**
 * The reasons that hold.
 *
 * @param messages the vehicle's messages, oldest first
 * @param since since when they count
 * @returns the reasons
 */
export function reasonsOf(messages: readonly VehicleMessage[], since: Since): Reasons {
  const checks = saidSince(messages, 'PreArm: ', Math.max(since.armed, since.run, since.now - HOLDS_MS))
  const last = messages.findLast(({ text }) => text.startsWith('Arm: '))?.at ?? 0
  const begun = Math.max(since.armed, since.now - TRIED_MS, last - TRY_MS)
  // (what the checks say by themselves too is gone when they no longer do)
  const also = saidSince(messages, 'PreArm: ', begun)
  const tried = [...saidSince(messages, 'Arm: ', begun)].filter(([key]) => !also.has(key)).map(([, text]) => text)

  return { now: [...checks.values()], tried }
}

/** How it is with arming; its message is `flight.arming.state.<it>`. */
export type Standing = 'none' | 'armed' | 'reasons' | 'ready' | 'waiting' | 'unsaid'

/**
 * Whether a vehicle is armed.
 *
 * @param state the vehicle
 * @returns true or false, or undefined when it has not said
 */
function isArmed(state: VehicleState): boolean | undefined {
  return state.heartbeat?.armed
}

/**
 * How it is with arming.
 *
 * @param state the vehicle
 * @param linked whether it is connected
 * @param reasons the reasons
 * @returns it
 */
export function standingOf(state: VehicleState, linked: boolean, reasons: Reasons): Standing {
  const { heartbeat, values } = state
  const known = [
    [!linked || heartbeat === null, 'none'],
    [isArmed(state), 'armed'],
    [reasons.now.length > 0, 'reasons'],
    [values.prearmReady === 0, 'waiting'],
    [reasons.tried.length > 0, 'reasons'],
    [values.prearmReady === 1, 'ready'],
  ] as const

  const [, standing] = known.find(([is]) => is) ?? [true, 'unsaid' as const]

  return standing
}

/** The state of the arming helper. */
export interface ArmingState {
  /** The reason the user went to put right, or null. */
  readonly followed: Ref<string | null>
  /** When the vehicle was armed last (ms). */
  readonly armed: Ref<number>
  /** When the last run of the checks whose reasons have come began (ms). */
  readonly run: Ref<number>
  /** Runs the checks, when the vehicle is there and not armed. */
  check(): Promise<void>
}

/**
 * The state of the arming helper.
 *
 * @param vehicle the vehicle
 * @returns the state
 */
export function createArming(vehicle: Pick<VehicleStore, 'link' | 'state' | 'act'>): ArmingState {
  const [followed, armed, run] = [ref<string | null>(null), ref(0), ref(0)]
  watch(() => isArmed(vehicle.state.value), is => {
    if (is) {
      armed.value = Date.now()
      followed.value = null
    }
  })

  return {
    followed, armed, run,
    check: async () => {
      if (vehicle.link.value.kind !== 'connected' || isArmed(vehicle.state.value) !== false) {
        return
      }
      const at = Date.now()
      if ((await vehicle.act({ do: 'prearm' })).ok) {
        setTimeout(() => {
          run.value = at
        }, COMING_MS)
      }
    },
  }
}

/** The state of the arming helper: what makes and provides it, what injects it, and its key. */
export const [provideArming, useArming, ARMING] = injectable('arming helper', createArming)
