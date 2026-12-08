<template>
  <ConfigPage :page="page" :title="title">
    <div v-if="there" class="battery" data-testid="battery-calibration">
      <div class="top">
        <div class="lines">
          <ParamLine :names="[`${prefix}_MONITOR`]" />
          <label class="line">
            <span>{{ t('setup.battery.module') }}</span>
            <Select
              :model-value="module" :options="modules" data-testid="battery-module"
              @update:model-value="name => take(POWER_MODULES[name], names)"
            />
          </label>
          <label class="line">
            <span>{{ t('setup.battery.board') }}</span>
            <Select
              :model-value="board" :options="boards" data-testid="battery-board"
              @update:model-value="name => take(BOARDS[name], pins)"
            />
          </label>
        </div>
        <div class="lines">
          <ParamLine :names="[`${prefix}_CAPACITY`]" />
          <template v-if="battery > 1">
            <ParamLine v-for="name in pins" :key="name" :names="[name]" />
          </template>
        </div>
      </div>
      <fieldset>
        <legend>{{ t('setup.battery.title') }}</legend>
        <p class="note">{{ t('setup.battery.help') }}</p>
        <template v-for="kind in KINDS" :key="kind">
          <div class="line">
            <span>{{ t(`setup.battery.measured.${kind}`) }}</span>
            <span class="measure">
              <NumberInput v-model="measured[kind]" :aria-label="t(`setup.battery.measured.${kind}`)" :data-measured="kind" />
              <CommandButton
                command="params.batteryScale"
                :args="{ name: names[kind], said: Number(said[kind]), measured: Number(measured[kind]) }"
                :data-calibrate="kind"
                icon-position="none"
              />
            </span>
          </div>
          <div class="line">
            <span>{{ t(`setup.battery.${kind}`, { value: saidWords(kind) }) }}</span>
          </div>
          <ParamLine :names="[names[kind]]" />
        </template>
      </fieldset>
    </div>
    <template #form="{ rows, change, settle }">
      <MoreParams
        :rows="rows" :open="!there" @change="change" @keep="id => settle(id, 'keep')" @take="id => settle(id, 'take')"
      />
    </template>
  </ConfigPage>
</template>

<script setup lang="ts">
// Mission Planner's Battery Monitor pages (ConfigBatteryMonitoring and 2): the monitor, its power module and board and the
// battery's capacity; and its calibration, by the volts and amps measured on the battery. What it works out are drafts, written
// by the Write command. The battery's other parameters are there when asked for.
import { NumberInput, Select } from '@flight-deck/design'
import { shownValue } from '@flight-deck/param-metadata'
import { formatNumber } from '@flight-deck/ui-instruments'
import { CommandButton } from '@flight-deck/ui-commands'
import { computed, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import ConfigPage from './ConfigPage.vue'
import MoreParams from './MoreParams.vue'
import ParamLine from './ParamLine.vue'
import { BOARDS, type BatteryScale, POWER_MODULES, nameOfScale, pinNames, scaleNames } from './battery'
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
const prefix = computed(() => (props.battery === 1 ? 'BATT' : `BATT${props.battery}`))
const page = computed(() => groupPage(id.value, 'ConfigBatteryMonitoring', params.values.value.keys())!)
const names = computed(() => scaleNames(props.battery))
const pins = computed(() => pinNames(props.battery))
const there = computed(() => params.has(`${prefix.value}_MONITOR`))

/**
 * What is to be of a battery's two parameters.
 *
 * @param of their names
 * @returns their values
 */
const now = (of: Record<keyof BatteryScale, string>): Record<keyof BatteryScale, number | null> => ({
  volts: shownValue(params.facts(of.volts)) ?? null, amps: shownValue(params.facts(of.amps)) ?? null,
})
const module = computed(() => nameOfScale(POWER_MODULES, now(names.value)))
const board = computed(() => nameOfScale(BOARDS, now(pins.value)))

/**
 * What is chosen from.
 *
 * @param known the things that are known
 * @returns the choices
 */
const choices = (known: Readonly<Record<string, BatteryScale>>): { value: string, label: string }[] => [
  { value: '', label: t('setup.battery.choose') }, ...Object.keys(known).map(value => ({ value, label: value })),
]
const modules = computed(() => choices(POWER_MODULES))
const boards = computed(() => choices(BOARDS))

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
 * What the vehicle says, in words.
 *
 * @param kind the volts or the amps
 * @returns the number
 */
const saidWords = (kind: keyof BatteryScale): string => (said.value[kind] === null ? '—' : formatNumber(said.value[kind], 2))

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
.battery,
.lines {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.battery {
  gap: var(--space-4);
}

.top {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
  gap: var(--space-2) var(--space-6);
  max-width: 1000px;
}

fieldset {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-width: 600px;
  padding: var(--space-2) var(--space-3);
  margin: 0;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-md);
}

legend {
  padding: 0 var(--space-1);
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.note {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.line {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: var(--space-2);
  align-items: center;
  font-size: var(--font-size-sm);
}

.line > :only-child {
  grid-column: 1 / -1;
}

.line > :deep(*) {
  box-sizing: border-box;
  width: 100%;
}

.measure {
  display: flex;
  gap: var(--space-2);
}

.measure :deep(.kit-input) {
  flex: 1 1 0;
  min-width: 0;
}

.line :deep(:is(.kit-input, .kit-button, .kit-select)) {
  min-height: 30px;
  padding-block: 0;
  font-size: var(--font-size-sm);
}
</style>
