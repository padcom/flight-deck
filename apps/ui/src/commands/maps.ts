// The commands that take the maps to a place, and those that choose a map of a server (WMS, WMTS).
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type Position, readPlace } from '@flight-deck/mission'
import type { ArgChoices } from '@flight-deck/ui-commands'
import type { EarthBox, TerrainFile } from '@flight-deck/contract'
import type { Folder } from '../files'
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

/** How much of the ground round places matters (°). */
const NEAR = 0.02

/** The widest spacing of heights (m) the finer files are for: ArduPilot's own is 100 m. */
const FINE_M = 50

/**
 * The squares of a degree round places.
 *
 * @param places the places
 * @returns their names (N52E021)
 */
function squaresOf(places: readonly Position[]): string[] {
  const part = (n: number, letters: string, digits: number): string => (
    `${n < 0 ? letters[1] : letters[0]}${String(Math.abs(n)).padStart(digits, '0')}`
  )
  const corners = [[-NEAR, -NEAR], [-NEAR, NEAR], [NEAR, -NEAR], [NEAR, NEAR]] as const
  const near = places.flatMap(({ lat, lon }) => corners.map(([dy, dx]) => (
    `${part(Math.floor(lat + dy), 'NS', 2)}${part(Math.floor(lon + dx), 'EW', 3)}`
  )))

  return [...new Set(near)]
}

/**
 * Saves ArduPilot's files of the heights round the mission in a folder.
 *
 * @param ctx the context
 * @param folder the folder
 */
async function saveTerrainIn(ctx: FlightContext, folder: Folder): Promise<void> {
  const spacing = ctx.params.facts('TERRAIN_SPACING').vehicle ?? 100
  const files = await ctx.tools.ground.cardFiles(squaresOf(ctx.plan.pins.value), spacing <= FINE_M)
  for (const { name, data } of files) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await folder.save(name, data)
  }
  const text = ctx.say('plan.terrainSaved', { count: files.length })
  ctx.toasts.push({ id: 'terrain.card', severity: files.length === 0 ? 'error' : 'success', text })
}

/**
 * Saves ArduPilot's files of the heights round the mission, for the vehicle's card.
 *
 * @param ctx the context
 */
async function saveTerrain(ctx: FlightContext): Promise<void> {
  const folder = await ctx.files.folder()
  if (folder !== null) {
    await saveTerrainIn(ctx, folder)
  }
}

/** The areas terrain files are made of. */
const AREAS: Readonly<Record<string, (ctx: FlightContext) => EarthBox | null>> = {
  view: ctx => ctx.tools.ground.view.value,
  mission: ctx => {
    const [lats, lons] = [ctx.plan.pins.value.map(({ lat }) => lat), ctx.plan.pins.value.map(({ lon }) => lon)]

    return lats.length === 0
      ? null
      : {
        south: Math.min(...lats) - NEAR, north: Math.max(...lats) + NEAR,
        west: Math.min(...lons) - NEAR, east: Math.max(...lons) + NEAR,
      }
  },
}

/**
 * Saves the terrain files that were made.
 *
 * @param ctx the context
 * @param folder where
 * @param made the files
 * @param spacing how far apart their heights are (m)
 */
async function saveMade(ctx: FlightContext, folder: Folder, made: TerrainFile[], spacing: number): Promise<void> {
  for (const { name, pieces } of made) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await folder.savePieces(name, pieces)
  }
  const text = ctx.say('plan.terrain.made', { count: made.length, spacing })
  ctx.toasts.push({ id: 'terrain.make', severity: made.length > 0 ? 'success' : 'error', long: true, text })
}

/**
 * Makes ArduPilot's files of the heights of an area, as the user's own files of heights or else SRTM have them.
 *
 * @param ctx the context
 * @param box the area
 * @param spacing how far apart the heights are (m)
 */
async function makeTerrain(ctx: FlightContext, box: EarthBox, spacing: number): Promise<void> {
  const folder = await ctx.files.folder()
  if (folder === null) {
    return
  }
  ctx.toasts.push({ id: 'terrain.make', severity: 'info', text: ctx.say('plan.terrain.making') })
  const made = await ctx.tools.ground.makeTerrain(box, spacing)
  if (made === null) {
    ctx.toasts.push({ id: 'terrain.make', severity: 'error', text: ctx.say('plan.terrain.tooLarge') })
  } else {
    await saveMade(ctx, folder, made, spacing)
  }
}

/**
 * The command that makes terrain files.
 *
 * @returns the command, to be registered as a pair
 */
function terrainPair(): Command<FlightContext> {
  const somewhere: Check = ctx => (
    Object.values(AREAS).some(area => area(ctx) !== null) ? ENABLED : disabled('plan.reason.empty')
  )

  return {
    id: 'terrain.make', labelKey: 'cmd.terrain.make', groupKey: GROUP, isEnabled: somewhere,
    args: {
      area: {
        type: 'enum', labelKey: 'cmd.terrain.areaArg',
        options: Object.keys(AREAS).map(value => ({ value, labelKey: `plan.terrain.${value}` })),
      },
      spacing: { type: 'number', labelKey: 'cmd.terrain.spacingArg', min: 5, max: 100, integer: true, unit: 'm' },
    },
    run: async (ctx, args) => {
      const box = AREAS[String(args.area)]?.(ctx) ?? null
      if (box === null) {
        report(ctx, { ok: false, reasonKey: 'plan.reason.empty' })
      } else {
        await makeTerrain(ctx, box, Number(args.spacing))
      }
    },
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
      { id: 'terrain.card', labelKey: 'cmd.terrain.card', groupKey: GROUP, isEnabled: planned, run: saveTerrain },
      { ...base('map.toHome', [homeKnown]), run: ctx => show(ctx, [homeOf(ctx)!]) },
      { ...base('map.toMission', [planned]), run: ctx => show(ctx, ctx.plan.pins.value) },
      empty(),
    ],
    pairs: [terrainPair(), {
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
