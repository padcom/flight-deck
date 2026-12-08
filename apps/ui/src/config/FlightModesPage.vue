<template>
  <section class="flight-modes" :aria-label="title" data-screen="ConfigFlightModes">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <p class="live" data-testid="flight-modes-live" role="status">
      <span data-testid="current-mode">{{ t('setup.flightModes.current', { mode: currentMode }) }}</span>
      <span v-if="names.channel !== undefined" data-testid="mode-pwm">
        {{ t('setup.flightModes.pwm', { channel: channel ?? '?', pwm }) }}
      </span>
    </p>
    <div v-if="names.channel !== undefined" class="channel">
      <label class="channel-label" for="flight-mode-channel">{{ t('setup.flightModes.channel') }}</label>
      <PanelField
        :id="names.channel"
        class="channel-field"
        kind="enum"
        input-id="flight-mode-channel"
        :label="t('setup.flightModes.channel')"
        :facts="params.facts(names.channel)"
        :options="channels"
        :type="params.typeOf(names.channel)"
        :rejection="rejected(names.channel)"
        :disabled="off"
        closed
        compact
        @draft="draftChannel"
        @keep="settleChannel('keep')"
        @take="settleChannel('take')"
      />
    </div>
    <table class="modes">
      <thead>
        <tr>
          <th scope="col">{{ t('setup.flightModes.switch') }}</th>
          <th scope="col">{{ t('setup.flightModes.mode') }}</th>
          <th v-if="names.simple" scope="col" :data-param="'SIMPLE'" :data-status="statusOf(params.facts('SIMPLE'))">
            {{ t('setup.flightModes.simple') }}
          </th>
          <th v-if="names.simple" scope="col" :data-param="'SUPER_SIMPLE'" :data-status="statusOf(params.facts('SUPER_SIMPLE'))">
            {{ t('setup.flightModes.superSimple') }}
          </th>
          <th scope="col">{{ t('setup.flightModes.pulses') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="row.param"
          class="row"
          :class="{ active: row.active }"
          :data-row="row.index + 1"
          :data-active="row.active ? 'true' : undefined"
        >
          <th scope="row">{{ t('setup.flightModes.row', { n: row.index + 1 }) }}</th>
          <td class="mode">
            <PanelField
              :id="row.param"
              kind="enum"
              :label="t('setup.flightModes.row', { n: row.index + 1 })"
              :facts="params.facts(row.param)"
              :options="row.choices"
              :type="params.typeOf(row.param)"
              :rejection="rejected(row.param)"
              :disabled="off"
              compact
              @draft="value => params.draft(row.param, value)"
              @keep="params.settle(row.param, 'keep')"
              @take="params.settle(row.param, 'take')"
            />
          </td>
          <td v-if="names.simple" class="tick">
            <Checkbox
              :model-value="row.simple"
              :disabled="off || !row.simpleApplies"
              :aria-label="t('setup.flightModes.simpleOf', { n: row.index + 1 })"
              :data-simple="row.index + 1"
              @update:model-value="(on: boolean) => tick('SIMPLE', row.index, on)"
            />
          </td>
          <td v-if="names.simple" class="tick">
            <Checkbox
              :model-value="row.superSimple"
              :disabled="off || !row.simpleApplies"
              :aria-label="t('setup.flightModes.superSimpleOf', { n: row.index + 1 })"
              :data-super-simple="row.index + 1"
              @update:model-value="(on: boolean) => tick('SUPER_SIMPLE', row.index, on)"
            />
          </td>
          <td class="band">{{ bandText(row.index) }}</td>
        </tr>
      </tbody>
    </table>
    <div v-if="names.simple" class="masks">
      <FieldStatusLine
        v-for="mask in MASKS"
        :key="mask"
        :name="mask"
        :facts="params.facts(mask)"
        :show="String"
        :rejection="rejected(mask)"
        compact
        @keep="params.settle(mask, 'keep')"
        @take="params.settle(mask, 'take')"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
// Mission Planner's Flight Modes page (ConfigFlightModes): the mode of each of the six positions of the mode switch, with
// Copter's Simple and Super Simple for each (the bits of SIMPLE and SUPER_SIMPLE), the pulse of the switch's channel live and
// its row lit, MP's pulse bands beside the rows, and the mode the vehicle is in. The
// switch's channel can be chosen too, which MP's page doesn't let one (the user's wish). A change is a draft in the
// parameter store and
// the Write command writes the drafts (each read back), as on every Setup page (ConfigPage). The logic is in flightModes.ts.
import { Checkbox } from '@flight-deck/design'
import { type EnumOption, shownValue, statusOf } from '@flight-deck/param-metadata'
import { CommandButton } from '@flight-deck/ui-commands'
import { FieldStatusLine, PanelField } from '@flight-deck/ui-forms'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import {
  ROWS, bandOf, channelPulse, channelValues, choiceName, flightModeParams, hasBit, modeChoices, simpleApplies, switchPosition,
  withBit,
} from './flightModes'

defineProps<{
  /** Its title. */
  title: string
}>()

/** One row of the table: a position of the switch. */
interface Row {
  /** The row, from 0. */
  index: number
  /** Its mode's parameter. */
  param: string
  /** The modes it can have. */
  choices: EnumOption[]
  /** The switch is in this position now. */
  active: boolean
  /** Simple is ticked. */
  simple: boolean
  /** Super Simple is ticked. */
  superSimple: boolean
  /** Its mode is one where Simple means something. */
  simpleApplies: boolean
}

/** Copter's two masks, a bit a row. */
const MASKS = ['SIMPLE', 'SUPER_SIMPLE'] as const

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()

const off = computed(() => vehicle.link.value.kind !== 'connected')
const names = computed(() => flightModeParams(name => params.has(name)))
const channel = computed(() => {
  const name = names.value.channel

  return name === undefined ? undefined : params.facts(name).vehicle
})
const pwm = computed(() => channelPulse(vehicle.state.value.rc?.channels, channel.value))
const position = computed(() => switchPosition(pwm.value))
const currentMode = computed(() => vehicle.state.value.heartbeat?.modeName ?? t('setup.flightModes.noMode'))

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

/** The channels the switch can be on. */
const channels = computed<EnumOption[]>(() => {
  const name = names.value.channel

  return channelValues(name === undefined ? undefined : params.meta(name), channel.value).map(value => ({
    value, label: value === 0 ? t('setup.pick.none') : t('setup.radio.channel', { n: value }),
  }))
})

/**
 * Drafts the switch's channel.
 *
 * @param value the channel (0: none)
 */
function draftChannel(value: number): void {
  if (names.value.channel !== undefined) {
    params.draft(names.value.channel, value)
  }
}

/**
 * Settles a conflict over the switch's channel.
 *
 * @param how keep the draft, or take the vehicle's
 */
function settleChannel(how: 'keep' | 'take'): void {
  if (names.value.channel !== undefined) {
    params.settle(names.value.channel, how)
  }
}

/**
 * A row of the table.
 *
 * @param index the row, from 0
 * @param param its mode's parameter
 * @returns the row
 */
function rowOf(index: number, param: string): Row {
  const choices = modeChoices(params.meta(param), vehicle.state.value.heartbeat?.type ?? null)
  const mode = shownValue(params.facts(param))

  return {
    index, param, choices,
    active: index === position.value,
    simple: hasBit(shownValue(params.facts('SIMPLE')), index),
    superSimple: hasBit(shownValue(params.facts('SUPER_SIMPLE')), index),
    simpleApplies: simpleApplies(choiceName(choices, mode)),
  }
}

const rows = computed(() => names.value.modes.slice(0, ROWS).map((param, index) => rowOf(index, param)))

/**
 * Ticks or unticks a row's bit of a mask: a draft of the mask.
 *
 * @param mask SIMPLE or SUPER_SIMPLE
 * @param index the row
 * @param on ticked
 */
function tick(mask: string, index: number, on: boolean): void {
  params.draft(mask, withBit(shownValue(params.facts(mask)), index, on))
}

/**
 * A row's pulses, in words (MP's "PWM 1231 - 1360").
 *
 * @param index the row
 * @returns the words
 */
function bandText(index: number): string {
  const { from, to } = bandOf(index)

  return to === null ? t('setup.flightModes.bandFrom', { from }) : t('setup.flightModes.band', { from, to })
}
</script>

<style lang="postcss" scoped>
.flight-modes {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  flex: none;
  padding: var(--space-4) var(--space-6);
}

.head {
  display: flex;
  gap: var(--space-4);
  align-items: center;
  justify-content: space-between;
}

.title {
  margin: 0;
  font-size: var(--font-size-lg);
  font-weight: 600;
}

.live {
  display: flex;
  gap: var(--space-6);
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.channel {
  display: flex;
  gap: var(--space-3);
  align-items: center;
}

.channel-label {
  font-size: var(--font-size-sm);
}

.channel-field {
  width: 240px;
}

.modes {
  max-width: 860px;
  border-collapse: collapse;
}

.modes th,
.modes td {
  padding: var(--space-1) var(--space-2);
  text-align: left;
  vertical-align: middle;
}

.modes thead th {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}

.mode {
  min-width: 240px;
}

.row.active {
  background: var(--color-accent-soft);
  box-shadow: inset 3px 0 0 var(--color-accent);
}

.band {
  font-size: var(--font-size-sm);
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.masks {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  max-width: 640px;
}
</style>
