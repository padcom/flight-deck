// The catalogue of the app's commands (docs/ELECTRON-UI.md, "Commands"): every user action, one file per area, registered in
// one registry. The real command of a pair is registered with its asking command (`<id>.ask`), which opens its dialog.
import type { Args, Command, CommandRegistry } from '@flight-deck/commands'
import type { ArgChoices, PaletteToggle } from '@flight-deck/ui-commands'
import { ACTION_DEFAULTS, actionCommands, auxChoices, pressedPlace } from './actions'
import { actionsTabCommands } from './actionsTab'
import { appCommands } from './app'
import { areaCommands } from './areas'
import { calibrationCommands } from './calibration'
import type { FlightContext } from './context'
import { DEFINITION_DEFAULTS, DOWNLOAD_DEFINITIONS, definitionChoices } from './definitions'
import { flyingCommands } from './flying'
import { firmwareCommands } from './firmware'
import { ftpCommands } from './ftp'
import { groundCommands } from './ground'
import { CONNECT_DEFAULTS, connectChoices, linkCommands } from './link'
import { linkToolCommands } from './linkTools'
import { logCommands } from './logs'
import { missionCommands, missionPairs, placeNow } from './mission'
import { motorCommands } from './motors'
import { navCommands } from './nav'
import { FRAME_CHOICES, framePair, paramFileCommands } from './paramFiles'
import { selectCommand } from './paramPalette'
import { paramListCommands } from './paramList'
import { baroPairs, paramCommands } from './params'
import { HUD_CHOICES, hudCommands } from './hud'
import { LAYER_CHOICES, layerCommands } from './layers'
import { MAP_CHOICES, mapCommands } from './maps'
import { POINT_CHOICES, pointCommands } from './points'
import { preflightCommands, preflightPairs } from './preflight'
import { replayCommands } from './replay'
import { quickCommands } from './quick'
import { settingsCommands } from './settings'
import { sikCommands, sikKey } from './sik'
import { REHEARSAL_DEFAULTS, rehearsalCommands, rehearsalNow } from './rehearsal'
import { simulationCommands } from './simulation'
import { TOGGLE_TUNING } from './tuning'
import { helperCommands } from './arming'
import { CAMERA_CHOICES, cameraCommands, cameraPairs } from './cameras'
import { SURVEY_DEFAULTS, surveyCommands, surveyPairs } from './survey'
import { patternCommands } from './patterns'
import { pictureCommands } from './pictures'
import { toolCommands } from './tools'
import { ADD_WARNING, REMOVE_WARNING } from './warnings'
import { TAKEOFF_DEFAULT, modesOf, vehicleCommands } from './vehicle'
import { updateCommands } from './updates'
import { viewCommands } from './view'
import { wizardCommands } from './wizard'

export type { FlightContext } from './context'

export { REPLAY_SCOPE } from './replay'

export { PLAN_SCOPE } from './mission'

export { PARAMS_SCOPE } from './paramList'

/**
 * The commands of the parameters.
 *
 * @returns the commands
 */
function allParamCommands(): Command<FlightContext>[] {
  return [...paramCommands(), ...paramListCommands(), selectCommand(), ...paramFileCommands()]
}

/**
 * The commands of Flight Planner.
 *
 * @returns the commands
 */
function planCommands(): Command<FlightContext>[] {
  return [
    ...missionCommands(),
    ...areaCommands(),
    ...surveyCommands(),
    ...cameraCommands(),
    ...patternCommands().commands,
    ...groundCommands().commands,
    ...rehearsalCommands().commands,
  ]
}

/**
 * The commands of Flight Planner that ask for something.
 *
 * @returns the commands, to be registered as pairs
 */
function planPairs(): Command<FlightContext>[] {
  return [
    ...missionPairs(),
    ...surveyPairs(),
    ...cameraPairs(),
    ...patternCommands().pairs,
    ...groundCommands().pairs,
    ...rehearsalCommands().pairs,
  ]
}

/**
 * The commands of the tools.
 *
 * @returns the commands, and those to be registered as pairs
 */
function moreTools(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const link = linkToolCommands()

  return {
    commands: [
      ...toolCommands(),
      ...pictureCommands(),
      ...simulationCommands(),
      ...wizardCommands(),
      ...link.commands,
      REMOVE_WARNING,
      TOGGLE_TUNING,
    ],
    pairs: [...link.pairs, ADD_WARNING, DOWNLOAD_DEFINITIONS],
  }
}

/**
 * The commands of a flight.
 *
 * @returns the commands, and those to be registered as pairs
 */
function flightCommands(): ReturnType<typeof moreTools> {
  const groups = [actionCommands(), flyingCommands(), pointCommands(), layerCommands(), mapCommands()]

  return {
    commands: groups.flatMap(({ commands }) => commands),
    pairs: [...groups.flatMap(({ pairs }) => pairs),
      ...hudCommands(),
      ...preflightPairs(),
      ...baroPairs(),
      framePair(),
      sikKey()],
  }
}

/**
 * Registers every command of the app.
 *
 * @param registry the registry
 * @param palette the palette's state (its command shows and hides it)
 * @returns the function that takes them all out again
 */
export function registerCatalogue(registry: CommandRegistry<FlightContext>, palette: PaletteToggle): () => void {
  const [link, vehicle] = [linkCommands(), vehicleCommands()]
  const [actions, logs, quick, ftp, tools] = [flightCommands(), logCommands(), quickCommands(), ftpCommands(), moreTools()]
  const layout = actionsTabCommands(id => registry.get(id))
  const off = [
    ...[...appCommands(palette, id => registry.invoke(id)),
      ...updateCommands(),
      ...settingsCommands(id => registry.get(id)),
      ...navCommands(),
      ...link.commands,
      ...vehicle.commands,
      ...actions.commands,
      ...preflightCommands(),
      ...allParamCommands(),
      ...calibrationCommands(),
      ...firmwareCommands(),
      ...motorCommands(),
      ...sikCommands(),
      ...ftp.commands,
      ...tools.commands,
      ...logs.commands,
      ...replayCommands(),
      ...[...viewCommands(), ...helperCommands()],
      ...[...quick.commands, ...layout.commands],
      ...planCommands()]
      .map(command => registry.register(command)),
    ...[link, vehicle, actions, quick, layout, ftp, logs, tools].flatMap(({ pairs }) => pairs).concat(planPairs())
      .map(command => registry.registerPair(command)),
  ]

  return () => off.forEach(f => f())
}

/** The values an asking dialog starts from the first time, by command. */
const DEFAULTS: Readonly<Record<string, Args>> = {
  ...SURVEY_DEFAULTS,
  ...ACTION_DEFAULTS,
  'link.connect': CONNECT_DEFAULTS,
  'definitions.download': DEFINITION_DEFAULTS,
  'vehicle.qnh': { pressure: 1013.25 },
  'vehicle.baroHeight': { metres: 0 },
  'warning.add': { side: 'over', field2: 'none', side2: 'over', limit2: 0, repeat: 0, tone: 'error' },
  'mission.rehearse': REHEARSAL_DEFAULTS,
  'mission.overGround': { altitude: 30 },
  'mission.rotate': { angle: 90 },
  'terrain.make': { area: 'view', spacing: 30 },
  'vehicle.takeoff': { altitude: TAKEOFF_DEFAULT },
}

/** What an asking dialog's arguments may be chosen from, by command: known as it opens (the serial ports there are now). */
const CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'link.connect': connectChoices,
  'definitions.download': definitionChoices,
  ...HUD_CHOICES,
  ...POINT_CHOICES,
  ...LAYER_CHOICES,
  ...MAP_CHOICES,
  ...CAMERA_CHOICES,
  ...FRAME_CHOICES,
  'vehicle.aux': ctx => Promise.resolve(auxChoices(ctx)),
  'vehicle.mode': ctx => Promise.resolve({ mode: modesOf(ctx).map(({ value, label }) => ({ value: String(value), label })) }),
}

/** The values an asking dialog starts from when it changes something that is there, by command: what it is now. */
const CURRENT: Readonly<Record<string, (ctx: FlightContext) => Args>> = {
  'ftp.folder': () => ({ name: '' }),
  'ftp.rename': ({ tools }) => ({ name: tools.ftp.chosen.value[0]?.name ?? '' }),
  'mission.resume': ({ vehicle }) => ({ seq: Math.max(1, vehicle.state.value.values.wpNumber ?? 1) }),
  'mission.rehearse': rehearsalNow,
  'link.connect': ({ preferences }) => preferences.connection.value,
  'mission.coordinates': placeNow,
  'vehicle.goto': pressedPlace,
  'vehicle.look': pressedPlace,
  'vehicle.home': pressedPlace,
  'quick.size': ({ quick }) => ({ columns: quick.layout.value.columns, rows: quick.layout.value.rows }),
}

/**
 * The values an asking dialog starts from because they are so now.
 *
 * @param command the real command
 * @param ctx the context
 * @returns the values (none for most commands)
 */
export function currentOf(command: Command<FlightContext>, ctx: FlightContext): Args {
  return CURRENT[command.id]?.(ctx) ?? {}
}

/**
 * What an asking dialog's arguments may be chosen from.
 *
 * @param command the real command
 * @param ctx the context
 * @returns the choices by argument (none for most commands)
 */
export function choicesOf(command: Command<FlightContext>, ctx: FlightContext): ArgChoices | Promise<ArgChoices> {
  return CHOICES[command.id]?.(ctx) ?? {}
}

/**
 * The text arguments whose value is not among their choices (a serial port used last time, unplugged since): they start
 * from the first choice instead.
 *
 * @param command the real command
 * @param values the values so far
 * @param choices what the arguments may be chosen from
 * @returns the values that change
 */
function chosen(command: Command<FlightContext>, values: Args, choices: ArgChoices): Args {
  const texts = Object.entries(choices).filter(([name]) => command.args?.[name]?.type === 'string')

  return Object.fromEntries(texts.flatMap(([name, options]) => {
    const among = options.length === 0 || options.some(option => option.value === values[name])

    return among ? [] : [[name, options[0]!.value]]
  }))
}

/**
 * The values an asking dialog starts from: the ones used last time, over the defaults; a text argument not among its
 * choices starts from the first one.
 *
 * @param command the real command
 * @param last the values used last time
 * @param choices what the arguments may be chosen from
 * @returns the values
 */
export function prefillOf(command: Command<FlightContext>, last: Args, choices: ArgChoices = {}): Args {
  const values = { ...DEFAULTS[command.id], ...last }

  return { ...values, ...chosen(command, values, choices) }
}
