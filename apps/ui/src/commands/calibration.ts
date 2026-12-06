// The calibrations' commands (Setup › Mandatory Hardware): the accelerometer's (the six positions, step by step; the level; the
// simple one), the compass's (start, accept, cancel) and the reboot it needs after (dangerous: held to confirm), the radio's
// (record the extremes, the trims, save), and the ESC calibration (dangerous: the motors may run at full power at the next
// boot, so the props must be off; held to confirm). None starts without a vehicle or while it is armed, nor while another
// runs; each tells the user, in a toast, why the vehicle refused, and how a one-step calibration went.
import type { ControlOutcome } from '@flight-deck/contract'
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { radioResults, radioWrites } from '../config/radioCal'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/** The group of the calibrations' commands. */
const GROUP = 'cmd.group.calibration'

/** The accelerometer calibration's phases while it runs. */
const ACCEL_RUNNING = new Set(['starting', 'place', 'confirming', 'sampling'])

/** The parameter that asks ArduCopter for the ESC calibration at its next boot, and the value that does (MP's). */
export const ESC_CALIBRATION = { param: 'ESC_CALIBRATION', value: 3 } as const

/**
 * Whether a calibration runs on the vehicle.
 *
 * @param ctx the context
 * @returns true when one does
 */
export function calibrating(ctx: FlightContext): boolean {
  const compass = ctx.calibration.compass.value.phase

  return ACCEL_RUNNING.has(ctx.calibration.accel.value.phase) || compass === 'running' || compass === 'reported'
}

/**
 * Disarmed (a calibration is refused while armed).
 *
 * @param ctx the context
 * @returns the availability
 */
const disarmed: Check = ctx => (isArmed(ctx) ? disabled('cal.reason.armed') : ENABLED)

/**
 * No calibration runs.
 *
 * @param ctx the context
 * @returns the availability
 */
const idle: Check = ctx => (calibrating(ctx) ? disabled('cal.reason.busy') : ENABLED)

/**
 * A check of a condition.
 *
 * @param holds whether it holds
 * @param reasonKey why not
 * @returns the check
 */
function given(holds: (ctx: FlightContext) => boolean, reasonKey: string): Check {
  return ctx => (holds(ctx) ? ENABLED : disabled(reasonKey))
}

/** What a calibration that starts needs: a vehicle, disarmed, and no other calibration. */
const STARTABLE: readonly Check[] = [linked, disarmed, idle]

/**
 * Tells the user how a one-step calibration went: a success toast, or why not.
 *
 * @param ctx the context
 * @param outcome how it went
 * @param doneKey the message of a success
 * @returns the outcome
 */
function told(ctx: FlightContext, outcome: ControlOutcome, doneKey: string): ControlOutcome {
  if (outcome.ok) {
    ctx.toasts.push({ id: doneKey, severity: 'success', text: ctx.say(doneKey) })
  }

  return report(ctx, outcome)
}

/**
 * A command of the group.
 *
 * @param id its id
 * @param checks its preconditions
 * @param run what it does
 * @returns the command (labelled `cmd.<id>`, its button `cmd.<id>Button`)
 */
function calCommand(id: string, checks: readonly Check[], run: (ctx: FlightContext) => unknown): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, buttonLabelKey: `cmd.${id}Button`, groupKey: GROUP, weight: 40,
    isEnabled: ctx => allOf(ctx, checks), run,
  }
}

/**
 * The accelerometer's commands.
 *
 * @returns the commands
 */
function accelCommands(): Command<FlightContext>[] {
  const phase = (ctx: FlightContext): string => ctx.calibration.accel.value.phase
  const asked = given(ctx => phase(ctx) === 'place', 'cal.reason.notAsked')
  const running = given(ctx => ACCEL_RUNNING.has(phase(ctx)), 'cal.reason.notRunning')

  return [
    calCommand('cal.accel.start', STARTABLE, async ctx => report(ctx, await ctx.calibration.startAccel())),
    calCommand('cal.accel.next', [asked], async ctx => report(ctx, await ctx.calibration.nextAccel())),
    calCommand('cal.accel.cancel', [running], async ctx => report(ctx, await ctx.calibration.cancelAccel())),
    calCommand('cal.accel.level', STARTABLE, async ctx => told(ctx, await ctx.calibration.level(), 'cal.levelDone')),
    calCommand('cal.accel.simple', STARTABLE, async ctx => told(ctx, await ctx.calibration.simpleAccel(), 'cal.simpleDone')),
  ]
}

/**
 * The compass's commands, and the reboot.
 *
 * @returns the commands
 */
function compassCommands(): Command<FlightContext>[] {
  const phase = (ctx: FlightContext): string => ctx.calibration.compass.value.phase
  const good = (ctx: FlightContext): boolean => ctx.calibration.compass.value.compasses.some(c => c.report?.ok === true)
  const reported = given(ctx => phase(ctx) === 'reported' && good(ctx), 'cal.reason.notReported')
  const running = given(ctx => phase(ctx) === 'running' || phase(ctx) === 'reported', 'cal.reason.notRunning')
  const reboot = calCommand('vehicle.reboot', STARTABLE, async ctx => told(ctx, await ctx.calibration.reboot(), 'cal.rebooted'))

  return [
    calCommand('cal.compass.start', STARTABLE, async ctx => report(ctx, await ctx.calibration.startCompass())),
    calCommand('cal.compass.accept', [reported], async ctx => told(ctx, await ctx.calibration.acceptCompass(), 'cal.accepted')),
    calCommand('cal.compass.cancel', [running], async ctx => report(ctx, await ctx.calibration.cancelCompass())),
    {
      ...reboot, groupKey: 'cmd.group.vehicle', dangerous: true,
      confirmation: () => ({ titleKey: 'cmd.vehicle.rebootTitle', bodyKey: 'cmd.vehicle.rebootBody', hold: true }),
    },
  ]
}

/**
 * Writes what the radio calibration found (each value read back), and ends it.
 *
 * @param ctx the context
 */
async function saveRadio(ctx: FlightContext): Promise<void> {
  const writes = radioWrites(radioResults(ctx.calibration.radio.value), name => ctx.params.has(name))
  writes.forEach(w => ctx.params.draft(w.name, w.value))

  for (const w of writes) {
    // eslint-disable-next-line no-await-in-loop -- one write after the other, each read back
    await ctx.params.write(w.name)
  }
  ctx.calibration.endRadio(true)
}

/**
 * The radio's commands.
 *
 * @returns the commands
 */
function radioCommands(): Command<FlightContext>[] {
  const phase = (ctx: FlightContext): string => ctx.calibration.radio.value.phase
  const hasRc = given(ctx => (ctx.vehicle.state.value.rc?.channels.length ?? 0) > 0, 'cal.reason.noRc')
  const radioIdle = given(ctx => ['idle', 'saved'].includes(phase(ctx)), 'cal.reason.busy')
  const stepping = given(ctx => ['recording', 'centring'].includes(phase(ctx)), 'cal.reason.notRunning')
  const reviewed = given(ctx => phase(ctx) === 'review', 'cal.reason.notReviewed')
  const running = given(ctx => !['idle', 'saved'].includes(phase(ctx)), 'cal.reason.notRunning')

  return [
    calCommand('cal.radio.start', [linked, hasRc, radioIdle], ctx => ctx.calibration.startRadio()),
    calCommand('cal.radio.next', [stepping], ctx => ctx.calibration.nextRadio()),
    calCommand('cal.radio.save', [linked, reviewed], saveRadio),
    calCommand('cal.radio.cancel', [running], ctx => ctx.calibration.endRadio(false)),
  ]
}

/**
 * Asks ArduCopter for the ESC calibration at its next boot (ESC_CALIBRATION 3, written and read back), as MP does.
 *
 * @param ctx the context
 */
async function calibrateEscs(ctx: FlightContext): Promise<void> {
  const { param, value } = ESC_CALIBRATION
  ctx.params.draft(param, value)
  const outcome = await ctx.params.write(param)
  if (outcome?.ok === true) {
    ctx.toasts.push({ id: 'cal.escSet', severity: 'success', text: ctx.say('cal.escSet'), long: true })
  } else {
    ctx.toasts.push({ id: 'cal.escFailed', severity: 'error', text: ctx.say('cal.escFailed') })
  }
}

/**
 * The ESC calibration's command.
 *
 * @returns the command
 */
function escCommand(): Command<FlightContext> {
  const hasParam = given(ctx => ctx.params.has(ESC_CALIBRATION.param), 'cal.reason.noEscCalibration')

  const command = calCommand('cal.esc.start', [...STARTABLE, hasParam], calibrateEscs)

  return {
    ...command, dangerous: true,
    confirmation: () => ({ titleKey: 'cmd.cal.esc.startTitle', bodyKey: 'cmd.cal.esc.startBody', hold: true }),
  }
}

/**
 * The calibrations' commands.
 *
 * @returns the commands
 */
export function calibrationCommands(): Command<FlightContext>[] {
  return [...accelCommands(), ...compassCommands(), ...radioCommands(), escCommand()]
}
