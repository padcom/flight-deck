// The commands that take the maps to a place, and those that choose a map of a server (WMS, WMTS).
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type Position, readPlace } from '@flight-deck/mission'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { type Check, type FlightContext, allOf, report } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.view'

/** What the dialogs offer, by command. */
export const MAP_CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'map.layer': ctx => Promise.resolve({
    layer: ctx.tools.ground.services.value.map(({ name, template }) => ({ value: template, label: name })),
  }),
}

/**
 * Where home is.
 *
 * @param ctx the context
 * @returns the vehicle's, else the one planned, else null
 */
function homeOf(ctx: FlightContext): Position | null {
  return ctx.vehicle.state.value.home ?? ctx.plan.home.value
}

const homeKnown: Check = ctx => (homeOf(ctx) === null ? disabled('plan.reason.noHome') : ENABLED)
const planned: Check = ctx => (ctx.plan.pins.value.length > 0 ? ENABLED : disabled('plan.reason.empty'))
const found: Check = ctx => (ctx.tools.ground.services.value.length > 0 ? ENABLED : disabled('plan.reason.noServices'))

/**
 * Takes the maps to places.
 *
 * @param ctx the context
 * @param places the places
 */
async function show(ctx: FlightContext, places: readonly Position[]): Promise<void> {
  if (!['flight', 'plan'].includes(ctx.screen.value)) {
    await ctx.go('plan')
  }
  ctx.tools.ground.show(places)
}

/**
 * Takes the maps to a place the user names.
 *
 * @param ctx the context
 * @param text its coordinates or its name
 */
async function goTo(ctx: FlightContext, text: string): Promise<void> {
  const place = readPlace(text)
  const [at] = place === null ? await ctx.tools.ground.find(text) : [{ ...place, name: text }]
  if (at === undefined) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noPlace' })

    return
  }
  await show(ctx, [at])
  ctx.toasts.push({ id: 'map.goTo', severity: 'info', text: at.name })
}

/**
 * Asks a server for its maps.
 *
 * @param ctx the context
 * @param url its address
 */
async function askService(ctx: FlightContext, url: string): Promise<void> {
  const layers = await ctx.tools.ground.ask(url.trim())
  if (layers.length === 0) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noService' })
  } else {
    ctx.toasts.push({ id: 'map.service', severity: 'success', text: ctx.say('planner.services', { count: layers.length }) })
  }
}

/**
 * The command that throws away the tiles that are kept.
 *
 * @returns the command
 */
function empty(): Command<FlightContext> {
  return {
    id: 'map.empty', labelKey: 'cmd.map.empty', groupKey: GROUP, isEnabled: () => ENABLED, dangerous: true,
    confirmation: () => ({ titleKey: 'planner.empty.title', bodyKey: 'planner.empty.body' }),
    run: async ctx => {
      if (report(ctx, await ctx.tools.ground.emptyTiles()).ok) {
        ctx.toasts.push({ id: 'map.empty', severity: 'success', text: ctx.say('planner.empty.done') })
      }
    },
  }
}

/**
 * The commands.
 *
 * @returns them, and those to be registered as pairs
 */
export function mapCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const base = (id: string, checks: Check[]) => ({
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: (ctx: FlightContext) => allOf(ctx, checks),
  })

  return {
    commands: [
      { ...base('map.toHome', [homeKnown]), run: ctx => show(ctx, [homeOf(ctx)!]) },
      { ...base('map.toMission', [planned]), run: ctx => show(ctx, ctx.plan.pins.value) },
      empty(),
    ],
    pairs: [{
      ...base('map.goTo', []), args: { place: { type: 'string', labelKey: 'cmd.map.placeArg' } },
      run: (ctx, args) => goTo(ctx, String(args.place)),
    }, {
      ...base('map.service', []), args: { url: { type: 'string', labelKey: 'cmd.map.urlArg' } },
      run: (ctx, args) => askService(ctx, String(args.url)),
    }, {
      ...base('map.layer', [found]), args: { layer: { type: 'string', labelKey: 'cmd.map.layerArg' } },
      run: (ctx, args) => {
        const { mapUrl, mapSource } = ctx.preferences.settings
        mapUrl.value = String(args.layer)
        mapSource.value = 'custom'
      },
    }],
  }
}
