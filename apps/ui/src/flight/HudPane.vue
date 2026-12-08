<template>
  <section class="hud-pane" :aria-label="t('flight.hud.label')">
    <div class="hud-frame">
      <Hud :model="model" :reconnecting="reconnecting" :frame="live" :units="hudUnits" :more="more" :fixed="hudFixed" />
      <ul v-if="alarms.length > 0" class="hud-alarms" role="alert" data-testid="hud-alarms">
        <li v-for="alarm in alarms" :key="alarm">{{ alarm }}</li>
      </ul>
    </div>
    <ContextMenu :label="t('flight.hud.menu')" :items="menu" @select="id => run(id, {})">
      <div class="hud-cells">
        <StatCell :label="t('flight.hud.mode')"><span data-testid="hud-mode">{{ model.mode || dash }}</span></StatCell>
        <StatCell :label="t('flight.hud.state')" :tone="model.armed ? 'warn' : 'default'">
          <span data-testid="hud-armed">{{ heard ? t(model.armed ? 'flight.hud.armed' : 'flight.hud.disarmed') : dash }}</span>
        </StatCell>
        <StatCell class="wide" :label="t('flight.hud.battery')" :tone="batteryLook.tone">{{ batteryLook.text }}</StatCell>
        <StatCell v-if="home" class="wide" :label="t('flight.home.label')" :tone="home.tone" :title="t('flight.home.note')">
          <span data-testid="hud-home">{{ home.text }}</span>
        </StatCell>
        <StatCell v-if="second" class="wide" :label="t('flight.hud.battery2')" data-testid="hud-battery2">{{ second }}</StatCell>
        <StatCell v-for="field in fields" :key="field.id" :label="field.label" :data-hud-field="field.id">
          {{ field.text }}
        </StatCell>
        <StatCell v-for="one in cells" :key="one.id" :label="t(`flight.health.${one.id}`)" :tone="one.tone">
          {{ one.text }}
        </StatCell>
      </div>
    </ContextMenu>
    <div v-if="!model.armed && state.values.prearmReady === 0" class="hud-ready" data-testid="hud-not-ready">
      <span>{{ t('flight.hud.notReady') }}</span>
      <CommandButton command="arming.show" icon-position="none" />
    </div>
  </section>
</template>

<script setup lang="ts">
// The HUD (ui-instruments) drawn from the vehicle's state, its alarms over it, and under it the mode, whether it is armed, the
// batteries and how well its parts are. It turns stale on its own as the clock moves: a value that stops coming is dimmed, a
// vehicle not heard from hatched. The horizon and the numbers move with the frame path (the selected vehicle's slot, read at
// every animation frame); the rest is the reactive state's.
import { ContextMenu, StatCell } from '@flight-deck/design'
import { CommandButton, useCommandRunner } from '@flight-deck/ui-commands'
import { Hud, type HudFrame, formatNumber, hudModel } from '@flight-deck/ui-instruments'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFrames } from '../backend/frames'
import { useParams } from '../backend/params'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { inHeight, inSpeed, labelled } from '../units'
import { fieldText, quickField } from './fields'
import { batteryTone, healthCells, messageAlarms, stateAlarms } from './health'
import { hudMoreOf, isSlow } from './hudMore'
import { hudFrameOf, hudInputOf } from './model'
import { homewardAlarms, homewardLook } from './homewardLook'
import { useHomeward } from './homewardState'
import { useQuick } from './quick'

const props = defineProps<{
  /** The time now (ms). */
  now: number
}>()

/** A number, if it is known. */
type Known = number | null | undefined

const { t } = useI18n()
const { link, state, selected, messages } = useVehicle()
const params = useParams()
const frames = useFrames()
const { units, settings: { hudFixed, batteryCells } } = usePreferences()
const hudUnits = computed(() => ({ speed: units.value.speed, altitude: units.value.height }))

/**
 * A frame or a model with its numbers in the units chosen.
 *
 * @param shown the frame
 * @returns the frame in the units
 */
function inUnits(shown: HudFrame | null): HudFrame | null {
  return shown === null
    ? null
    : { ...shown, speed: inSpeed(shown.speed, units.value), altitude: inHeight(shown.altitude, units.value) }
}

const live = (): HudFrame | null => inUnits(hudFrameOf(frames.reader.vehicle(selected.value ?? 0)))
const dash = '—'
const reconnecting = computed(() => link.value.kind === 'connecting' || link.value.kind === 'lost')
const heard = computed(() => state.value.heartbeat !== null)
const metric = computed(() => hudModel(heard.value ? hudInputOf(state.value, props.now) : undefined, reconnecting.value))
const model = computed(() => {
  const { speed, altitude } = metric.value

  return {
    ...metric.value,
    speed: { ...speed, value: inSpeed(speed.value, units.value) },
    altitude: { ...altitude, value: inHeight(altitude.value, units.value) },
  }
})

const least = computed(() => params.facts('AIRSPEED_MIN').vehicle ?? params.facts('ARSPD_FBW_MIN').vehicle ?? 0)
const more = computed(() => ({ ...hudMoreOf(state.value, units.value, props.now), slow: isSlow(state.value, least.value) }))
const { hud: chosen } = useQuick()
const run = useCommandRunner()
const menu = computed(() => ['add', 'remove'].map(id => ({ id: `hud.${id}.ask`, label: t(`cmd.hud.${id}Button`) })))

const homeward = useHomeward()
const home = computed(() => (homeward.value === null ? null : homewardLook(homeward.value, t)))
const alarms = computed(() => (heard.value
  ? [...homewardAlarms(homeward.value, state.value), ...stateAlarms(state.value), ...messageAlarms(messages.value, props.now)]
  : [])
  .map(alarm => ('key' in alarm ? t(alarm.key) : alarm.text)))

/**
 * A battery in words.
 *
 * @param percent the charge left
 * @param volts its voltage
 * @param amps its current
 * @returns the words (a dash when nothing is known)
 */
function batteryWords(percent: Known, volts: Known, amps: Known): string {
  const parts = [['percent', percent, 0], ['volts', volts, 2], ['amps', amps, 1]] as const
  const cell = typeof volts === 'number' && batteryCells.value > 0 ? volts / batteryCells.value : null
  const words = [...parts, ['cell', cell, 2] as const].filter(([, value]) => typeof value === 'number')
    .map(([id, value, digits]) => t(`flight.hud.${id}`, { value: formatNumber(value!, digits) }))

  return words.join(' ') || dash
}

const batteryLook = computed(() => {
  const { remaining, voltage, current } = state.value.battery ?? {}
  const limit = (name: string): number => params.facts(name).vehicle ?? 0
  const tone = typeof voltage === 'number' ? batteryTone(voltage, limit('BATT_LOW_VOLT'), limit('BATT_CRT_VOLT')) : 'default'

  return { text: batteryWords(remaining, voltage, current), tone }
})
const second = computed(() => {
  const { battery2Remaining, battery2Voltage, battery2Current } = state.value.values

  return typeof battery2Voltage === 'number' ? batteryWords(battery2Remaining, battery2Voltage, battery2Current) : ''
})
/** The values of the user's choice. */
const fields = computed(() => chosen.value.flatMap(id => {
  const field = quickField(id)
  if (field === undefined) {
    return []
  }
  const { label, factor } = labelled(t(field.labelKey, { number: field.number }), units.value, field.id)

  return [{ id, label, text: fieldText(field, state.value, factor) }]
}))
const cells = computed(() => healthCells(state.value).map(({ id, says, tone }) => ({
  id, tone, text: says === null
    ? dash
    : t(`flight.health.says.${id}`, {
      ...says, ...typeof says.fix === 'string' ? { fix: t(`flight.health.fix.${says.fix}`) } : {},
      value: formatNumber(Number(says.value), id === 'ekf' ? 2 : 0),
    }),
})))
</script>

<style lang="postcss" scoped>
.hud-pane {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  height: 100%;
  padding: var(--space-3);
  box-sizing: border-box;
}

.hud-frame {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
  justify-content: center;
}

.hud-frame :deep(svg) {
  width: 100%;
  height: 100%;
}

.hud-cells {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: var(--space-2) var(--space-3);
}

.wide {
  grid-column: span 2;
}

.hud-alarms {
  position: absolute;
  inset: auto 0 var(--space-1);
  display: grid;
  gap: 1px;
  justify-items: center;
  margin: 0;
  padding: 0;
  pointer-events: none;
  list-style: none;
}

.hud-alarms li {
  padding: 0 var(--space-2);
  font-size: var(--font-size-sm);
  line-height: 1.3;
  font-weight: 600;
  color: var(--color-error);
  background: var(--color-error-soft);
}

.hud-ready {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  color: var(--color-error);
}
</style>
