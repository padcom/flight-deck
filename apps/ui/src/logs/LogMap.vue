<template>
  <FlightMap :tiles="tiles" :source="source" :follow-vehicle="false" :fit="track">
    <template #default="{ place, size }"><MapOverlay :source="source" :place="place" :size="size" /></template>
  </FlightMap>
</template>

<script setup lang="ts">
// Where a log's vehicle flew, and where it was at the time under the pointer.
import type { OpenLog } from '@flight-deck/contract'
import { FlightMap, MapOverlay, type MapSource, markOf } from '@flight-deck/ui-map'
import { useTiles } from '../map/tiles'
import { computed } from 'vue'
import { headingAt, placeAt } from './track'

const props = defineProps<{
  /** Where it flew. */
  track: OpenLog['track']
  /** The time under the pointer, or null. */
  time: number | null
}>()

const tiles = useTiles()
const source: MapSource = {
  kind: 'log',
  trail: computed(() => props.track),
  home: computed(() => props.track[0] ?? null),
  vehicle: computed(() => {
    const at = props.time === null ? -1 : placeAt(props.track, props.time)
    const place = props.track[at]

    return place === undefined ? null : markOf({ ...place, heading: headingAt(props.track, at), ageMs: 0 })
  }),
}
</script>
