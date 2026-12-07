// What the settings do by themselves: the telemetry rates are told to the backend as they change, and on connecting the
// parameters are read when the settings say so. What the vehicle holds (its mission, fences and rally points) is always read,
// for Flight Data's map; the settings say whether the mission goes to the Flight Planner too.
import type { TelemetryRates } from '@flight-deck/contract'
import { type BareItem, fromWire } from '@flight-deck/mission'
import { watchDebounced } from '@vueuse/core'
import { computed, watch } from 'vue'
import type { FlightContext } from './commands'

/**
 * Puts a mission in the Flight Planner, when that is empty.
 *
 * @param ctx the context
 * @param items the mission
 */
function fill(ctx: FlightContext, items: BareItem[]): void {
  if (items.length > 0 && ctx.plan.plan.value.items.length === 0) {
    ctx.plan.replace(items, 'plan.edit.read')
  }
}

/**
 * Reads the vehicle's mission: into the Flight Planner too, when the settings say so and that is still empty once it is read:
 * what the user made there is never replaced.
 *
 * @param ctx the context
 */
async function readMission(ctx: FlightContext): Promise<void> {
  const outcome = await ctx.mission.read()
  if (outcome.ok && ctx.preferences.settings.loadMission.value) {
    fill(ctx, outcome.items.map(fromWire))
  }
}

/**
 * Does what the settings say on connecting.
 *
 * @param ctx the context
 */
async function connected(ctx: FlightContext): Promise<void> {
  const { loadParams } = ctx.preferences.settings
  if (loadParams.value) {
    await ctx.params.download()
  }
  await readMission(ctx)
  await ctx.mission.read('fence')
  await ctx.mission.read('rally')
}

/**
 * Does what the settings say on connecting, after what is still read of the vehicle before: it does one transfer at a time.
 *
 * @param before what is still read
 * @param ctx the context
 */
async function after(before: Promise<void>, ctx: FlightContext): Promise<void> {
  await before
  await connected(ctx)
}

/**
 * Reads the mission again when the vehicle says it has another number of items than were read: another ground station wrote it.
 *
 * @param ctx the context
 * @param before what is still read
 */
async function readAgain(ctx: FlightContext, before: Promise<void>): Promise<void> {
  await before
  const [total, held] = [ctx.vehicle.state.value.values.missionTotal, ctx.mission.held.value.mission]
  const counts = [total, held?.length].filter(count => typeof count === 'number')

  if (new Set(counts).size === 2 && ctx.mission.progress.value === null) {
    await ctx.mission.read()
  }
}

/** How long the number of the mission's items stays the same once it is written (ms). */
const WRITTEN_MS = 3000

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
  let reading = Promise.resolve()
  const stops = [
    watchDebounced(() => ctx.vehicle.state.value.values.missionTotal, () => {
      reading = readAgain(ctx, reading)
    }, { debounce: WRITTEN_MS }),
    watch(ctx.preferences.rates, rates => void tell(rates), { immediate: true }),
    watch([up, ctx.vehicle.selected], ([now]) => {
      ctx.mission.forget()

      if (now) {
        reading = after(reading, ctx)
      }
    }),
  ]

  return () => stops.forEach(stop => stop())
}
