// What Flight Data's map shows of the mission, the fences and the rally points: what the vehicle holds, and while that is not
// known, what the Flight Planner has.
import { type Areas, type Pin, emptyPlan, fencesFromWire, fromWire, pinsOf, rallyFromWire } from '@flight-deck/mission'
import { type ComputedRef, computed } from 'vue'
import { useMission } from '../backend/mission'
import { useAreas } from './areas'
import { usePlan } from './state'

/** What the map shows. */
export interface Shown {
  /** The mission's items that have a place. */
  pins: ComputedRef<Pin[]>
  /** The fences and the rally points. */
  areas: ComputedRef<Pick<Areas, 'fences' | 'rally'>>
}

/**
 * What the map shows.
 *
 * @returns it
 */
export function useHeld(): Shown {
  const { held } = useMission()
  const { pins } = usePlan()
  const { areas } = useAreas()

  return {
    pins: computed(() => {
      const { mission } = held.value

      return mission === null
        ? pins.value
        : pinsOf({ ...emptyPlan(), items: mission.map((item, i) => ({ ...fromWire(item), id: i + 1 })) })
    }),
    areas: computed(() => {
      const { fence, rally } = held.value

      return {
        fences: fence === null ? areas.value.fences : fencesFromWire([...fence]).fences,
        rally: rally === null ? areas.value.rally : rallyFromWire([...rally]),
      }
    }),
  }
}
