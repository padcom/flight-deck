// The commands a mission's items may be: for those that are edited by name, what each is called, whether it has a place, and the
// fields of its form. A parameter the vehicle does not keep (a waypoint's second to fourth, a speed change's place) has no
// field: it would be a number that does nothing. Where the vehicle keeps less than it is given (a hold time as a whole number of
// seconds, an altitude to the centimetre), the field says what it keeps (`keptValue`). Every other command (a vehicle or a file
// may have any) is `otherCommand`: its four parameters, its place and altitude as plain numbers, kept as they came.
import type { CommandDef, Field, VehicleFamily } from './commandTypes'
import { COMMANDS, NAMES_A_PLACE, ROI, SET_HOME, ZEROS, param } from './commands'
import { FRAME_ABOVE_HOME, FRAME_OWN, type Plan, type PlanItem } from './model'

/**
 * Whether an item must have a place. A command with a place of its own does; set home and a point of interest only take one
 * when they say so (home "given here", a ROI "a place"): with none, the vehicle takes "where it is", the opposite of what the
 * item says.
 *
 * @param item the item
 * @param def its command
 * @returns whether a place is needed
 */
export function placeNeeded(item: PlanItem, def: CommandDef): boolean {
  return def.place === 'required' || NAMES_A_PLACE[item.command] === item.p1
}

/**
 * Whether the vehicle keeps the frame of an item's altitude (it does not for set home and a point of interest).
 *
 * @param def the command
 * @returns whether the frame is kept
 */
export function keepsFrame(def: CommandDef): boolean {
  return def.altitude && def.command !== SET_HOME && def.command !== ROI
}

/**
 * Whether a command or a field is a kind of vehicle's.
 *
 * @param thing the command or the field
 * @param family the kind (null: not known, so it is)
 * @returns true when it is
 */
export function isFor(thing: Pick<CommandDef, 'only'>, family: VehicleFamily | null): boolean {
  return family === null || thing.only === undefined || thing.only.includes(family)
}

/**
 * The commands a kind of vehicle knows.
 *
 * @param family the kind (null: not known)
 * @returns the catalog's, in its order
 */
export function commandsOf(family: VehicleFamily | null): readonly CommandDef[] {
  return COMMANDS.filter(def => isFor(def, family))
}

/** MAV_CMD_NAV_LAST: the commands up to it are navigation, the vehicle flies to them. */
const NAV_LAST = 95

/** The definitions by command: the catalog's, and those made for other commands as they are met. */
const DEFINITIONS = new Map(COMMANDS.map(def => [def.command, def]))

/**
 * The definition of a command the catalog does not name: its parameters, place and altitude as plain numbers.
 *
 * @param command the MAV_CMD
 * @returns its definition
 */
function otherCommand(command: number): CommandDef {
  const fields = (['p1', 'p2', 'p3', 'p4'] as const).map(slot => param(slot, slot, { optional: true }))

  return { command, id: 'other', nav: command <= NAV_LAST, place: 'optional', altitude: true, fields, fresh: ZEROS }
}

/**
 * The definition of a command.
 *
 * @param command the MAV_CMD
 * @returns the catalog's, or that of any other command
 */
export function definitionOf(command: number): CommandDef {
  const known = DEFINITIONS.get(command) ?? otherCommand(command)
  DEFINITIONS.set(command, known)

  return known
}

/**
 * Whether the catalog names a command.
 *
 * @param command the MAV_CMD
 * @returns true when it does
 */
export function isNamed(command: number): boolean {
  return definitionOf(command).id !== 'other'
}

/**
 * The altitude a new item of a command has: its own when the catalog gives one, else the plan's default for a command that has an
 * altitude, else none.
 *
 * @param def the command
 * @param plan the plan
 * @returns metres, or null
 */
function altitudeOfNew(def: CommandDef, plan: Plan): number | null {
  if (def.fresh.alt !== undefined) {
    return def.fresh.alt
  }

  return def.altitude ? plan.defaults.alt : null
}

/**
 * A new item of a command, as the plan's defaults and the catalog say.
 *
 * @param def the command
 * @param plan the plan (its default altitude and frame)
 * @param id the id of the item
 * @returns the item
 */
export function freshItem(def: CommandDef, plan: Plan, id: number): PlanItem {
  const own = !def.altitude && def.place === 'none'

  return {
    id,
    command: def.command,
    frame: own ? FRAME_OWN : plan.defaults.frame ?? FRAME_ABOVE_HOME,
    lat: null,
    lon: null,
    alt: altitudeOfNew(def, plan),
    p1: null,
    p2: null,
    p3: null,
    p4: null,
    autocontinue: true,
    ...def.fresh,
  }
}

/**
 * The whole number that is left of a number when its fraction is cut off (null when there is no fraction, or no number).
 *
 * @param value the number
 * @returns the whole number, when that is not the number
 */
function cutOff(value: number | null): number | null {
  const whole = Math.trunc(value ?? NaN)

  return Number.isFinite(whole) && whole !== value ? whole : null
}

/**
 * What the vehicle keeps of a value the user typed into a field (null when it keeps what was typed).
 *
 * @param field the field
 * @param value what was typed
 * @returns what the vehicle holds, when that is not what was typed
 */
export function keptValue(field: Field, value: number | null): number | null {
  return field.keep === 'whole' ? cutOff(value) : null
}

/**
 * What the vehicle keeps of an altitude: the centimetre (null when that is what was typed).
 *
 * @param alt metres
 * @returns metres to the centimetre, when that is not what was typed
 */
export function keptAltitude(alt: number | null): number | null {
  if (alt === null || !Number.isFinite(alt)) {
    return null
  }
  const centimetres = Math.trunc(alt * 100) / 100

  return Math.abs(centimetres - alt) < 1e-9 ? null : centimetres
}
