<template>
  <div class="readout" data-testid="map-readout">
    <span v-if="position">{{ t('flight.readout.position', position) }}</span>
    <span v-if="wind" class="wind">
      <svg viewBox="-10 -10 20 20" aria-hidden="true">
        <path :transform="`rotate(${wind.from})`" d="M0 9L-5 -2H-1V-9H1V-2H5Z" />
      </svg>
      {{ t('flight.readout.wind', wind) }}
    </span>
    <span v-if="remoteId" :class="{ bad: !remoteId.good }" data-testid="remote-id">{{ remoteId.text }}</span>
    <span v-if="kIndex !== null" :class="{ bad: kIndex > MOST_K }" data-testid="k-index">
      {{ t('flight.readout.kIndex', { value: kIndex }) }}
    </span>
  </div>
</template>

<script setup lang="ts">
// The read-out on Flight Data's map: where the vehicle is, and the wind (the arrow points where it blows).
import type { RemoteIdState } from '@flight-deck/contract'
import { useIntervalFn, watchImmediate } from '@vueuse/core'
import { formatNumber } from '@flight-deck/ui-instruments'
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { inHeight, inSpeed } from '../units'

const { t } = useI18n()
const { state } = useVehicle()
const { units, settings } = usePreferences()
const { remoteId: { state: rid }, ground } = useTools()

/** Beyond this the GPS and the compass may be disturbed. */
const MOST_K = 4

/** How often it is asked for (ms). */
const K_EVERY = 3 * 3_600_000
const kIndex = shallowRef<number | null>(null)

/** Asks for the K-index. */
async function askK(): Promise<void> {
  kIndex.value = settings.kIndex.value ? await ground.kIndex() : null
}

useIntervalFn(askK, K_EVERY)
watchImmediate(settings.kIndex, askK)

/**
 * What the transmitter of the Remote ID says.
 *
 * @param arm whether the vehicle may be armed; null while it says nothing
 * @param on whether it is told what to send
 * @returns what is shown, or null for nothing
 */
function transmitter(arm: RemoteIdState['arm'], on: boolean): { good: boolean, text: string } | null {
  if (arm === null) {
    return on ? { good: false, text: t('flight.readout.remoteIdSilent') } : null
  }
  const text = arm.good ? t('flight.readout.remoteIdGood') : t('flight.readout.remoteIdBad', { why: arm.error })

  return { good: arm.good, text }
}

const remoteId = computed(() => {
  const { on, arm, emergency } = rid.value

  return emergency ? { good: false, text: t('flight.readout.remoteIdEmergency') } : transmitter(arm, on)
})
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

.readout .bad {
  color: var(--color-on-error);
  background: var(--color-error);
}

.wind svg {
  width: 1em;
  fill: currentcolor;
}
</style>
