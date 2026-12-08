<template>
  <section class="channel-actions" :aria-label="title" data-screen="ChannelActions">
    <header class="head">
      <h2 class="title">{{ title }}</h2>
      <CommandButton command="params.write" look="primary" icon-position="left" />
    </header>
    <p class="note">{{ pulses.length === 0 ? t('setup.radio.noRc') : t('setup.channelActions.note') }}</p>
    <div role="status" class="warnings" data-testid="channel-warnings">
      <p v-for="warning in warnings" :key="warning" class="note warn">{{ warning }}</p>
    </div>
    <table class="channels">
      <thead>
        <tr>
          <th scope="col">{{ t('setup.radio.col.channel') }}</th>
          <th scope="col">{{ t('setup.flightModes.switch') }}</th>
          <th scope="col">{{ t('setup.channelActions.action') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.channel" :data-channel="row.channel" :data-at="row.at ?? undefined">
          <th scope="row">{{ t('setup.radio.channel', { n: row.channel }) }}</th>
          <td class="position">
            <PulseBar :label="t('setup.radio.channel', { n: row.channel })" :pulse="row.pulse">
              {{ row.role === null && row.at !== null ? t(`cmd.act.position.${row.at}`) : '' }}
            </PulseBar>
          </td>
          <td class="action">
            <div v-if="row.role !== null" class="role">{{ row.role }}</div>
            <PanelField
              v-if="row.role === null || row.action > 0"
              :id="optionOf(row.channel)"
              kind="enum"
              :label="t('setup.radio.channel', { n: row.channel })"
              :facts="params.facts(optionOf(row.channel))"
              :meta="params.meta(optionOf(row.channel))"
              :type="params.typeOf(optionOf(row.channel))"
              :rejection="rejected(optionOf(row.channel))"
              :disabled="off"
              compact
              @draft="value => params.draft(optionOf(row.channel), value)"
              @keep="params.settle(optionOf(row.channel), 'keep')"
              @take="params.settle(optionOf(row.channel), 'take')"
            />
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<script setup lang="ts">
// Flight Deck's own page of Setup (Mission Planner has none; Drone Configurator's Radio page had it): every channel of the radio
// with its pulse live, where its switch is, and what it does (RCn_OPTION). The channels of the sticks and of the flight modes
// say so in place of an action, unless they have one. It warns of what ArduPilot will not arm with. A change is a draft, and the
// Write command writes it, as on every Setup page. The logic is in channelActions.ts.
import { shownValue } from '@flight-deck/param-metadata'
import { CommandButton } from '@flight-deck/ui-commands'
import { PanelField } from '@flight-deck/ui-forms'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import PulseBar from './PulseBar.vue'
import { type SwitchAt, actionChannels, isTurned, optionOf, sameActions, switchAt } from './channelActions'
import { flightModeParams } from './flightModes'
import { titleKey } from './pages'
import { channelRoles } from './radioCal'

defineProps<{
  /** Its title. */
  title: string
}>()

/** A channel of the radio. */
interface Row {
  /** The channel, from 1. */
  channel: number
  /** Its pulse (µs; 0: none). */
  pulse: number
  /** Where its switch is. */
  at: SwitchAt | null
  /** What it is for when not for an action (a stick, the flight modes), in words. */
  role: string | null
  /** Its action (0: none). */
  action: number
}

const { t } = useI18n()
const params = useParams()
const vehicle = useVehicle()

const off = computed(() => vehicle.link.value.kind !== 'connected')
const pulses = computed(() => vehicle.state.value.rc?.channels ?? [])

/**
 * The vehicle's value of a parameter.
 *
 * @param name the parameter
 * @returns its value
 */
function valueOf(name: string): number | undefined {
  return params.facts(name).vehicle
}

const sticks = computed(() => channelRoles(valueOf))
const modeChannel = computed(() => {
  const { channel } = flightModeParams(name => params.has(name))

  return channel === undefined ? undefined : shownValue(params.facts(channel))
})

/**
 * What a channel is for when not for an action, in words.
 *
 * @param channel the channel
 * @returns the words, or null
 */
function roleOf(channel: number): string | null {
  const stick = sticks.value.get(channel)
  if (stick !== undefined) {
    return t(`setup.radio.role.${stick}`)
  }

  return channel === modeChannel.value ? t(titleKey('setup.flight-modes')) : null
}

/**
 * A channel's row.
 *
 * @param channel the channel
 * @returns the row
 */
function rowOf(channel: number): Row {
  const pulse = pulses.value[channel - 1] ?? 0

  return {
    channel, pulse,
    at: switchAt(pulse, isTurned(channel, valueOf)),
    role: roleOf(channel),
    action: shownValue(params.facts(optionOf(channel))) ?? 0,
  }
}

const rows = computed(() => actionChannels(name => params.has(name)).map(channel => rowOf(channel)))
const warnings = computed(() => [
  ...sameActions(rows.value).map(channels => t('setup.channelActions.same', { channels: channels.join(', ') })),
  ...rows.value.filter(row => row.channel === modeChannel.value && row.action > 0)
    .map(row => t('setup.channelActions.clash', { n: row.channel })),
])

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
</script>

<style lang="postcss" scoped>
.channel-actions {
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

.note {
  margin: 0;
  font-size: var(--font-size-sm);
  color: var(--color-text-muted);
}

.warn {
  color: var(--color-warn);
}

.warnings:empty {
  display: none;
}

.channels {
  width: 100%;
  max-width: 1100px;
  border-collapse: collapse;
}

.channels th,
.channels td {
  padding: var(--space-1) var(--space-2);
  text-align: left;
  vertical-align: middle;
}

.channels thead th {
  font-size: var(--font-size-sm);
  font-weight: 500;
  color: var(--color-text-muted);
}

.channels tbody th {
  white-space: nowrap;
}

.position {
  width: 240px;
  min-width: 160px;
}

.action {
  min-width: 320px;
}

/* What is said of a field stands beside it, so that no row is taller than another. */
.action :deep(.param-field) {
  display: grid;
  grid-template-columns: minmax(0, 420px) minmax(0, 1fr);
  gap: var(--space-3);
  align-items: center;
}

/* A box as a field's, which can't be changed here. */
.role {
  display: flex;
  align-items: center;
  box-sizing: border-box;
  width: min(100%, 420px);
  min-height: var(--control-height);
  padding: 0 var(--control-padding-x);
  color: var(--color-text-muted);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
}
</style>
