// The commands of the SiK radios' setup: reading both radios, copying the settings that must be alike, writing what was typed and
// the factory settings (both asked first: a radio with other settings is out of reach of one that was not changed with it).
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type Check, type FlightContext, allOf, isArmed, report } from './context'

const free: Check = ctx => (ctx.tools.sik.busy.value ? disabled('sik.reason.busy') : ENABLED)
const ported: Check = ctx => (ctx.tools.sik.port.value.path === '' ? disabled('ports.reason.none') : ENABLED)
const read: Check = ctx => (ctx.tools.sik.radios.value === null ? disabled('sik.reason.notRead') : ENABLED)
const paired: Check = ctx => ((ctx.tools.sik.radios.value?.remote ?? null) === null ? disabled('sik.reason.noRemote') : ENABLED)
const disarmed: Check = ctx => (isArmed(ctx) ? disabled('sik.reason.armed') : ENABLED)
const changed: Check = ctx => {
  const { local, remote } = ctx.tools.sik.typed.value

  return Object.keys({ ...local, ...remote }).length === 0 ? disabled('sik.reason.unchanged') : ENABLED
}

/**
 * A command of the group.
 *
 * @param id its id
 * @param checks its preconditions
 * @param run what it does
 * @returns the command (labelled `cmd.<id>`, its button `cmd.<id>Button`)
 */
function sikCommand(id: string, checks: readonly Check[], run: (ctx: FlightContext) => unknown): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, buttonLabelKey: `cmd.${id}Button`, groupKey: 'cmd.group.radio', weight: 20,
    isEnabled: ctx => allOf(ctx, checks), run,
  }
}

/**
 * The commands of the SiK radios.
 *
 * @returns the commands
 */
export function sikCommands(): Command<FlightContext>[] {
  return [
    sikCommand('sik.load', [free, ported], async ctx => report(ctx, await ctx.tools.sik.load())),
    sikCommand('sik.copy', [free, read, paired], ctx => ctx.tools.sik.copy()),
    {
      ...sikCommand('sik.save', [free, disarmed, read, changed], async ctx => report(ctx, await ctx.tools.sik.save())),
      dangerous: true, confirmation: () => ({ titleKey: 'cmd.sik.saveTitle', bodyKey: 'cmd.sik.saveBody' }),
    },
    {
      ...sikCommand('sik.reset', [free, disarmed, read], async ctx => report(ctx, await ctx.tools.sik.reset())),
      dangerous: true, confirmation: () => ({ titleKey: 'cmd.sik.resetTitle', bodyKey: 'cmd.sik.resetBody', hold: true }),
    },
  ]
}
