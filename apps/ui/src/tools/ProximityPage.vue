<template>
  <section class="proximity" :aria-label="t('tools.tab.proximity')" data-testid="proximity">
    <p v-if="readings.length === 0" class="note">{{ t('proximity.none') }}</p>
    <svg viewBox="-110 -110 220 220" role="img" :aria-label="t('proximity.around')">
      <g class="rings">
        <template v-for="ring in 5" :key="ring">
          <circle :r="ring * 20" />
          <text x="2" :y="-ring * 20 + 6">{{ t('proximity.metres', { distance: range * ring / 5 }) }}</text>
        </template>
        <line v-for="way in 8" :key="way" y2="-100" :transform="`rotate(${way * 45})`" />
      </g>
      <path class="vehicle" d="M0 -7L5 6L0 3L-5 6z" />
      <g v-for="(arc, i) in arcs" :key="i" :class="arc.near" :data-seen="arc.distance">
        <path class="arc" :d="arc.path" />
        <text v-if="!arc.scan" :x="arc.x" :y="arc.y" text-anchor="middle" dominant-baseline="middle">
          {{ t('proximity.metres', { distance: arc.distance.toFixed(1) }) }}
        </text>
      </g>
    </svg>
    <p v-for="one in upright" :key="String(one.way)" :data-way="one.way">
      {{ t(`proximity.${one.way}`, { distance: one.distance.toFixed(1) }) }}
    </p>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Proximity: what the vehicle's sensors see around it.
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { arcsOf, rangeOf } from './proximity'

const { t } = useI18n()
const { around } = useTools()
const { readings } = around
const range = computed(() => rangeOf(readings.value))
const arcs = computed(() => arcsOf(readings.value, range.value))
const upright = computed(() => readings.value.filter(({ way }) => typeof way === 'string'))

onMounted(() => around.look(true))
onBeforeUnmount(() => around.look(false))
</script>

<style lang="postcss" scoped>
.proximity {
  padding: var(--space-4);
}

.note {
  color: var(--color-text-muted);
}

svg {
  width: min(100%, 80vh);
}

text {
  font-size: 5px;
  fill: currentcolor;
}

.rings circle,
.rings line {
  fill: none;
  stroke: var(--color-border);
  stroke-width: 0.5;
}

.rings text {
  fill: var(--color-text-muted);
}

.vehicle {
  fill: #74c0fc;
}

.arc {
  fill: none;
  stroke: #62e3a6;
  stroke-width: 2;
}

.mid .arc {
  stroke: #ffd166;
}

.near .arc {
  stroke: #ff6b6b;
}
</style>
