<template>
  <svg
    class="map-svg flight-marks" :width="size.width" :height="size.height"
    role="group" :aria-label="t('flight.marks')" data-testid="flight-marks"
  >
    <circle v-if="circle" class="range" :cx="circle.x" :cy="circle.y" :r="circle.r" data-testid="range-circle" />
    <polygon v-if="reach !== ''" class="reach" :points="reach" data-testid="reach">
      <title>{{ t('flight.home.reach') }}</title>
    </polygon>
    <polygon v-for="(points, i) in pictures" :key="`f${i}`" class="footprint" :points="points" />
    <circle v-for="(at, i) in shots" :key="`s${i}`" class="shot" r="3" :cx="at.x" :cy="at.y" />
    <template v-if="vehicle">
      <line
        v-for="one in lines" :key="one.name" class="direction" :class="one.name" :data-direction="one.name"
        :x1="vehicle.x" :y1="vehicle.y" :x2="one.x" :y2="one.y"
      />
      <polyline v-if="turn !== ''" class="direction turn" :points="turn" data-direction="turn" />
    </template>
    <g
      v-if="destination" class="destination" :transform="translated(destination)"
      role="img" :aria-label="t('flight.destination')"
    >
      <circle r="9" /><path d="M-14 0h28M0 -14v28" />
    </g>
    <g v-if="base" class="base" :transform="translated(base)" role="img" :aria-label="t('base.here')" data-testid="base-mark">
      <path d="M-9 8V-2L0 -10L9 -2V8z" />
    </g>
    <g v-for="(point, i) in marked" :key="`p${i}`" class="point" :transform="translated(point.at)" :data-point="point.name">
      <path d="M0 0l-7 -14a7.5 7.5 0 1 1 14 0z" /><text y="14" text-anchor="middle">{{ point.name }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// Over Flight Data's map: where the vehicle goes, the place it was sent to, the pictures it took, and the points of interest. The
// more pictures show a place, the denser it is drawn.
import type { LatLon, Point, Size } from '@flight-deck/ui-map'
import { offsetPlace } from '@flight-deck/mission'
import { modeFamilyOf } from '@flight-deck/contract'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'
import { destinationOf, directionsOf, footprint, turnOf } from './lines'
import { usePreferences } from '../preferences'
import { useHomeward } from './homewardState'
import { usePoints } from './points'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** Which way is up on the map (degrees; nothing: north). */
  bearing?: number | undefined
  /** How far from home the circle of the radio's range is (m; 0: there is none). */
  range: number
  /** Where home is. */
  home: LatLon | null
}>()

/** How long the lines are (px). */
const LENGTH = 300

const { t } = useI18n()
const { state } = useVehicle()
const params = useParams()
const { link: { shots: taken }, around } = useTools()
const points = usePoints()
const homeward = useHomeward()
const { reach: showReach } = usePreferences().settings

/**
 * Places as the points of a line.
 *
 * @param places the places
 * @returns the points
 */
function pointsOf(places: readonly LatLon[]): string {
  return places.map(({ lat, lon }) => props.place(lat, lon)).map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}

const translated = ({ x, y }: Point): string => `translate(${x.toFixed(1)} ${y.toFixed(1)})`
const vehicle = computed(() => (state.value.position === null
  ? null
  : props.place(state.value.position.lat, state.value.position.lon)))
const lines = computed(() => directionsOf(state.value).map(({ name, degrees }) => {
  const angle = (degrees - (props.bearing ?? 0)) * Math.PI / 180
  const { x, y } = vehicle.value ?? { x: 0, y: 0 }

  return { name, x: x + Math.sin(angle) * LENGTH, y: y - Math.cos(angle) * LENGTH }
}))
const plane = computed(() => state.value.heartbeat !== null && modeFamilyOf(state.value.heartbeat.type) === 'plane')
const turn = computed(() => pointsOf(turnOf(state.value, plane.value)))
const destination = computed(() => {
  const at = destinationOf(state.value)

  return at === null ? null : props.place(at.lat, at.lon)
})
const base = computed(() => {
  const at = around.base.value.place

  return at === null ? null : props.place(at.lat, at.lon)
})
const circle = computed(() => {
  if (props.range === 0 || props.home === null) {
    return null
  }
  const edge = offsetPlace(props.home, props.range, 90)
  const [{ x, y }, rim] = [props.place(props.home.lat, props.home.lon), props.place(edge.lat, edge.lon)]

  return { x, y, r: Math.hypot(rim.x - x, rim.y - y) }
})
const reach = computed(() => (
  showReach.value && homeward.value !== null && 'reach' in homeward.value ? pointsOf(homeward.value.reach) : ''
))
const marked = computed(() => points.value.map(({ name, lat, lon }) => ({ name, at: props.place(lat, lon) })))
const shots = computed(() => taken.value.map(({ lat, lon }) => props.place(lat, lon)))
/** How much the camera sees, as the vehicle's parameters say (none: what its pictures show isn't known). */
const field = computed(() => [params.facts('CAM1_HFOV').vehicle ?? 0, params.facts('CAM1_VFOV').vehicle ?? 0] as const)
const pictures = computed(() => (field.value.every(angle => angle > 0)
  ? taken.value.map(shot => pointsOf(footprint(shot, field.value)))
  : []))
</script>

<style lang="postcss" scoped>
.flight-marks {
  pointer-events: none;
}

.reach {
  fill: none;
  stroke: #e8590c;
  stroke-width: 2.5;
  filter: drop-shadow(0 0 1px #fff);
}

.range {
  fill: none;
  stroke: #1971c2;
  stroke-dasharray: 8 6;
  stroke-width: 2;
}

.direction {
  stroke-width: 2;
  fill: none;
}

.heading {
  stroke: #e03131;
}

.course {
  stroke: #212529;
}

.nav {
  stroke: #2b8a3e;
}

.target {
  stroke: #f08c00;
}

.turn {
  stroke: #f06595;
}

.destination {
  fill: none;
  stroke: #c2255c;
  stroke-width: 2.5;
}

.base path {
  fill: #1971c2;
  stroke: #fff;
  stroke-width: 2;
}

.point path {
  fill: #7950f2;
  stroke: #fff;
}

.point text {
  font-size: var(--font-size-sm);
  fill: #fff;
  stroke: #000;
  stroke-width: 3px;
  paint-order: stroke;
}

.shot {
  fill: #1971c2;
  stroke: #fff;
}

.footprint {
  fill: #1971c2;
  fill-opacity: 0.1;
  stroke: #1971c2;
  stroke-opacity: 0.3;
}
</style>
