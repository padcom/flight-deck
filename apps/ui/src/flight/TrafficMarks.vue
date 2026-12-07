<template>
  <svg
    class="map-svg" :width="size.width" :height="size.height"
    role="group" :aria-label="t('flight.trafficMarks')" data-testid="traffic"
  >
    <g
      v-for="one in marks" :key="one.icao" class="aircraft" :class="`threat-${one.threat}`"
      :transform="`translate(${one.at.x.toFixed(1)} ${one.at.y.toFixed(1)})`"
      role="img" :aria-label="one.label"
    >
      <path d="M0 -12 L3 -3 L12 3 L12 6 L3 3 L2 9 L5 12 L-5 12 L-2 9 L-3 3 L-12 6 L-12 3 L-3 -3 Z"
        :transform="`rotate(${one.heading - (bearing ?? 0)})`"
      />
      <text v-for="(line, i) in one.lines" :key="i" :y="26 + i * 14" text-anchor="middle">{{ line }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The other aircraft that are heard (ADS-B), over the map.
import type { Aircraft } from '@flight-deck/contract'
import type { Point, Size } from '@flight-deck/ui-map'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** Which way is up on the map (degrees; nothing: north). */
  bearing?: number | undefined
}>()

const { t } = useI18n()
const { traffic } = useTools().link

/** What is said of a threat, by its level. */
const THREATS = ['flight.threat.none', 'flight.threat.low', 'flight.threat.high']

/**
 * What is said of an aircraft.
 *
 * @param one the aircraft
 * @returns the lines
 */
function linesOf(one: Aircraft): string[] {
  const name = one.callsign || one.icao.toString(16).toUpperCase()

  return [
    t('flight.aircraft', { name, alt: Math.round(one.alt) }),
    t('flight.aircraftSpeed', { speed: Math.round(one.speed), climb: one.climb.toFixed(1) }),
    ...one.squawk === '' ? [] : [t('flight.squawk', { code: one.squawk })],
    ...THREATS.slice(one.threat, one.threat + 1).map(key => t(key)).filter(Boolean),
  ]
}

const marks = computed(() => traffic.value.map(one => ({
  icao: one.icao, heading: one.heading, threat: one.threat, at: props.place(one.lat, one.lon), lines: linesOf(one),
  label: linesOf(one).join(', '),
})))
</script>

<style lang="postcss" scoped>
.aircraft {
  fill: #ffd166;
  stroke: #000;
}

.threat-1 {
  fill: #ff922b;
}

.threat-2 {
  fill: #ff4d4d;
}

.aircraft text {
  font-size: var(--font-size-sm);
  paint-order: stroke;
  stroke-width: 3px;
}
</style>
