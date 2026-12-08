// The reasons the vehicle does not arm, for a component that shows them: kept up to date while it is there.
import { useIntervalFn, useTimestamp } from '@vueuse/core'
import { type ComputedRef, computed, onActivated, onDeactivated } from 'vue'
import { useVehicle } from '../backend/vehicle'
import { CHECK_MS, type Reasons, type Standing, reasonsOf, standingOf, useArming } from './arming'
import { everySecond } from './clock'

/**
 * The reasons, kept up to date.
 *
 * @returns the reasons, and how it is with arming
 */
export function useArmingReasons(): { reasons: ComputedRef<Reasons>, standing: ComputedRef<Standing> } {
  const { messages, state, link } = useVehicle()
  const { armed, run, check } = useArming()
  const now = useTimestamp({ scheduler: everySecond })
  const { pause, resume } = useIntervalFn(() => void check(), CHECK_MS, { immediateCallback: true })
  // (Flight Data is kept while another screen is shown)
  onDeactivated(pause)
  onActivated(resume)
  const reasons = computed(() => reasonsOf(messages.value, { now: now.value, armed: armed.value, run: run.value }))

  return { reasons, standing: computed(() => standingOf(state.value, link.value.kind === 'connected', reasons.value)) }
}
