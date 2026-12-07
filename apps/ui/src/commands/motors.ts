// The motor test's commands: spinning one motor for a moment, and stopping it. A test needs the user's word that the propellers
// are off, given on the page; without it, it is asked for (held to confirm). None while armed.
import { promiseTimeout } from '@vueuse/core'
import { type Args, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/** The group of the motor test's commands. */
const GROUP = 'cmd.group.calibration'

/** How long is waited between two motors of a sequence: the backend starts none while the one before may still turn (ms). */
const BETWEEN_MS = 1200

/** A throttle and a time. */
const SPIN_ARGS = {
  throttle: { type: 'number', labelKey: 'motors.throttle', min: 1, max: 20 },
  seconds: { type: 'number', labelKey: 'motors.seconds', min: 0.1, max: 2 },
} as const

const disarmed: Check = ctx => (isArmed(ctx) ? disabled('motors.reason.armed') : ENABLED)
const told: Check = ctx => (ctx.propsOff.value ? ENABLED : disabled('motors.reason.propellers'))

/** The sequence that runs: none when it is 0, and another number for each. */
interface Sequence {
  run: number
}

/**
 * Spins one motor after the other, each a test of its own; a refusal, the stop, or leaving the page ends it.
 *
 * @param ctx the context
 * @param args how many motors, at which throttle and for how long
 * @param sequence the sequence that runs
 */
async function spinAll(ctx: FlightContext, args: Args, sequence: Sequence): Promise<void> {
  sequence.run += 1
  const { run } = sequence
  const [count, throttle, seconds] = [Number(args.count), Number(args.throttle), Number(args.seconds)]
  const goesOn = (): boolean => sequence.run === run && ctx.propsOff.value
  const one = async (motor: number): Promise<void> => {
    const { ok } = report(ctx, await ctx.vehicle.testMotor({ motor, throttle, seconds }))
    sequence.run += ok ? 0 : 1
    await promiseTimeout(seconds * 1000 + BETWEEN_MS)
  }
  for (let motor = 1; motor <= count && goesOn(); motor += 1) {
    // eslint-disable-next-line no-await-in-loop -- one motor after the other
    await one(motor)
  }
}

/**
 * The command that spins one motor after the other.
 *
 * @param sequence the sequence that runs
 * @returns the command
 */
function sequenceCommand(sequence: Sequence): Command<FlightContext> {
  return {
    id: 'motor.sequence', labelKey: 'cmd.motor.sequence', groupKey: GROUP, listed: false,
    args: { count: { type: 'number', labelKey: 'motors.motor', min: 1, max: 12, integer: true }, ...SPIN_ARGS },
    isEnabled: ctx => allOf(ctx, [linked, disarmed, told]), run: (ctx, args) => spinAll(ctx, args, sequence),
  }
}

/**
 * The motor test's commands.
 *
 * @returns the commands
 */
export function motorCommands(): Command<FlightContext>[] {
  const sequence: Sequence = { run: 0 }

  return [
    sequenceCommand(sequence),
    {
      id: 'motor.test', labelKey: 'cmd.motor.test', buttonLabelKey: 'cmd.motor.testButton', groupKey: GROUP, listed: false,
      dangerous: true,
      args: {
        motor: { type: 'number', labelKey: 'motors.motor', min: 1, max: 12, integer: true },
        ...SPIN_ARGS,
      },
      isEnabled: ctx => allOf(ctx, [linked, disarmed]),
      confirmation: ctx => (ctx.propsOff.value
        ? null
        : { titleKey: 'cmd.motor.testTitle', bodyKey: 'cmd.motor.testBody', hold: true }),
      run: async (ctx, { motor, throttle, seconds }) => report(ctx, await ctx.vehicle.testMotor({
        motor: Number(motor), throttle: Number(throttle), seconds: Number(seconds),
      })),
    },
    {
      id: 'motor.stop', labelKey: 'cmd.motor.stop', buttonLabelKey: 'cmd.motor.stopButton', groupKey: GROUP, weight: 30,
      isEnabled: ctx => allOf(ctx, [linked]), run: async ctx => {
        sequence.run += 1

        return report(ctx, await ctx.vehicle.stopMotor())
      },
    },
  ]
}
