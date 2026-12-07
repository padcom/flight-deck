<template>
  <svg
    ref="root"
    class="hud"
    :class="{ silent: model.silent }"
    viewBox="0 0 420 290"
    role="img"
    :aria-label="label"
  >
    <defs>
      <pattern :id="`${uid}-hatch`" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect class="hatch-ground" width="10" height="10" />
        <rect class="hatch-line" width="1.5" height="10" />
      </pattern>
    </defs>
    <g v-if="attitude" class="horizon" :class="{ old: attitudeOld }">
      <g :data-hud="fixed ? null : 'roll'" :transform="fixed ? undefined : `rotate(${-attitude.roll} 210 145)`">
        <g data-hud="pitch" :transform="`translate(0 ${attitude.pitch * 5})`">
          <rect class="sky" x="-300" y="-900" width="1020" height="1045" />
          <rect class="ground" x="-300" y="145" width="1020" height="1045" />
          <line class="line" x1="-300" y1="145" x2="720" y2="145" stroke-width="2" />
          <line
            v-for="rung in LADDER"
            :key="rung"
            class="line rung"
            :x1="rung % 20 === 0 ? 170 : 185"
            :x2="rung % 20 === 0 ? 250 : 235"
            :y1="145 - rung * 5"
            :y2="145 - rung * 5"
            stroke-width="1.5"
          />
          <template v-for="rung in LADDER" :key="`word-${rung}`">
            <text class="rung-word" x="160" :y="149 - rung * 5" text-anchor="end">{{ rung }}</text>
            <text class="rung-word" x="260" :y="149 - rung * 5">{{ rung }}</text>
          </template>
        </g>
        <path v-if="!fixed" class="roll-pointer" d="M210 52l-7 12h14z" />
      </g>
    </g>
    <path v-if="attitude" class="roll-scale" :d="ROLL_SCALE" fill="none" />
    <HudTapes :model="model" :targets="more.targets" />
    <HudTurn :turn="more.turn" :crosstrack="more.crosstrack" :unit="units.altitude" :time="more.time ?? ''" />
    <g :data-hud="fixed ? 'wings' : null" :transform="fixed ? `rotate(${attitude?.roll ?? 0} 210 145)` : undefined">
      <path class="aircraft" d="M140 145h42l14 14 14-14M280 145h-42l-14 14-14-14" fill="none" />
      <path v-if="fixed" class="roll-pointer" d="M210 52l-7 12h14z" />
    </g>
    <g v-for="box in boxes" :key="box.id" class="box" :class="[box.id, { old: box.old, slow: box.id === 'speed' && more.slow }]">
      <rect :x="box.x" :y="box.y" width="76" :height="box.height" />
      <text
        class="number"
        :class="{ heading: box.id === 'heading' }"
        :data-hud="box.id"
        :x="box.x + 38"
        :y="box.textY"
        text-anchor="middle"
      >{{ box.text }}</text>
      <text v-if="box.unit" class="unit" :x="box.x + 38" :y="248" text-anchor="middle">{{ box.unit }}</text>
      <template v-if="box.old">
        <rect :fill="`url(#${uid}-hatch)`" :x="box.x" :y="box.y" width="76" :height="box.height" />
        <text class="stale-word" :x="box.x + 38" :y="box.wordY" text-anchor="middle">{{ t('hud.stale') }}</text>
      </template>
    </g>
    <template v-if="model.silent">
      <rect :fill="`url(#${uid}-hatch)`" width="420" height="290" />
      <rect class="tag-box" x="90" y="224" width="240" height="38" rx="3" />
      <text class="tag" x="210" y="249" text-anchor="middle">{{ tag }}</text>
    </template>
    <template v-else-if="attitudeOld">
      <rect class="tag-box" x="110" y="224" width="200" height="38" rx="3" />
      <text class="tag" x="210" y="249" text-anchor="middle">{{ t('hud.attitudeStale') }}</text>
    </template>
  </svg>
</template>

<script setup lang="ts">
import { useRafFn } from '@vueuse/core'
import { computed, onUpdated, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatNumber } from '../lib/format'
import { type HudFrame, type HudFrameSource, drawHudFrame, headingText } from '../lib/frame'
import type { HudModel, HudValue } from '../lib/model'
import HudTapes from './HudTapes.vue'
import HudTurn from './HudTurn.vue'
import type { HudMore } from '../lib/more'

// The heads-up display, drawn as SVG (the design's, 420 x 290): the horizon with its pitch ladder, the speed, altitude and
// heading boxes. From Drone Configurator: it draws a reactive model (model.ts), and, given a frame source (the frame path of
// docs/ELECTRON-UI.md), writes the moving parts (the horizon, the boxes' numbers) from the latest frame in its own
// requestAnimationFrame loop, past Vue (lib/frame.ts); after Vue changed it, the next frame is drawn again. It draws nothing
// else:
// the numbers are whatever the vehicle reported, a value it has not reported is a dash (and the horizon is not drawn without an
// attitude). When the vehicle is not heard from the whole picture is hatched and says "last heard"; when only one group has
// gone quiet, that value is dimmed, hatched and marked "stale" in words (never colour alone). The picture is described to a
// screen reader in words too, state included, since the text inside an image is not read.
const props = withDefaults(defineProps<{
  /** What to draw. */
  model: HudModel
  /** Whether the link is being brought back (the tag then says so). */
  reconnecting?: boolean
  /** Reads the latest values of the frame path, drawn at every animation frame (none: the model's only). */
  frame?: HudFrameSource
  /** The units the numbers are in, when they are not metres and metres a second. */
  units?: { speed: string, altitude: string }
  /** What else is drawn: what the vehicle makes for, how it turns, the time. */
  more?: HudMore
  /** Whether the horizon stays level, and the aircraft rolls. */
  fixed?: boolean
}>(), { more: () => ({ targets: {} }) })

const root = ref<SVGSVGElement | null>(null)
/** The sequence number of the frame drawn last (-1: draw the next one, whatever it is). */
let drawn = -1

/**
 * A frame not drawn yet.
 *
 * @param latest the latest frame, if any
 * @returns it, or null when there is none or it is drawn already
 */
function unseen(latest: HudFrame | null): HudFrame | null {
  return latest === null || latest.seq === drawn ? null : latest
}

/**
 * The frame to draw: a new one, when there is a source and the drawing is there.
 *
 * @returns the frame, or null
 */
function nextFrame(): HudFrame | null {
  const read = props.frame
  if (read === undefined || root.value === null) {
    return null
  }

  return unseen(read())
}

useRafFn(() => {
  const latest = nextFrame()
  if (latest !== null) {
    drawn = latest.seq
    drawHudFrame(root.value!, latest)
  }
})
// Vue drew the model's values over the frame's: the next frame draws again.
onUpdated(() => {
  drawn = -1
})

const LADDER = [90, 80, 70, 60, 50, 40, 30, 20, 10, -10, -20, -30, -40, -50, -60, -70, -80, -90]

/**
 * A mark of the roll scale, over the top of the picture.
 *
 * @param degrees where
 * @returns the mark's path
 */
function rollMark(degrees: number): string {
  const [sin, cos] = [Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180)]
  const at = (radius: number): string => `${(210 + radius * sin).toFixed(1)} ${(145 - radius * cos).toFixed(1)}`

  return `M${at(95)}L${at(degrees % 30 === 0 ? 105 : 100)}`
}

const ROLL_SCALE = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].map(rollMark).join('')
const { t } = useI18n()
const uid = useId()
const missing = computed(() => t('hud.missing'))

/**
 * A value as the boxes show it.
 *
 * @param value the HUD value
 * @param digits how many decimals
 * @returns the number, or a dash when the vehicle has not reported it
 */
function show(value: HudValue, digits: number): string {
  return value.value === undefined ? missing.value : formatNumber(value.value, digits)
}

/**
 * A value as a sentence has it.
 *
 * @param value the HUD value
 * @param digits how many decimals
 * @param unit the message that puts the number in words
 * @returns the number with its unit in words, or the words "not reported"
 */
function say(value: HudValue, digits: number, unit: string): string {
  return value.value === undefined ? t('hud.notReported') : t(unit, { value: formatNumber(value.value, digits) })
}

/**
 * The speed or the altitude as a sentence has it.
 *
 * @param id which
 * @param digits how many decimals
 * @returns the number with its unit
 */
function measured(id: 'speed' | 'altitude', digits: number): string {
  const unit = props.units?.[id]
  const { value } = props.model[id]

  return unit === undefined || value === undefined
    ? say(props.model[id], digits, `hud.say.${id}`)
    : `${formatNumber(value, digits)} ${unit}`
}

// The horizon is drawn only when both angles are known: an attitude that is half made up is worse than none.
const attitude = computed(() => {
  const { roll, pitch } = props.model

  return roll.value === undefined || pitch.value === undefined ? null : { roll: roll.value, pitch: pitch.value }
})
// Old values are marked one by one only while the vehicle as a whole is heard from (else the whole picture is hatched).
const old = (value: HudValue) => !props.model.silent && value.stale
const attitudeOld = computed(() => attitude.value !== null && (old(props.model.roll) || old(props.model.pitch)))
const tag = computed(() => t(props.reconnecting ? 'hud.lastHeardReconnecting' : 'hud.lastHeard'))
const heading = computed(() => {
  const degrees = props.model.heading.value

  return degrees === undefined ? missing.value : headingText(degrees)
})
/** Where each box is, and what it shows (the heading has no unit under it). */
const LAYOUT = [
  { id: 'speed', x: 0, y: 120, height: 50, textY: 153, wordY: 202, digits: 1, unit: 'hud.unit.speed' },
  { id: 'altitude', x: 344, y: 120, height: 50, textY: 153, wordY: 202, digits: 0, unit: 'hud.unit.altitude' },
  { id: 'heading', x: 172, y: 6, height: 34, textY: 30, wordY: 56, digits: 0, unit: '' },
] as const
const units = computed(() => ({ heading: '', speed: t('hud.unit.speed'), altitude: t('hud.unit.altitude'), ...props.units }))
const boxes = computed(() => LAYOUT.map(box => ({
  ...box,
  text: box.id === 'heading' ? heading.value : show(props.model[box.id], box.digits),
  unit: units.value[box.id],
  old: old(props.model[box.id]),
})))
// Which values are old, in words, for a screen reader (the whole picture being old is said by its tag).
const staleNames = computed(() => [
  ...(attitudeOld.value ? [t('hud.name.attitude')] : []),
  ...boxes.value.filter(box => box.old).map(box => t(`hud.name.${box.id}`)),
])
const label = computed(() => [
  t('hud.label', {
    roll: say(props.model.roll, 0, 'hud.say.degrees'),
    pitch: say(props.model.pitch, 0, 'hud.say.degrees'),
    speed: measured('speed', 1),
    altitude: measured('altitude', 0),
  }),
  props.model.silent ? `${tag.value}.` : '',
  staleNames.value.length > 0 ? t('hud.staleValues', { names: staleNames.value.join(', ') }) : '',
].filter(Boolean).join(' '))
</script>
