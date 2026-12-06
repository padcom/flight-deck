// The motor test's commands: spinning one motor for a moment, and stopping it. A test needs the user's word that the propellers
// are off, given on the page; without it, it is asked for (held to confirm). None while armed.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type FlightContext, allOf, isArmed, linked, report } from './context'

/** The group of the motor test's commands. */
const GROUP = 'cmd.group.calibration'

/**
 * The motor test's commands.
 *
 * @returns the commands
 */
export function motorCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'motor.test', labelKey: 'cmd.motor.test', buttonLabelKey: 'cmd.motor.testButton', groupKey: GROUP, listed: false,
      dangerous: true,
      args: {
        motor: { type: 'number', labelKey: 'motors.motor', min: 1, max: 12, integer: true },
        throttle: { type: 'number', labelKey: 'motors.throttle', min: 1, max: 20 },
        seconds: { type: 'number', labelKey: 'motors.seconds', min: 0.1, max: 2 },
      },
      isEnabled: ctx => allOf(ctx, [linked, c => (isArmed(c) ? disabled('motors.reason.armed') : ENABLED)]),
      confirmation: ctx => (ctx.propsOff.value
        ? null
        : { titleKey: 'cmd.motor.testTitle', bodyKey: 'cmd.motor.testBody', hold: true }),
      run: async (ctx, { motor, throttle, seconds }) => report(ctx, await ctx.vehicle.testMotor({
        motor: Number(motor), throttle: Number(throttle), seconds: Number(seconds),
      })),
    },
    {
      id: 'motor.stop', labelKey: 'cmd.motor.stop', buttonLabelKey: 'cmd.motor.stopButton', groupKey: GROUP, weight: 30,
      isEnabled: ctx => allOf(ctx, [linked]), run: async ctx => report(ctx, await ctx.vehicle.stopMotor()),
    },
  ]
}
