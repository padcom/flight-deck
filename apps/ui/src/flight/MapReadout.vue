<template>
  <div class="readout" data-testid="map-readout">
    <span v-if="position">{{ t('flight.readout.position', position) }}</span>
    <span v-if="wind" class="wind">
      <svg viewBox="-10 -10 20 20" aria-hidden="true">
        <path :transform="`rotate(${wind.from})`" d="M0 9L-5 -2H-1V-9H1V-2H5Z" />
      </svg>
      {{ t('flight.readout.wind', wind) }}
    </span>
  </div>
</template>

<script setup lang="ts">
// The read-out on Flight Data's map: where the vehicle is, and the wind (the arrow points where it blows).
import { formatNumber } from '@flight-deck/ui-instruments'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { inHeight, inSpeed } from '../units'

const { t } = useI18n()
const { state } = useVehicle()
const { units } = usePreferences()
const position = computed(() => {
  const at = state.value.position

  return at === null
    ? null
    : {
      lat: at.lat.toFixed(6), lon: at.lon.toFixed(6), alt: formatNumber(inHeight(at.altMsl, units.value), 1),
      unit: units.value.height,
    }
})
const wind = computed(() => {
  const { windDirection, windSpeed } = state.value.values

  return typeof windDirection === 'number' && typeof windSpeed === 'number'
    ? { from: Math.round(windDirection), speed: formatNumber(inSpeed(windSpeed, units.value), 1), unit: units.value.speed }
    : null
})
</script>

<style lang="postcss" scoped>
.readout {
  position: absolute;
  left: var(--space-2);
  bottom: var(--space-2);
  display: grid;
  font-family: var(--font-mono);
  font-size: var(--font-size-sm);
  pointer-events: none;
}

.readout span {
  padding: 0 var(--space-2);
  color: var(--color-text);
  background: var(--color-map);
}

.wind svg {
  width: 1em;
  fill: currentcolor;
}
</style>
