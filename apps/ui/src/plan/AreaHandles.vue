<template>
  <svg ref="root" class="map-svg" :width="size.width" :height="size.height">
    <g
      v-for="handle in placed" :key="handle.id" class="plan-pin area-handle" :class="handle.layer" role="button" tabindex="0"
      :transform="`translate(${handle.at.x.toFixed(1)} ${handle.at.y.toFixed(1)})`" :data-handle="handle.id"
      :aria-label="t('plan.area.handle', { name: handle.text })"
      @pointerdown.stop="grip.begin($event, 'move', handle.index)" @pointermove="grip.move($event)"
      @pointerup="grip.end($event)" @pointercancel="grip.lost($event)" @lostpointercapture="grip.lost($event)"
      @keydown.delete.prevent="onDelete($event, handle.id)"
    >
      <circle r="11" /><text y="4" text-anchor="middle">{{ handle.text }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The points of the areas of the layer being edited, to be dragged; Delete takes one out.
import { type Point, type Size, type View, placeAt } from '@flight-deck/ui-map'
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAreas } from './areas'
import { usePlanDrag } from './planDrag'

const props = defineProps<{
  /** Where a position is on the screen of the map. */
  place: (lat: number, lon: number) => Point
  /** The size of the map. */
  size: Size
  /** What the map shows. */
  view: View
}>()

const { t } = useI18n()
const { handles, layer, move, remove } = useAreas()
const root = ref<SVGElement | null>(null)
const own = computed(() => handles.value.filter(handle => handle.layer === layer.value))
const grip = usePlanDrag({
  pointOf: event => {
    const box = root.value!.getBoundingClientRect()

    return { x: event.clientX - box.left, y: event.clientY - box.top }
  },
  placeAt: point => placeAt(props.view, props.size, point),
  canInsert: () => false,
  moved: (index, to) => move(own.value[index]!.id, to),
  inserted: () => undefined,
})
const placed = computed(() => own.value.map((handle, index) => {
  const held = grip.moving.value

  return { ...handle, index, at: held?.id === index ? held.at : props.place(handle.lat, handle.lon) }
}))

/**
 * Takes a point out (a key held down takes out one).
 *
 * @param event the key
 * @param id the point
 */
function onDelete(event: KeyboardEvent, id: string): void {
  if (!event.repeat) {
    remove(id)
  }
}

onBeforeUnmount(() => grip.cancel())
</script>
