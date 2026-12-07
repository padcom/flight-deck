<template>
  <ConfigPage :page="form" :title="title" warn @changed="follow">
    <div v-if="sliders.length > 0" class="sliders" data-testid="tuning-sliders">
      <label v-for="slider in sliders" :key="slider.name" class="slider">
        <span class="name">{{ t(`setup.tuning.${slider.id}`) }}</span>
        <input
          type="range" :min="slider.min" :max="slider.max" :step="slider.step" :value="valueOf(slider.name)"
          :disabled="!connected" :data-slider="slider.id"
          @input="event => slide(slider, Number((event.target as HTMLInputElement).value))"
        >
        <output>{{ formatNumber(valueOf(slider.name), 3) }}</output>
        <span class="note">{{ t(`setup.tuning.${slider.id}Help`) }}</span>
      </label>
    </div>
    <label v-else class="lock">
      <Checkbox v-model="locked" data-testid="tuning-lock" />
      <span>{{ t('setup.tuning.lock') }}</span>
    </label>
  </ConfigPage>
</template>

<script setup lang="ts">
// Mission Planner's Basic Tuning of a multicopter (sliders over the parameters) and its Extended Tuning, where roll and pitch can
// be changed together. What is changed are drafts, written with the others.
import { shownValue } from '@flight-deck/param-metadata'
import { Checkbox } from '@flight-deck/design'
import { formatNumber } from '@flight-deck/ui-instruments'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import ConfigPage from './ConfigPage.vue'
import { type PageDescriptor, describePage, paramsOf } from './descriptor'
import { groupPage } from './groups'
import { paramSpecOf } from './specs'
import { type Slider, alike, pairOf, slid, slidersOf } from './tuning'

const props = defineProps<{
  /** Its title. */
  title: string
  /** Whether it is the one with sliders. */
  basic?: boolean
}>()

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()
const connected = computed(() => vehicle.link.value.kind === 'connected')
const sliders = computed(() => (props.basic ? slidersOf(name => params.has(name)) : []))
const form = computed<PageDescriptor>(() => {
  const spec = paramSpecOf('ConfigArducopter')!
  const basic = groupPage('config.basic-tuning-copter', 'ConfigSimplePids', params.values.value.keys())

  return props.basic ? basic! : describePage(spec, name => params.has(name))
})

/**
 * A parameter's value, as drafted or as the vehicle has it.
 *
 * @param name the parameter
 * @returns the value
 */
function valueOf(name: string): number {
  return shownValue(params.facts(name)) ?? 0
}

const locked = ref(alike(new Map(paramsOf(form.value).map(({ id }) => [id, valueOf(id)]))))

/**
 * Moves a slider.
 *
 * @param slider the slider
 * @param value where to
 */
function slide(slider: Slider, value: number): void {
  slid(slider, value).filter(([name]) => params.has(name)).forEach(([name, to]) => params.draft(name, to))
}

/**
 * Changes the one that goes with a parameter that was changed, when roll and pitch go together.
 *
 * @param name the parameter
 * @param value its value
 */
function follow(name: string, value: number): void {
  const others = sliders.value.length === 0 && locked.value ? [pairOf(name) ?? ''] : []
  others.filter(other => params.has(other)).forEach(other => params.draft(other, value))
}
</script>

<style lang="postcss" scoped>
.sliders {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  max-width: 640px;
}

.slider {
  display: grid;
  grid-template-columns: 10rem 1fr 4rem;
  gap: var(--space-1) var(--space-3);
  align-items: center;
}

.slider input {
  accent-color: var(--color-accent);
}

.note {
  grid-column: 1 / -1;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.lock {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
</style>
