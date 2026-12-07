// The commands of the app's updates.
import type { Command } from '@flight-deck/commands'
import type { UpdateState } from '../updates'
import { type FlightContext, isArmed } from './context'
import { given, toolCommand } from './tools'

/**
 * A check of how the updates are.
 *
 * @param kinds how they may be
 * @param reasonKey why not
 * @returns the check
 */
const when = (kinds: readonly UpdateState['kind'][], reasonKey: string) => given(
  ctx => kinds.includes(ctx.updates.state.value.kind), reasonKey,
)

/**
 * Asks something of the updates.
 *
 * @param what what
 * @returns what runs
 */
const ask = (what: 'check' | 'fetch' | 'install') => (ctx: FlightContext) => {
  ctx.updates.ask(what)

  return Promise.resolve({ ok: true } as const)
}

/**
 * The commands.
 *
 * @returns them
 */
export function updateCommands(): Command<FlightContext>[] {
  return [
    toolCommand('updates.check', [when(['idle', 'current', 'failed', 'available'], 'updates.reason.busy')], ask('check')),
    toolCommand('updates.fetch', [when(['available'], 'updates.reason.none')], ask('fetch')),
    // The app ends and starts again: not while a vehicle may be flying.
    toolCommand('updates.install', [
      when(['ready'], 'updates.reason.notReady'), given(ctx => !isArmed(ctx), 'updates.reason.armed'),
    ], ask('install')),
  ].map(command => ({ ...command, groupKey: 'cmd.group.app' }))
}
