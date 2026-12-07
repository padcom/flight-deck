<template>
  <svg class="layout" viewBox="-110 -110 220 220" role="img" :aria-label="t('motors.layout')" data-testid="motor-layout">
    <path class="front" d="M 0 -18 L 10 8 L 0 2 L -10 8 Z" />
    <g v-for="one in spots" :key="one.motor" :transform="`translate(${one.x} ${one.y})`" :data-output="one.motor">
      <circle class="motor" r="20" />
      <text class="number" y="-1">{{ one.letter }}{{ one.motor }}</text>
      <text class="turn" y="14">{{ one.turn }}</text>
    </g>
  </svg>
</template>

<script setup lang="ts">
// The motors of a frame seen from above, its front up: the letter of each in the test's order, the number of its output, and
// which way it turns.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { type LaidMotor, letterOf } from './motors'

const props = defineProps<{
  /** The motors. */
  motors: readonly LaidMotor[]
}>()

/** How each way of turning is drawn. */
const TURNS: Readonly<Record<string, string>> = { CW: '↻', CCW: '↺' }

/** How far from the middle the furthest motor is drawn. */
const REACH = 85

const { t } = useI18n()
/** How far the furthest motor is. */
const most = computed(() => Math.max(0.01, ...props.motors.flatMap(({ roll, pitch }) => [Math.abs(roll), Math.abs(pitch)])))

/**
 * Whether another motor is on the same arm, over this one.
 *
 * @param one the motor
 * @param i its place in the list
 * @returns true when there is
 */
function isUnder(one: LaidMotor, i: number): boolean {
  return props.motors.slice(0, i).some(other => other.roll === one.roll && other.pitch === one.pitch)
}

const spots = computed(() => props.motors.map((one, i) => {
  const aside = isUnder(one, i) ? 24 : 0
  const scale = REACH / most.value

  return {
    motor: one.motor, letter: letterOf(one.order), turn: TURNS[one.turn],
    x: aside / 2 - one.roll * scale, y: aside - one.pitch * scale,
  }
}))
</script>

<style lang="postcss" scoped>
.layout {
  width: 220px;
  height: 220px;
  overflow: visible;
}

.motor {
  fill: var(--color-surface);
  stroke: var(--color-text-muted);
}

.front {
  fill: var(--color-text-muted);
}

.number,
.turn {
  font-size: 13px;
  text-anchor: middle;
  fill: currentcolor;
}
</style>
