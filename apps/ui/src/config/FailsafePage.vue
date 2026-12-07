<template>
  <ConfigPage :page="page" :title="title">
    <div class="live" data-testid="failsafe-live">
      <p class="state">
        <span>{{ t('setup.failsafe.mode', { mode: state.heartbeat?.modeName ?? '–' }) }}</span>
        <span>{{ t(state.heartbeat?.armed ? 'setup.failsafe.armed' : 'setup.failsafe.disarmed') }}</span>
      </p>
      <table>
        <tbody>
          <tr v-for="row in rows" :key="row.name">
            <th scope="row">{{ t(`setup.failsafe.${row.name}`) }}</th>
            <td v-for="n in COUNT" :key="n" :data-live="`${row.name}${n}`">{{ row.values[n - 1] || '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </ConfigPage>
</template>

<script setup lang="ts">
// Mission Planner's FailSafe page (ConfigFailSafe): its parameters, and what the vehicle hears from the radio and does with its
// outputs now, for trying a failsafe out on the ground.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import ConfigPage from './ConfigPage.vue'
import { describePage } from './descriptor'
import { paramSpecOf } from './specs'

defineProps<{
  /** Its title. */
  title: string
}>()

/** How many channels are shown. */
const COUNT = 8

const { t } = useI18n()
const params = useParams()
const { state } = useVehicle()
const page = computed(() => describePage(paramSpecOf('ConfigFailSafe')!, name => params.has(name)))
const rows = computed(() => [
  { name: 'radio', values: state.value.rc?.channels ?? [] },
  { name: 'outputs', values: Array.from({ length: COUNT }, (_, i) => state.value.values[`servo${i + 1}`] ?? 0) },
])
</script>

<style lang="postcss" scoped>
.live th,
.live td {
  min-width: 4em;
  padding: 0 var(--space-3) 0 0;
  font-weight: 400;
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.state {
  display: flex;
  gap: var(--space-4);
  margin: 0;
}
</style>
