<template>
  <p v-if="rows.length === 0" class="note">{{ t('setup.table.none') }}</p>
  <table v-else class="param-table" :data-table="name">
    <thead>
      <tr>
        <th scope="col" />
        <th v-if="table.live !== undefined" scope="col">{{ t('setup.table.position') }}</th>
        <th v-for="column in table.columns" :key="column.labelKey" scope="col">{{ t(column.labelKey) }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="row in rows" :key="row.n" :data-row="row.n">
        <th scope="row">{{ t(table.rowKey, { n: row.n }) }}<span v-if="ports[row.n]" class="port">{{ ports[row.n] }}</span></th>
        <td v-if="table.live !== undefined" class="live" :data-live="row.n">
          <PulseBar :label="t(table.rowKey, { n: row.n })"
            :pulse="vehicle.state.value.values[table.live(row.n)] ?? 0"><span /></PulseBar>
        </td>
        <td
          v-for="(param, i) in row.params"
          :key="table.columns[i]!.labelKey"
          :class="{ check: table.columns[i]!.values, named: isNamed(param), wide: table.columns[i]!.wide }"
        >
          <Checkbox
            v-if="param !== null && table.columns[i]!.values"
            :model-value="shownValue(params.facts(param)) === table.columns[i]!.values!.on" :disabled="off"
            :aria-label="`${t(table.rowKey, { n: row.n })}: ${t(table.columns[i]!.labelKey)}`" :data-param="param"
            :data-status="statusOf(params.facts(param))"
            @update:model-value="on => change(param, on ? 1 : 0)"
          />
          <PanelField
            v-else-if="param !== null"
            :id="param"
            :label="`${t(table.rowKey, { n: row.n })}: ${t(table.columns[i]!.labelKey)}`"
            :facts="params.facts(param)"
            :meta="params.meta(param)"
            :type="params.typeOf(param)"
            :rejection="rejected(param)"
            :disabled="off"
            compact
            @draft="value => change(param, value)"
            @keep="params.settle(param, 'keep')"
            @take="params.settle(param, 'take')"
          />
        </td>
      </tr>
    </tbody>
  </table>
  <p v-if="mavlink" class="note" data-testid="serial-note">{{ t('setup.table.mavlink') }}</p>
</template>

<script setup lang="ts">
// A table of parameters (paramTables.ts), a row a port: each cell is a parameter's field, as on every Setup page; the Write
// command writes the drafts. A row may show a value of the vehicle's live (a servo's pulse).
import { Checkbox } from '@flight-deck/design'
import { controlOf, shownValue, statusOf } from '@flight-deck/param-metadata'
import { PanelField } from '@flight-deck/ui-forms'
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useTools } from '../backend/tools'
import { useVehicle } from '../backend/vehicle'
import PulseBar from './PulseBar.vue'
import { type ParamTable, TABLES, type TableName, portNames, tableRows, withProtocol } from './paramTables'

const props = defineProps<{
  /** Which table. */
  name: TableName
}>()

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()
const table = computed<ParamTable>(() => TABLES[props.name])
const rows = computed(() => tableRows(table.value, name => params.has(name)))
const off = computed(() => vehicle.link.value.kind !== 'connected')

/** What the board calls its serial ports, by number: the vehicle says so in a file. */
const ports = shallowRef<Readonly<Record<number, string>>>({})
const { ftp } = useTools()

watch(() => props.name === 'serial' && !off.value, async wanted => {
  const text = wanted ? await ftp.text('@SYS/uarts.txt') : null
  ports.value = portNames(text ?? '')
}, { immediate: true })

/** Whether a port is about to talk MAVLink: there may be a sensor at it. */
const mavlink = computed(() => params.drafted().some(name => /^SERIAL\d+_PROTOCOL$/u.test(name)
  && [1, 2].includes(params.facts(name).draft ?? 0)))

/**
 * Changes a parameter, and with a serial port's protocol what goes with it.
 *
 * @param name the parameter
 * @param value its value
 */
function change(name: string, value: number): void {
  params.draft(name, value)
  const port = /^(?<port>SERIAL\d+_)PROTOCOL$/u.exec(name)?.groups?.port
  const others = Object.entries(port === undefined ? {} : withProtocol(value)).map(([end, to]) => [`${port}${end}`, to] as const)
  others.filter(([other]) => params.has(other)).forEach(([other, to]) => params.draft(other, to))
}

/**
 * Why a write was rejected, in words.
 *
 * @param name the parameter
 * @returns the words, or undefined
 */
function rejected(name: string): string | undefined {
  const rejection = params.rejection(name)

  return rejection === undefined ? undefined : t(rejection.key, rejection.params)
}

/**
 * Whether a parameter is chosen by name, so that its field needs the room of one.
 *
 * @param name the parameter
 * @returns true when it is
 */
function isNamed(name: string | null): boolean {
  return name !== null && controlOf(params.meta(name)) !== 'number'
}
</script>

<style lang="postcss" scoped>
.param-table {
  justify-self: start;
  width: max-content;
  border-collapse: collapse;
}

.param-table th,
.param-table td {
  padding: var(--space-1) var(--space-2);
  text-align: left;
  vertical-align: middle;
}

.param-table td {
  width: 6.5em;
  min-width: 6.5em;
  max-width: 6.5em;
}

.param-table td.named {
  width: 11.5em;
  min-width: 11.5em;
  max-width: 11.5em;
}

.param-table td.wide {
  width: 23em;
  min-width: 23em;
  max-width: 23em;
}

.param-table td :deep(input) {
  width: 100%;
  min-width: 0;
}

.param-table thead th {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}

.param-table tbody th {
  font-weight: 500;
  white-space: nowrap;
}

.param-table td.live {
  width: 7em;
  min-width: 7em;
  max-width: 7em;
}

.param-table td.check {
  width: 5em;
  min-width: 5em;
  max-width: 5em;
}

/* Rows as low as Mission Planner's: the columns say what the numbers are in. */
.param-table :deep(:is(.kit-input, .enum-input)) {
  min-height: 30px;
  padding-block: 0;
  font-size: var(--font-size-sm);
}

.param-table :deep(.number-field .unit) {
  display: none;
}

.port {
  margin-left: var(--space-2);
  color: var(--color-text-muted);
}

.note {
  margin: 0;
  color: var(--color-text-muted);
}
</style>
