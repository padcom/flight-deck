<template>
  <ConfigPage :page="form" :title="title" warn @changed="follow">
    <template #form="{ rows, change, settle }">
      <div v-if="basic" class="sliders" data-testid="tuning-sliders">
        <fieldset v-for="slider in sliders" :key="slider.name" class="slider">
          <legend>{{ t(`setup.tuning.${slider.id}`) }}</legend>
          <p class="help">{{ t(`setup.tuning.${slider.id}Help`) }}</p>
          <PanelField
            :id="slider.name"
            class="number"
            :label="t(`setup.tuning.${slider.id}`)"
            :facts="params.facts(slider.name)"
            :meta="params.meta(slider.name)"
            :type="params.typeOf(slider.name)"
            kind="number"
            :rejection="rejectionOf(rows, slider.name)"
            :disabled="!connected"
            compact
            @draft="value => slide(slider, value)"
            @keep="settle(slider.name, 'keep')"
            @take="settle(slider.name, 'take')"
          />
          <div class="track">
            <input
              type="range" :min="slider.min" :max="slider.max" :step="slider.step" :value="valueOf(slider.name)"
              :disabled="!connected" :data-slider="slider.id" :aria-label="t(`setup.tuning.${slider.id}`)"
              @input="event => slide(slider, Number((event.target as HTMLInputElement).value))"
            >
            <span aria-hidden="true">{{ slider.min }}</span>
            <span aria-hidden="true">{{ slider.max }}</span>
          </div>
        </fieldset>
        <p class="help">{{ t('setup.tuning.note') }}</p>
      </div>
      <TuningBoxes
        v-else :layout="LAYOUTS[screen]" :page="form" :rows="rows"
        @change="change" @keep="id => settle(id, 'keep')" @take="id => settle(id, 'take')"
      >
        <template #lock>
          <Checkbox v-model="locked" data-testid="tuning-lock">{{ t('setup.tuning.lock') }}</Checkbox>
        </template>
      </TuningBoxes>
    </template>
  </ConfigPage>
</template>

<script setup lang="ts">
// Mission Planner's tuning pages, laid out as it has them: Basic Tuning of a multicopter (sliders), and Extended Tuning, where
// roll and pitch can be changed together, and a plane's and a rover's Basic Tuning (boxes of fields). What is changed are drafts,
// written with the others.
import { shownValue } from '@flight-deck/param-metadata'
import { Checkbox } from '@flight-deck/design'
import { type FormRow, PanelField } from '@flight-deck/ui-forms'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import ConfigPage from './ConfigPage.vue'
import { type PageDescriptor, describePage, paramsOf } from './descriptor'
import { groupPage } from './groups'
import { paramSpecOf } from './specs'
import TuningBoxes from './TuningBoxes.vue'
import { LAYOUTS } from './tuningLayout'
import { type Slider, alike, pairOf, slid, slidersOf } from './tuning'

const props = withDefaults(defineProps<{
  /** Its title. */
  title: string
  /** Whether it is the one with sliders. */
  basic?: boolean
  /** Mission Planner's screen of it. */
  screen?: keyof typeof LAYOUTS
}>(), { basic: false, screen: 'ConfigArducopter' })

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()
const connected = computed(() => vehicle.link.value.kind === 'connected')
const sliders = computed(() => (props.basic ? slidersOf(name => params.has(name)) : []))
const form = computed<PageDescriptor>(() => {
  const spec = paramSpecOf(props.screen)!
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
 * Why the vehicle did not take a parameter.
 *
 * @param rows the page's rows
 * @param name the parameter
 * @returns the words, or undefined when it did
 */
function rejectionOf(rows: FormRow[], name: string): string | undefined {
  return rows.flatMap(row => (row.kind === 'param' && row.id === name ? [row.rejection] : []))[0]
}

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
  const together = LAYOUTS[props.screen].lock !== undefined && locked.value
  const others = together ? [pairOf(name) ?? ''] : []
  others.filter(other => params.has(other)).forEach(other => params.draft(other, value))
}
</script>

<style lang="postcss" scoped>
.sliders {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  max-width: 560px;
}

.slider {
  position: relative;
  display: grid;
  grid-template-columns: 10rem 1fr;
  gap: var(--space-2) var(--space-4);
  align-items: start;
  min-width: 0;
  padding: var(--space-2) var(--space-4) var(--space-3);
  margin: 0;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}

.slider > .help {
  grid-column: 1 / -1;
}

.number {
  display: contents;
}

.number :deep(.number-field) {
  grid-row: 2;
  grid-column: 1;
}

.number :deep(.field-status) {
  grid-row: 3;
  grid-column: 1 / -1;
}

.number :deep(.field-status:is([data-status='vehicle'], [data-status='unknown'])) {
  position: absolute;
}

.number :deep(.field-status .status span) {
  white-space: normal;
}

.number :deep(.kit-input) {
  width: 6.5rem;
}

.number :deep(.number-field .unit) {
  white-space: nowrap;
}

.track {
  display: grid;
  grid-row: 2;
  grid-column: 2;
  grid-template-columns: 1fr auto;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.track input {
  grid-column: 1 / -1;
  width: 100%;
  min-height: var(--control-height);
  margin: 0;
  accent-color: var(--color-accent);
}

.help {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}
</style>
