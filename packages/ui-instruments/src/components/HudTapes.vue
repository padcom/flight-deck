<template>
  <g class="tapes">
    <defs>
      <clipPath :id="`${uid}-sides`"><path d="M0 55h76v180h-76zM344 55h76v180h-76z" /></clipPath>
      <clipPath :id="`${uid}-top`"><rect x="110" y="6" width="200" height="34" /></clipPath>
    </defs>
    <g :clip-path="`url(#${uid}-sides)`">
      <template v-for="side in sides" :key="side.id">
        <rect class="tape" :x="side.x" y="55" width="76" height="180" />
        <g :data-hud="`${side.id}-tape`" :transform="side.move">
          <template v-for="tick in side.ticks" :key="tick">
            <line class="line" :x1="side.edge" :x2="side.edge + side.inward * 10" :y1="side.y(tick)" :y2="side.y(tick)" />
            <text class="tick" :x="side.edge + side.inward * 14" :y="side.y(tick) + 4" :text-anchor="side.anchor">
              {{ tick }}
            </text>
          </template>
          <path v-if="side.target !== null" class="target" :d="side.target" :data-target="side.id" />
        </g>
      </template>
    </g>
    <g v-if="heading !== undefined" :clip-path="`url(#${uid}-top)`">
      <rect class="tape" x="110" y="6" width="200" height="34" />
      <g data-hud="heading-tape" :transform="tapeMove('heading', heading)">
        <template v-for="tick in HEADING_TICKS" :key="tick.at">
          <line class="line" :x1="210 + tick.at * px" :x2="210 + tick.at * px" y1="32" y2="40" />
          <text class="tick" :x="210 + tick.at * px" y="26" text-anchor="middle">{{ tick.label }}</text>
        </template>
        <path v-if="course !== null" class="target" :d="`M${course} 40l-6 -9h12z`" data-target="heading" />
      </g>
    </g>
  </g>
</template>

<script setup lang="ts">
// The HUD's tapes: the speed on the left, the altitude on the right, the heading on top, each with a mark at what the vehicle
// makes for. The boxes with the numbers are drawn over their middles.
import { computed, useId } from 'vue'
import type { HudModel } from '../lib/model'
import type { HudMore } from '../lib/more'
import { HEADING_TICKS, TAPE_PX, nearest, tapeMove, ticksAbout } from '../lib/tape'

const props = defineProps<{
  /** What to draw. */
  model: HudModel
  /** What the vehicle makes for. */
  targets: HudMore['targets']
}>()

const uid = useId()
const px = TAPE_PX.heading

/** Where the tapes at the sides are: the edge that faces the horizon, and which way is away from it. */
const SIDES = [
  { id: 'speed', x: 0, edge: 76, inward: -1, anchor: 'end' },
  { id: 'altitude', x: 344, edge: 344, inward: 1, anchor: 'start' },
] as const

/**
 * The mark of what the vehicle makes for, on a tape at a side.
 *
 * @param side the tape
 * @param value the value now
 * @returns its path, or null when there is none
 */
function targetOf(side: typeof SIDES[number], value: number): string | null {
  const target = props.targets[side.id]

  return target === undefined
    ? null
    : `M${side.edge} ${145 - nearest(side.id, target, value) * TAPE_PX[side.id]}l${side.inward * 12} -7v14z`
}

const sides = computed(() => SIDES.flatMap(side => {
  const { value } = props.model[side.id]

  return value === undefined
    ? []
    : [{
      ...side, move: tapeMove(side.id, value), ticks: ticksAbout(side.id, value), target: targetOf(side, value),
      y: (tick: number): number => 145 - tick * TAPE_PX[side.id],
    }]
}))
const heading = computed(() => props.model.heading.value)
const course = computed(() => {
  const { heading: target } = props.targets

  return target === undefined || heading.value === undefined ? null : 210 + nearest('heading', target, heading.value) * px
})
</script>
