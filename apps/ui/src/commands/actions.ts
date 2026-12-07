// The commands of Mission Planner's Actions, Payload and Servo tabs: the mission's course, flying to a place, speed, home, where
// the vehicle and its gimbal look, pictures, servos and relays, calibrations on the ground, and the emergency stop.
import type { VehicleAction } from '@flight-deck/contract'
import { type Args, type ArgsSchema, type Command, type Confirmation, ENABLED, disabled } from '@flight-deck/commands'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'
import { isPlane, takeGuided } from './guided'

/** The group of the commands. */
const GROUP = 'cmd.group.vehicle'

/** GUIDED's number for a Copter and for a Plane or Rover. */

/** A place. */
const PLACE_ARGS: ArgsSchema = {
  lat: { type: 'number', labelKey: 'cmd.act.lat', min: -90, max: 90, unit: '°' },
  lon: { type: 'number', labelKey: 'cmd.act.lon', min: -180, max: 180, unit: '°' },
}

/** An altitude above home. */
const ALTITUDE_ARGS: ArgsSchema = { alt: { type: 'number', labelKey: 'cmd.act.alt', min: 1, max: 10_000, unit: 'm' } }

const disarmed: Check = ctx => (isArmed(ctx) ? disabled('flight.reason.armed') : ENABLED)
const armed: Check = ctx => (isArmed(ctx) ? ENABLED : disabled('flight.reason.disarmed'))

/** How old the vehicle's position may be for it to be flown to (ms). */
const FRESH_MS = 2000

/**
 * Where the vehicle is now.
 *
 * @param ctx the context
 * @returns its place, or null when it has not been said lately
 */
function freshPlace(ctx: FlightContext): { lat: number, lon: number } | null {
  const { position } = ctx.vehicle.state.value

  return position !== null && Date.now() - position.at < FRESH_MS ? position : null
}

const placed: Check = ctx => (freshPlace(ctx) === null ? disabled('flight.reason.noPosition') : ENABLED)

/** What a command has besides its action. */
interface Own {
  /** Whether it is done in GUIDED, which the vehicle is put in first. */
  guided?: boolean
  /** Its arguments. */
  args?: ArgsSchema
  /** Its preconditions besides a link. */
  checks?: readonly Check[]
  /** What is asked before it. */
  ask?: 'always' | 'armed' | 'hold'
  /** Whether the palette lists it. */
  listed?: boolean
}

/**
 * What is asked before a command.
 *
 * @param id the command
 * @param ask when
 * @returns the question's maker
 */
function question(id: string, ask: Own['ask']): (ctx: FlightContext) => Confirmation | null {
  return ctx => (ask === 'armed' && !isArmed(ctx)
    ? null
    : { titleKey: `cmd.${id}Title`, bodyKey: `cmd.${id}Body`, hold: ask === 'hold' })
}

/**
 * A command that has the vehicle do something.
 *
 * @param id its id
 * @param action what, given its arguments
 * @param own what else it has
 * @returns the command
 */
function acting(
  id: string, action: (args: Args, ctx: FlightContext) => VehicleAction, own: Own = {},
): Command<FlightContext> {
  const { checks = [], ask, guided, ...rest } = own
  const danger = ask === undefined ? {} : { dangerous: true, confirmation: question(id, ask) }

  return {
    id, labelKey: `cmd.${id}`, groupKey: GROUP, weight: 40, ...rest, ...danger,
    isEnabled: ctx => allOf(ctx, [linked, ...checks]),
    run: async (ctx, given) => {
      if (guided !== true || await takeGuided(ctx)) {
        report(ctx, await ctx.vehicle.act(action(given, ctx)))
      }
    },
  }
}

/**
 * Numbers of arguments.
 *
 * @param args the arguments
 * @returns the number of a name
 */
const numbers = (args: Args) => (name: string): number => Number(args[name])

/**
 * The commands few vehicles need.
 *
 * @returns the commands
 */
function rareCommands(): Command<FlightContext>[] {
  return [
    acting('vehicle.abortLanding', () => ({ do: 'abortLanding' }), { checks: [armed] }),
    acting('vehicle.parachute', () => ({ do: 'parachute' }), { ask: 'hold' }),
    acting('vehicle.terminate', () => ({ do: 'terminate' }), { ask: 'hold' }),
    acting('vehicle.engineStart', () => ({ do: 'engine', on: true }), { ask: 'always' }),
    acting('vehicle.engineStop', () => ({ do: 'engine', on: false }), { ask: 'always' }),
    acting('vehicle.batteryReset', () => ({ do: 'batteryReset' }), { checks: [disarmed] }),
    acting('vehicle.recordStart', () => ({ do: 'record', on: true })),
    acting('vehicle.recordStop', () => ({ do: 'record', on: false })),
    acting('vehicle.clock', () => ({ do: 'clock' })),
    acting('vehicle.formatCard', () => ({ do: 'formatCard' }), { checks: [disarmed], ask: 'hold' }),
    acting('vehicle.highLatencyOn', () => ({ do: 'highLatency', on: true })),
    acting('vehicle.highLatencyOff', () => ({ do: 'highLatency', on: false })),
    acting('vehicle.mountMode', args => ({ do: 'mountMode', mode: Number(args.mode) }), {
      listed: false, args: {
        mode: {
          type: 'enum', labelKey: 'cmd.act.mountMode',
          options: ['retract', 'neutral', 'aimed', 'radio', 'place', 'vehicle', 'home']
            .map((name, value) => ({ value: String(value), labelKey: `cmd.act.mount.${name}` })),
        },
      },
    }),
  ]
}

/**
 * The commands few vehicles need that ask for something.
 *
 * @returns the commands, to be registered as pairs
 */
function rarePairs(): Command<FlightContext>[] {
  const positions = ['low', 'middle', 'high']
    .map((name, value) => ({ value: String(value), labelKey: `cmd.act.position.${name}` }))

  return [
    acting('vehicle.aux', args => ({ do: 'aux', function: Number(args.function), position: Number(args.position) }), {
      ask: 'armed', args: {
        function: { type: 'number', labelKey: 'cmd.act.function', integer: true, min: 1, max: 65_535 },
        position: { type: 'enum', labelKey: 'cmd.act.positionArg', options: positions },
      },
    }),
    acting('vehicle.compassFromHeading', args => ({ do: 'compassFromHeading', heading: Number(args.heading) }), {
      checks: [disarmed], args: { heading: { type: 'number', labelKey: 'cmd.act.heading', min: 0, max: 360, unit: '°' } },
    }),
    acting('vehicle.jumpTag', args => ({ do: 'jumpTag', tag: Number(args.tag) }), {
      ask: 'armed', args: { tag: { type: 'number', labelKey: 'cmd.act.tag', integer: true, min: 1, max: 65_535 } },
    }),
    acting('vehicle.note', args => ({ do: 'note', text: String(args.text) }), {
      args: { text: { type: 'string', labelKey: 'cmd.act.text' } },
    }),
  ]
}

/**
 * The commands for the ground: calibrations, and the parameters' reset.
 *
 * @returns the commands
 */
function groundedCommands(): Command<FlightContext>[] {
  return [
    acting('vehicle.calibrateGyro', () => ({ do: 'calibrate', what: 'gyro' }), { checks: [disarmed] }),
    acting('vehicle.calibrateBaro', () => ({ do: 'calibrate', what: 'baro' }), { checks: [disarmed] }),
    acting('vehicle.trustAccel', () => ({ do: 'trustCalibration', what: 'accel' }), { checks: [disarmed], ask: 'hold' }),
    acting('vehicle.trustCompass', () => ({ do: 'trustCalibration', what: 'compass' }), { checks: [disarmed], ask: 'hold' }),
    acting('vehicle.resetParams', () => ({ do: 'resetParams' }), { checks: [disarmed], ask: 'hold' }),
  ]
}

/**
 * The commands that need no numbers asked for.
 *
 * @returns the commands
 */
function plainCommands(): Command<FlightContext>[] {
  return [
    acting('vehicle.missionStart', () => ({ do: 'missionStart' }), { checks: [armed], ask: 'armed' }),
    acting('vehicle.missionRestart', () => ({ do: 'missionCurrent', seq: 1, restart: true }), { ask: 'armed' }),
    acting('vehicle.pause', () => ({ do: 'pause' }), { checks: [armed] }),
    acting('vehicle.continue', () => ({ do: 'continue' }), { checks: [armed] }),
    acting('vehicle.homeHere', () => ({ do: 'homeHere' }), { ask: 'always' }),
    acting('vehicle.lookAhead', () => ({ do: 'lookAhead' })),
    acting('vehicle.picture', () => ({ do: 'picture' })),
    acting('vehicle.emergencyStop', () => ({ do: 'emergencyStop' }), { ask: 'hold' }),
    acting('vehicle.prearm', () => ({ do: 'prearm' }), { checks: [disarmed] }),
    acting('vehicle.forceArm', () => ({ do: 'forceArm' }), { checks: [disarmed], ask: 'hold' }),
    acting('vehicle.safetyOn', () => ({ do: 'safety', on: true }), { ask: 'armed' }),
    acting('vehicle.safetyOff', () => ({ do: 'safety', on: false }), { ask: 'always' }),
    ...rareCommands(),
    ...groundedCommands(),
    acting('vehicle.servo', args => ({ do: 'servo', channel: Number(args.channel), pulse: Number(args.pulse) }), {
      listed: false, args: {
        channel: { type: 'number', labelKey: 'cmd.act.channel', integer: true, min: 1, max: 32 },
        pulse: { type: 'number', labelKey: 'cmd.act.pulse', integer: true, min: 500, max: 2500, unit: 'µs' },
      },
    }),
    acting('vehicle.relay', args => ({ do: 'relay', relay: Number(args.relay), on: args.on === true }), {
      listed: false, args: {
        relay: { type: 'number', labelKey: 'cmd.act.relay', integer: true, min: 0, max: 15 },
        on: { type: 'boolean', labelKey: 'cmd.act.on' },
      },
    }),
  ]
}

/**
 * The commands that ask for numbers.
 *
 * @returns the commands, to be registered as pairs
 */
function askingCommands(): Command<FlightContext>[] {
  return [
    acting('vehicle.missionCurrent', args => ({ do: 'missionCurrent', seq: Number(args.seq), restart: false }), {
      ask: 'armed', args: { seq: { type: 'number', labelKey: 'cmd.act.seq', integer: true, min: 1, max: 2000 } },
    }),
    acting('vehicle.goto', args => {
      const n = numbers(args)

      return { do: 'goto', lat: n('lat'), lon: n('lon'), alt: n('alt') }
    }, { args: { ...PLACE_ARGS, ...ALTITUDE_ARGS }, checks: [armed], guided: true }),
    acting('vehicle.altitude', (args, ctx) => (isPlane(ctx)
      ? { do: 'altitude', alt: Number(args.alt) }
      : { do: 'goto', ...freshPlace(ctx)!, alt: Number(args.alt) }), {
      args: ALTITUDE_ARGS, checks: [armed, placed], guided: true,
    }),
    acting('vehicle.speed', args => ({ do: 'speed', speed: Number(args.speed) }), {
      args: { speed: { type: 'number', labelKey: 'cmd.act.speed', min: 0.5, max: 100, unit: 'm/s' } },
    }),
    acting('vehicle.look', args => {
      const n = numbers(args)

      return { do: 'look', lat: n('lat'), lon: n('lon'), alt: n('height') }
    }, { args: { ...PLACE_ARGS, height: { type: 'number', labelKey: 'cmd.act.alt', min: -1000, max: 10_000, unit: 'm' } } }),
    acting('vehicle.gimbal', args => ({ do: 'gimbal', pitch: Number(args.pitch), yaw: Number(args.yaw) }), {
      args: {
        pitch: { type: 'number', labelKey: 'cmd.act.pitch', min: -180, max: 180, unit: '°' },
        yaw: { type: 'number', labelKey: 'cmd.act.yaw', min: -180, max: 180, unit: '°' },
      },
    }),
  ]
}

/**
 * The command that makes home of a place.
 *
 * @returns the command
 */
function homeCommand(): Command<FlightContext> {
  return acting('vehicle.home', args => {
    const n = numbers(args)

    return { do: 'home', lat: n('lat'), lon: n('lon'), alt: n('sea') }
  }, {
    ask: 'always', args: { ...PLACE_ARGS, sea: { type: 'number', labelKey: 'cmd.act.sea', min: -500, max: 9000, unit: 'm' } },
  })
}

/** What the dialogs start from the first time, by command. */
export const ACTION_DEFAULTS: Readonly<Record<string, Args>> = {
  'vehicle.missionCurrent': { seq: 1 },
  'vehicle.goto': { alt: 20 },
  'vehicle.altitude': { alt: 20 },
  'vehicle.speed': { speed: 5 },
  'vehicle.look': { height: 0 },
  'vehicle.gimbal': { pitch: -90, yaw: 0 },
  'vehicle.aux': { position: '2' },
}

/**
 * Where the map was pressed last, for the dialogs that ask for a place.
 *
 * @param ctx the context
 * @returns the place, if there is one
 */
export function pressedPlace(ctx: FlightContext): Args {
  const at = ctx.pressed.value

  return at === null ? {} : { lat: Math.round(at.lat * 1e7) / 1e7, lon: Math.round(at.lon * 1e7) / 1e7 }
}

/**
 * The commands of the actions.
 *
 * @returns the commands, and those to be registered as pairs
 */
export function actionCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  return { commands: plainCommands(), pairs: [...askingCommands(), ...rarePairs(), homeCommand()] }
}
