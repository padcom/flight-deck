<template>
  <ConfigPage :page="page" :title="title">
    <div v-if="there" class="battery" data-testid="battery-calibration">
      <h3 class="label">{{ t('setup.battery.title') }}</h3>
      <p class="note">{{ t('setup.battery.help') }}</p>
      <label class="field">
        <span>{{ t('setup.battery.board') }}</span>
        <Select
          model-value="" :options="boards" data-testid="battery-board"
          @update:model-value="name => take(BOARDS[name], pinNames(battery))"
        />
      </label>
      <label class="field">
        <span>{{ t('setup.battery.module') }}</span>
        <Select model-value="" :options="modules" @update:model-value="name => take(POWER_MODULES[name], names)" />
      </label>
      <div v-for="kind in KINDS" :key="kind" class="field">
        <span>{{ t(`setup.battery.${kind}`, { value: said[kind] === null ? '—' : formatNumber(said[kind], 2) }) }}</span>
        <NumberInput v-model="measured[kind]" :aria-label="t(`setup.battery.measured.${kind}`)" :data-measured="kind" />
        <CommandButton
          command="params.batteryScale"
          :args="{ name: names[kind], said: Number(said[kind]), measured: Number(measured[kind]) }"
          :data-calibrate="kind"
          icon-position="none"
        />
      </div>
    </div>
  </ConfigPage>
</template>

<script setup lang="ts">
// Mission Planner's Battery Monitor pages (ConfigBatteryMonitoring and 2): the battery's parameters, and its calibration: the
// power module, or the volts and amps measured on the battery. What it works out are drafts, written by the Write command.
import { NumberInput, Select } from '@flight-deck/design'
import { formatNumber } from '@flight-deck/ui-instruments'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import ConfigPage from './ConfigPage.vue'
import { BOARDS, type BatteryScale, POWER_MODULES, pinNames, scaleNames } from './battery'
import { groupPage } from './groups'

const props = defineProps<{
  /** Its title. */
  title: string
  /** Which battery, from 1. */
  battery: number
}>()

const KINDS = ['volts', 'amps'] as const

const { t } = useI18n()
const params = useParams()
const { state } = useVehicle()
const measured = reactive<Record<keyof BatteryScale, number | null>>({ volts: null, amps: null })
const id = computed(() => (props.battery === 1 ? 'setup.battery-monitor' : `setup.battery-monitor-${props.battery}`))
const page = computed(() => groupPage(id.value, 'ConfigBatteryMonitoring', params.values.value.keys())!)
const names = computed(() => scaleNames(props.battery))
const there = computed(() => params.has(names.value.volts))
const modules = computed(() => [
  { value: '', label: t('setup.battery.choose') }, ...Object.keys(POWER_MODULES).map(value => ({ value, label: value })),
])

const boards = computed(() => [
  { value: '', label: t('setup.battery.choose') }, ...Object.keys(BOARDS).map(value => ({ value, label: value })),
])

/** What the vehicle says of the battery. */
const own = computed(() => {
  const { battery, values } = state.value

  return props.battery === 1 ? battery : { voltage: values.battery2Voltage, current: values.battery2Current }
})
const said = computed(() => {
  const { voltage = null, current = null } = own.value ?? {}

  return { volts: voltage, amps: current }
})

/**
 * Takes a power module's scales, or a board's pins.
 *
 * @param scale them (none: none chosen)
 * @param into the parameters they are
 */
function take(scale: BatteryScale | undefined, into: Record<keyof BatteryScale, string>): void {
  KINDS.filter(kind => scale !== undefined && params.has(into[kind])).forEach(kind => params.draft(into[kind], scale![kind]))
}
</script>

<style lang="postcss" scoped>
.battery {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.label,
.note {
  margin: 0;
}

.note {
  color: var(--color-text-muted);
}

.field {
  display: grid;
  grid-template-columns: 18em 10em max-content;
  gap: var(--space-3);
  align-items: center;
}
</style>
