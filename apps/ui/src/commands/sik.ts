// The commands of the SiK radios' setup: reading both radios, copying the settings that must be alike, writing what was typed and
// the factory settings (both asked first: a radio with other settings is out of reach of one that was not changed with it).
import { type Args, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type Check, type FlightContext, allOf, isArmed, report } from './context'

const working: Check = ctx => (ctx.tools.sik.updating.value?.phase === 'writing' ? disabled('sik.reason.busy') : ENABLED)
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
function sikCommand(
  id: string, checks: readonly Check[], run: (ctx: FlightContext, args: Args) => unknown,
): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, buttonLabelKey: `cmd.${id}Button`, groupKey: 'cmd.group.radio', weight: 20,
    isEnabled: ctx => allOf(ctx, checks), run,
  }
}

/**
 * The command that gives the radios their key, asked for.
 *
 * @returns the command, to be registered as a pair
 */
export function sikKey(): Command<FlightContext> {
  return {
    ...sikCommand('sik.key', [free, working, disarmed, read], async (ctx, args) => (
      report(ctx, await ctx.tools.sik.key(String(args.key)))
    )),
    args: { key: { type: 'string', labelKey: 'cmd.sik.keyArg', pattern: '^([0-9A-Fa-f]{32}){1,2}$' } },
  }
}

/**
 * The commands that give the radio a firmware.
 *
 * @returns the commands
 */
function updates(): Command<FlightContext>[] {
  const checks = [free, working, ported, disarmed]
  const words = { titleKey: 'cmd.sik.updateTitle', bodyKey: 'cmd.sik.updateBody', hold: true }
  const ask = { dangerous: true, confirmation: () => words }

  return [
    { ...sikCommand('sik.update', checks, async ctx => report(ctx, await ctx.tools.sik.update())), ...ask },
    {
      ...sikCommand('sik.updateFile', checks, async ctx => {
        const file = await ctx.files.openBytes('.ihx,.hex')

        return file === null ? null : report(ctx, await ctx.tools.sik.update(file.data))
      }),
      ...ask,
    },
  ]
}

/**
 * The commands of the SiK radios.
 *
 * @returns the commands
 */
export function sikCommands(): Command<FlightContext>[] {
  return [
    ...updates(),
    sikCommand('sik.load', [free, working, ported], async ctx => report(ctx, await ctx.tools.sik.load())),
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
