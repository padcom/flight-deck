// The commands of the simulation: ArduPilot's own (SITL), a program of the user's.
import { promiseTimeout } from '@vueuse/core'
import type { ControlOutcome } from '@flight-deck/contract'
import type { Command } from '@flight-deck/commands'
import type { FlightContext } from './context'
import { given, toolCommand } from './tools'

/** Where it is heard. */
const TARGET = { kind: 'tcp', host: '127.0.0.1', port: 5760 } as const

/** How often it is tried, and how long is waited before each time (ms). */
const TRIES = 5

const WAIT_MS = 1500

const still = given(ctx => !ctx.tools.link.sitl.value.running, 'sitl.reason.running')
const runs = given(ctx => ctx.tools.link.sitl.value.running, 'sitl.reason.not')
const named = given(ctx => ctx.tools.link.sitlForm.value.program !== '', 'sitl.reason.program')

/**
 * Connects to the simulation as soon as it answers.
 *
 * @param ctx the context
 * @param left how many times it is tried
 * @param wait how long is waited before each (ms)
 * @returns how it went
 */
async function connect(ctx: FlightContext, left: number, wait: number): Promise<ControlOutcome> {
  await promiseTimeout(wait)
  const link = await ctx.vehicle.connect(TARGET)
  if (link.kind !== 'failed') {
    return { ok: true }
  }

  return left > 1 && ctx.tools.link.sitl.value.running
    ? connect(ctx, left - 1, wait)
    : { ok: false, reasonKey: 'sitl.reason.silent', reasonParams: { error: link.error } }
}

/**
 * The commands of the simulation.
 *
 * @param wait how long is waited for it (ms)
 * @returns the commands
 */
export function simulationCommands(wait = WAIT_MS): Command<FlightContext>[] {
  return [
    toolCommand('sitl.start', [still, named], async ctx => {
      const outcome = await ctx.tools.link.setSitl(true)

      return outcome.ok ? connect(ctx, TRIES, wait) : outcome
    }),
    toolCommand('sitl.stop', [runs], ctx => ctx.tools.link.setSitl(false)),
  ]
}
