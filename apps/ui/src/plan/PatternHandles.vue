<template>
  <svg ref="root" class="map-svg" :width="size.width" :height="size.height" data-testid="pattern-handles">
    <polyline v-if="route !== ''" class="survey-preview" :points="route" aria-hidden="true" />
    <g
      v-for="handle in placed" :key="handle.index" class="plan-pin area-handle" :class="{ grip: handle.grip }" role="button"
      tabindex="0" :transform="`translate(${handle.at.x.toFixed(1)} ${handle.at.y.toFixed(1)})`" :data-handle="handle.index"
      :aria-label="t('plan.area.handle', { name: handle.text })"
      @pointerdown.stop="grip.begin($event, 'move', handle.index)" @pointermove="grip.move($event)"
      @pointerup="grip.end($event)" @pointercancel="grip.lost($event)" @lostpointercapture="grip.lost($event)"
      @keydown="nudge($event, handle.index, handle.at)"
    >
      <circle r="11" /><text y="4" text-anchor="middle">{{ handle.text }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The pattern being made, over the map: its route, and its points to be dragged (or nudged with Shift and an arrow).
import { type BareItem, type Position, bearingBetween, definitionOf, distanceBetween, offsetPlace } from '@flight-deck/mission'
import { type Point, type Size, type View, placeAt } from '@flight-deck/ui-map'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePatterns } from './patterns'
import { nudgeOf, usePlanDrag } from './planDrag'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** What the map shows. */
  view: View
}>()

const { t } = useI18n()
const { handles, items, move } = usePatterns()
const root = ref<SVGElement | null>(null)
const grip = usePlanDrag({
  pointOf: event => {
    const box = root.value!.getBoundingClientRect()

    return { x: event.clientX - box.left, y: event.clientY - box.top }
  },
  placeAt: point => placeAt(props.view, props.size, point),
  canInsert: () => false,
  moved: (index, to) => move(index, to),
  inserted: () => undefined,
})
const placed = computed(() => handles.value.map((handle, index) => {
  const held = grip.moving.value

  return { ...handle, index, at: held?.id === index ? held.at : props.place(handle.lat, handle.lon) }
}))
/** LOITER_TO_ALT: a circle, which is drawn as one. */
const CIRCLE = 31
const TURNS = Array.from({ length: 37 }, (_, i) => i * 10)

/**
 * Where an item is.
 *
 * @param item the item
 * @returns its place
 */
function placesOf(item: BareItem): Position[] {
  return [{ lat: item.lat!, lon: item.lon! }]
}

/**
 * A circle as it is drawn, up to where it is left for the next place.
 *
 * @param item the circle
 * @param next the place
 * @returns the places
 */
function circleOf(item: BareItem, next: Position): Position[] {
  const [centre] = placesOf(item)
  const radius = Number(item.p2)
  const far = Math.max(1, distanceBetween(centre!, next))
  const off = Math.acos(Math.min(1, Math.abs(radius) / far)) * 180 / Math.PI
  const left = bearingBetween(centre!, next) - Math.sign(radius) * off

  return TURNS.map(angle => offsetPlace(centre!, Math.abs(radius), left + Math.sign(radius) * angle))
}

const flown = computed(() => (items.value ?? []).filter(({ command, lat }) => definitionOf(command).nav && lat !== null))

const route = computed(() => flown.value
  .flatMap((item, i) => (item.command === CIRCLE ? circleOf(item, placesOf(flown.value[i + 1]!)[0]!) : placesOf(item)))
  .map(({ lat, lon }) => props.place(lat, lon)).map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '))

/**
 * Shift and an arrow take a point a few pixels that way.
 *
 * @param event the key
 * @param index the point
 * @param at where it is
 */
function nudge(event: KeyboardEvent, index: number, at: Point): void {
  const by = nudgeOf(event)
  if (by) {
    event.preventDefault()
    event.stopPropagation()
    move(index, placeAt(props.view, props.size, { x: at.x + by.x, y: at.y + by.y }))
  }
}

onBeforeUnmount(() => grip.cancel())
</script>
