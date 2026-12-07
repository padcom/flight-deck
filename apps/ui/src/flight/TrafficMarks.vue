<template>
  <svg
    class="map-svg" :width="size.width" :height="size.height"
    role="group" :aria-label="t('flight.trafficMarks')" data-testid="traffic"
  >
    <g
      v-for="one in marks" :key="one.icao" class="aircraft" :class="[one.kind, `threat-${one.threat}`]"
      :transform="`translate(${one.at.x.toFixed(1)} ${one.at.y.toFixed(1)})`"
      role="img" :aria-label="one.label"
    >
      <path :d="SHAPES[one.kind]"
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

/** What each kind looks like. */
const SHAPES: Readonly<Record<string, string>> = {
  aircraft: 'M0 -12 L3 -3 L12 3 L12 6 L3 3 L2 9 L5 12 L-5 12 L-2 9 L-3 3 L-12 6 L-12 3 L-3 -3 Z',
  ship: 'M0 -13 L5 -5 L5 12 L-5 12 L-5 -5 Z',
  obstacle: 'M-6 0 a6 6 0 1 0 12 0 a6 6 0 1 0 -12 0 Z',
}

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

/** What is said of each kind. */
const WORDS = {
  aircraft: linesOf,
  ship: (one: Aircraft) => [one.callsign || String(one.icao), t('flight.shipSpeed', { speed: one.speed.toFixed(1) })],
  obstacle: () => [t('flight.obstacle')],
}

const marks = computed(() => traffic.value.map(one => {
  const { icao, heading, threat, kind = 'aircraft' } = one
  const lines = WORDS[kind](one)

  return { icao, heading, threat, kind, lines, at: props.place(one.lat, one.lon), label: lines.join(', ') }
}))
</script>

<style lang="postcss" scoped>
.aircraft {
  fill: #ffd166;
  stroke: #000;
}

.ship {
  fill: #4dabf7;
}

.obstacle {
  fill: #ff4d4d;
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
