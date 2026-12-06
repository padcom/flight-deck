<template>
  <ConfigPage v-if="page !== undefined" :page="page" :title="title">
    <EscCalibrationAction />
  </ConfigPage>
  <section v-else class="esc-only" :aria-label="title" data-screen="ConfigESCCalibration">
    <h2 class="title">{{ title }}</h2>
    <EscCalibrationAction />
  </section>
</template>

<script setup lang="ts">
// Mission Planner's ESC Calibration page (ConfigESCCalibration): its parameter fields (MOT_PWM_TYPE, the PWM range, the spins),
// a ConfigPage from its spec, with the calibration under them in place of MP's button, which the page's list of buttons not
// here yet then leaves out. A vehicle without the fields gets the calibration alone.
import { computed } from 'vue'
import { useParams } from '../backend/params'
import ConfigPage from './ConfigPage.vue'
import EscCalibrationAction from './EscCalibrationAction.vue'
import { describePage, paramsOf } from './descriptor'
import { paramSpecOf } from './specs'

defineProps<{
  /** Its title. */
  title: string
}>()

const params = useParams()

const page = computed(() => {
  const spec = paramSpecOf('ConfigESCCalibration')
  const described = spec === undefined ? undefined : describePage(spec, name => params.has(name))

  return described === undefined || paramsOf(described).length === 0 ? undefined : { ...described, actions: [] }
})
</script>

<style lang="postcss" scoped>
.esc-only {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-6);
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}
</style>
