<template>
  <FlightMap :tiles="tiles" :source="source" :follow-vehicle="false" :fit="log.track" pickable @pick="pick">
    <template #default="{ place, size, view }">
      <svg class="tracks" :width="size.width" :height="size.height" aria-hidden="true">
        <polyline
          v-for="one in drawn" :key="one.name" :data-log-track="one.name" :stroke="one.colour" fill="none"
          :points="one.places.map(p => place(p.lat, p.lon)).map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')"
        />
      </svg>
      <MapOverlay :source="source" :place="place" :size="size" :bearing="view.bearing" />
    </template>
  </FlightMap>
  <div v-if="log.tracks.length > 1" class="choice" role="group" :aria-label="t('logs.tracks')">
    <label v-for="(one, i) in log.tracks" :key="one.name" :style="{ color: colourOf(i) }">
      <input v-model="ticked" type="checkbox" :value="one.name"> {{ one.name }}
    </label>
  </div>
</template>

<script setup lang="ts">
// Where a log's vehicle flew, and where it was at the time under the pointer; also where each of its sensors and estimates had
// it.
// A click on the path points at that time in the graphs.
import type { OpenLog } from '@flight-deck/contract'
import { FlightMap, MapOverlay, type MapSource, markOf } from '@flight-deck/ui-map'
import { useTiles } from '../map/tiles'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { colourOf } from './colours'
import { headingAt, nearest, placeAt } from './track'

const props = defineProps<{
  /** The log. */
  log: OpenLog
  /** The time under the pointer (s), or null. */
  time: number | null
}>()

const emit = defineEmits<{
  /** A place of the path was clicked, where the vehicle was at a time. */
  pick: [time: number]
}>()

const { t } = useI18n()
const tiles = useTiles()
const ticked = ref<string[]>([])
const drawn = computed(() => props.log.tracks
  .map((one, i) => ({ ...one, colour: colourOf(i) }))
  .filter(one => ticked.value.includes(one.name)))
const source: MapSource = {
  kind: 'log',
  trail: computed(() => props.log.track),
  home: computed(() => props.log.track[0] ?? null),
  vehicle: computed(() => {
    const at = props.time === null ? -1 : placeAt(props.log.track, props.time)
    const place = props.log.track[at]

    return place === undefined ? null : markOf({ ...place, heading: headingAt(props.log.track, at), ageMs: 0 })
  }),
}

/**
 * Points at the time the vehicle was nearest to a place.
 *
 * @param place the place
 * @param place.lat its latitude
 * @param place.lon its longitude
 */
function pick(place: { lat: number, lon: number }): void {
  const near = nearest(props.log.track, place)

  if (near !== undefined) {
    emit('pick', near.time)
  }
}
</script>

<style lang="postcss" scoped>
.tracks {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.tracks polyline {
  stroke-width: 2;
}

.choice {
  position: absolute;
  bottom: var(--space-2);
  left: var(--space-2);
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding: var(--space-1) var(--space-2);
  background: var(--color-surface);
}
</style>
