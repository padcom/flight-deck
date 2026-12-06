// What the settings do by themselves: the telemetry rates are told to the backend as they change, and on connecting the
// parameters and the mission are read when the settings say so.
import type { TelemetryRates } from '@flight-deck/contract'
import { fromWire } from '@flight-deck/mission'
import { computed, watch } from 'vue'
import type { FlightContext } from './commands'

/**
 * Reads the vehicle's mission into the Flight Planner, when that is still empty once it is read: what the user made there is
 * never replaced.
 *
 * @param ctx the context
 */
async function readMission(ctx: FlightContext): Promise<void> {
  const outcome = await ctx.mission.read()
  if (outcome.ok && outcome.items.length > 0 && ctx.plan.plan.value.items.length === 0) {
    ctx.plan.replace(outcome.items.map(fromWire), 'plan.edit.read')
  }
}

/**
 * Does what the settings say on connecting.
 *
 * @param ctx the context
 */
async function connected(ctx: FlightContext): Promise<void> {
  const { loadParams, loadMission } = ctx.preferences.settings
  if (loadParams.value) {
    await ctx.params.download()
  }
  if (loadMission.value) {
    await readMission(ctx)
  }
}

/**
 * Follows the settings.
 *
 * @param ctx the context
 * @param tell tells the backend the rates
 * @returns the function that stops it
 */
export function followPreferences(ctx: FlightContext, tell: (rates: TelemetryRates) => unknown): () => void {
  const up = computed(() => ['connected', 'lost'].includes(ctx.vehicle.link.value.kind)
    && ctx.vehicle.state.value.heartbeat !== null)
  const stops = [
    watch(ctx.preferences.rates, rates => void tell(rates), { immediate: true }),
    watch(up, now => {
      if (now) {
        void connected(ctx)
      }
    }),
  ]

  return () => stops.forEach(stop => stop())
}
