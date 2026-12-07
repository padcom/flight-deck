<template>
  <div class="rates">
    <Button :disabled="slow.length === 0" data-testid="osd-rates" @click="raise">{{ t('setup.osdRates.button') }}</Button>
    <span>{{ t('setup.osdRates.help') }}</span>
  </div>
</template>

<script setup lang="ts">
// Mission Planner's button for an OSD that listens to the vehicle's telemetry: the streams it draws from, twice a second (as
// drafts).
import { shownValue } from '@flight-deck/param-metadata'
import { Button } from '@flight-deck/design'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'

/** The streams an OSD draws from. */
const STREAMS = /^(?:SR|MAV)\d+_(?:EXT_STAT|EXTRA[123]|POSITION|RAW_CTRL|RAW_SENS|RC_CHAN)$/u

/** How often (Hz). */
const RATE = 2

const { t } = useI18n()
const params = useParams()
const slow = computed(() => [...params.values.value.keys()]
  .filter(name => STREAMS.test(name) && (shownValue(params.facts(name)) ?? 0) < RATE))

/** Makes the streams that are slower as fast as that. */
function raise(): void {
  slow.value.forEach(name => params.draft(name, RATE))
}
</script>

<style lang="postcss" scoped>
.rates {
  display: flex;
  gap: var(--space-3);
  align-items: center;
}

.rates span {
  color: var(--color-text-muted);
}
</style>
