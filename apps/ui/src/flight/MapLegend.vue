<template>
  <div v-if="legend && names.length > 0" class="map-legend" data-testid="map-legend">
    <button type="button" class="head" :aria-expanded="open" @click="open = !open">
      {{ t('flight.legend.title') }}
      <Icon :name="open ? 'chevron-down' : 'chevron-up'" />
    </button>
    <ul v-if="open">
      <li v-for="name in names" :key="name" :data-legend="name">
        <svg viewBox="0 0 28 14" width="28" height="14" aria-hidden="true">
          <g v-if="name === 'destination'" class="destination" transform="translate(14 7) scale(0.5)">
            <circle r="9" /><path d="M-14 0h28M0 -14v28" />
          </g>
          <path v-else-if="name === 'turn'" :class="name" d="M2 12Q14 -2 26 6" />
          <line v-else :class="name" x1="2" y1="7" x2="26" y2="7" />
        </svg>
        {{ t(`flight.legend.${name}`) }}
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
// The legend of Flight Data's map: what the lines and circles drawn about the vehicle mean (FlightMarks draws them, in the same
// colours). Only what is drawn is listed; it folds away, and stays as it was left. Config, Application, turns it off.
import { Icon } from '@flight-deck/design'
import type { LatLon } from '@flight-deck/ui-map'
import { modeFamilyOf } from '@flight-deck/contract'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { persisted } from '../settings'
import { useHomeward } from './homewardState'
import { legendOf } from './lines'

const props = defineProps<{
  /** How far from home the circle of the radio's range is (m; 0: there is none). */
  range: number
  /** Where home is. */
  home: LatLon | null
}>()

const { t } = useI18n()
const { state } = useVehicle()
const homeward = useHomeward()
const { reach, legend } = usePreferences().settings
const open = persisted(localStorage, 'flight-deck:map-legend', true, raw => (typeof raw === 'boolean' ? raw : undefined))
const plane = computed(() => state.value.heartbeat !== null && modeFamilyOf(state.value.heartbeat.type) === 'plane')
const reaching = computed(() => reach.value && homeward.value !== null && 'reach' in homeward.value)
const names = computed(() => legendOf(state.value, {
  plane: plane.value, reach: reaching.value, range: props.range > 0 && props.home !== null,
}))
</script>

<style lang="postcss" scoped>
.map-legend {
  position: absolute;
  right: var(--space-2);
  bottom: calc(var(--space-6) + var(--space-3));
  max-width: 240px;
  font-size: var(--font-size-sm);
  color: var(--color-text);
  background: var(--color-map);
  border-radius: var(--radius-sm);
}

.head {
  display: flex;
  gap: var(--space-1);
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: var(--space-1) var(--space-2);
  font: inherit;
  font-weight: 600;
  color: inherit;
  cursor: pointer;
  background: none;
  border: 0;
}

ul {
  display: grid;
  gap: var(--space-1);
  padding: 0 var(--space-2) var(--space-2);
  margin: 0;
  list-style: none;
}

li {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

svg {
  flex: none;
}

line,
path,
circle {
  fill: none;
  stroke-width: 2;
}

.heading {
  stroke: #e03131;
}

.course {
  stroke: #212529;
  filter: drop-shadow(0 0 1px #fff);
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

.destination circle,
.destination path {
  stroke: #c2255c;
  stroke-width: 4;
}

.reach {
  stroke: #e8590c;
  stroke-width: 2.5;
}

.range {
  stroke: #1971c2;
  stroke-dasharray: 5 3;
}
</style>
