<template>
  <section class="hud-pane" :aria-label="t('flight.hud.label')">
    <div class="hud-frame">
      <Hud :model="model" :reconnecting="reconnecting" :frame="live" :units="hudUnits" />
    </div>
    <div class="hud-cells">
      <StatCell :label="t('flight.hud.mode')"><span data-testid="hud-mode">{{ model.mode || dash }}</span></StatCell>
      <StatCell :label="t('flight.hud.state')" :tone="model.armed ? 'warn' : 'default'">
        <span data-testid="hud-armed">{{ heard ? t(model.armed ? 'flight.hud.armed' : 'flight.hud.disarmed') : dash }}</span>
      </StatCell>
      <StatCell :label="t('flight.hud.battery')">{{ battery }}</StatCell>
    </div>
  </section>
</template>

<script setup lang="ts">
// The HUD (ui-instruments) drawn from the vehicle's state, with the mode, whether it is armed and the battery under it. It
// turns stale on its own as the clock moves: a value that stops coming is dimmed, a vehicle not heard from hatched. The horizon
// and the numbers move with the frame path (the selected vehicle's slot, read at every animation frame); the rest is the
// reactive state's.
import { StatCell } from '@flight-deck/design'
import { Hud, type HudFrame, formatNumber, hudModel } from '@flight-deck/ui-instruments'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useFrames } from '../backend/frames'
import { useVehicle } from '../backend/vehicle'
import { usePreferences } from '../preferences'
import { inLength, inSpeed } from '../units'
import { hudFrameOf, hudInputOf } from './model'

const props = defineProps<{
  /** The time now (ms). */
  now: number
}>()

const { t } = useI18n()
const { link, state, selected } = useVehicle()
const frames = useFrames()
const { units } = usePreferences()
const hudUnits = computed(() => ({ speed: units.value.speed, altitude: units.value.length }))

/**
 * A frame or a model with its numbers in the units chosen.
 *
 * @param shown the frame
 * @returns the frame in the units
 */
function inUnits(shown: HudFrame | null): HudFrame | null {
  return shown === null
    ? null
    : { ...shown, speed: inSpeed(shown.speed, units.value), altitude: inLength(shown.altitude, units.value) }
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
    altitude: { ...altitude, value: inLength(altitude.value, units.value) },
  }
})
const battery = computed(() => {
  const { value } = model.value.battery

  return value === undefined ? dash : t('flight.hud.percent', { value: formatNumber(value, 0) })
})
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
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
}
</style>
