<template>
  <ConfigPage :page="page" :title="title">
    <template #form="{ rows, change, settle }">
      <div class="failsafe" data-testid="failsafe-live">
        <div v-for="side in bars" :key="side.name" class="bars">
          <h3>{{ t(`setup.failsafe.${side.name}`) }}</h3>
          <PulseBar v-for="bar in side.bars" :key="bar.label" :label="bar.label" :pulse="bar.pulse" :data-live="bar.id" />
        </div>
        <div class="right">
          <p class="state" data-testid="failsafe-state">
            <strong :class="{ bad: lost }">{{ state.heartbeat?.modeName ?? '–' }}</strong>
            <strong>{{ t(state.heartbeat?.armed ? 'setup.failsafe.armed' : 'setup.failsafe.disarmed') }}</strong>
            <strong>{{ `${t('flight.health.gps')}: ${fix}` }}</strong>
          </p>
          <TuningBoxes
            :layout="LAYOUTS.ConfigFailSafe" :page="page" :rows="rows"
            @change="change" @keep="id => settle(id, 'keep')" @take="id => settle(id, 'take')"
          />
        </div>
      </div>
    </template>
  </ConfigPage>
</template>

<script setup lang="ts">
// Mission Planner's FailSafe page (ConfigFailSafe): what the vehicle hears from the radio and does with its outputs now, for
// trying a failsafe out on the ground, beside what it does when it loses the battery, the radio or the ground station.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { FIXES } from '../flight/health'
import ConfigPage from './ConfigPage.vue'
import PulseBar from './PulseBar.vue'
import TuningBoxes from './TuningBoxes.vue'
import { describePage } from './descriptor'
import { paramSpecOf } from './specs'
import { LAYOUTS } from './tuningLayout'

defineProps<{
  /** Its title. */
  title: string
}>()

/** The channels that are shown. */
const CHANNELS = Array.from({ length: 8 }, (_, i) => i + 1)

const { t } = useI18n()
const params = useParams()
const { state } = useVehicle()
const page = computed(() => describePage(paramSpecOf('ConfigFailSafe')!, name => params.has(name)))
const radio = computed(() => state.value.rc?.channels ?? [])

/** The throttle's pulse is so short that the radio is taken for lost. */
const lost = computed(() => (radio.value[2] ?? Infinity) < (params.facts('FS_THR_VALUE').vehicle ?? 0))
const fix = computed(() => t(`flight.health.fix.${FIXES[state.value.gps?.fix ?? 0] ?? 'none'}`))
const bars = computed(() => [
  {
    name: 'radio',
    bars: CHANNELS.map(n => ({ id: `radio${n}`, label: t('setup.radio.channel', { n }), pulse: radio.value[n - 1] ?? 0 })),
  },
  {
    name: 'outputs',
    bars: CHANNELS.map(n => ({
      id: `outputs${n}`, label: t('setup.table.servo', { n }), pulse: state.value.values[`servo${n}`] ?? 0,
    })),
  },
])
</script>

<style lang="postcss" scoped>
.failsafe {
  display: grid;
  grid-template-columns: minmax(150px, 1fr) minmax(150px, 1fr) minmax(300px, 1.6fr);
  gap: var(--space-5);
  max-width: 1100px;
}

.bars {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.bars h3 {
  margin: 0;
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}

.state {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0 0 var(--space-3);
  font-size: var(--font-size-lg);
}

.bad {
  color: var(--color-error);
}
</style>
