// The commands of the SiK radios' setup: reading both radios, copying the settings that must be alike, writing what was typed and
// the factory settings (both asked first: a radio with other settings is out of reach of one that was not changed with it).
import type { SikSide } from '@flight-deck/contract'
import { type Args, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type SikEnd, sikSettings, sikText } from '../backend/sik'
import { type Check, type FlightContext, allOf, isArmed, report } from './context'

const working: Check = ctx => (ctx.tools.sik.updating.value?.phase === 'writing' ? disabled('sik.reason.busy') : ENABLED)
const free: Check = ctx => (ctx.tools.sik.busy.value ? disabled('sik.reason.busy') : ENABLED)
const ported: Check = ctx => (ctx.tools.sik.port.value.path === '' ? disabled('ports.reason.none') : ENABLED)
const read: Check = ctx => (ctx.tools.sik.radios.value === null ? disabled('sik.reason.notRead') : ENABLED)
const paired: Check = ctx => ((ctx.tools.sik.radios.value?.remote ?? null) === null ? disabled('sik.reason.noRemote') : ENABLED)
const disarmed: Check = ctx => (isArmed(ctx) ? disabled('sik.reason.armed') : ENABLED)
const quiet: Check = ctx => (ctx.tools.sik.signal.value === null ? ENABLED : disabled('sik.reason.busy'))
const watched: Check = ctx => (ctx.tools.sik.signal.value === null ? disabled('sik.reason.unwatched') : ENABLED)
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
 * The settings of a radio.
 *
 * @param ctx the context
 * @param end the radio
 * @returns them; none for one that was not read
 */
function settingsAt(ctx: FlightContext, end: SikEnd): SikSide['settings'] {
  return ctx.tools.sik.radios.value?.[end]?.settings ?? []
}

/**
 * The radio a command is for.
 *
 * @param given its arguments
 * @returns the radio
 */
function endOf(given: Args): SikEnd {
  return given.end === 'remote' ? 'remote' : 'local'
}

/**
 * A key no one knows, as long as the radio's encryption takes it.
 *
 * @param ctx the context
 * @returns the key (hexadecimal)
 */
function randomKey(ctx: FlightContext): string {
  const level = settingsAt(ctx, 'local').find(({ name }) => name === 'ENCRYPTION_LEVEL')?.value
  const bytes = crypto.getRandomValues(new Uint8Array(level === 2 ? 32 : 16))

  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
}

/**
 * A command whose button says the same.
 *
 * @param command the command
 * @returns it
 */
function alike(command: Command<FlightContext>): Command<FlightContext> {
  return { ...command, buttonLabelKey: command.labelKey }
}

/**
 * The commands that set a radio up for something.
 *
 * @returns the commands
 */
function uses(): Command<FlightContext>[] {
  const asked = [free, working, disarmed, read]

  return [
    alike(sikCommand('sik.mavlink', [free, read], ctx => ctx.tools.sik.preset('mavlink'))),
    alike(sikCommand('sik.lowLatency', [free, read], ctx => ctx.tools.sik.preset('lowLatency'))),
    {
      ...alike(sikCommand('sik.randomKey', asked, async ctx => report(ctx, await ctx.tools.sik.key(randomKey(ctx))))),
      dangerous: true, confirmation: () => ({ titleKey: 'cmd.sik.randomKeyTitle', bodyKey: 'cmd.sik.randomKeyBody' }),
    },
    {
      ...alike(sikCommand('sik.failsafe', asked, async (ctx, args) => (
        report(ctx, await ctx.tools.sik.failsafe(endOf(args)))
      ))),
      args: { end: { type: 'string', labelKey: 'cmd.sik.endArg' } }, listed: false,
      dangerous: true, confirmation: () => ({ titleKey: 'cmd.sik.failsafeTitle', bodyKey: 'cmd.sik.failsafeBody' }),
    },
  ]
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
 * Types the settings of a file for a radio.
 *
 * @param ctx the context
 * @param end the radio
 */
async function loadFile(ctx: FlightContext, end: SikEnd): Promise<void> {
  const { sik } = ctx.tools
  const values = sikSettings(await ctx.files.open('.txt') ?? '')
  settingsAt(ctx, end).filter(({ name }) => values.has(name)).forEach(({ id, name }) => sik.type(end, id, values.get(name)!))
}

/**
 * Saves a radio's settings to a file.
 *
 * @param ctx the context
 * @param end the radio
 */
function saveFile(ctx: FlightContext, end: SikEnd): void {
  const side = ctx.tools.sik.radios.value?.[end]

  if (side) {
    ctx.files.save(`radio-${end}.txt`, sikText(side, ctx.tools.sik.typed.value[end]))
  }
}

/**
 * The commands of the files of settings.
 *
 * @returns the commands
 */
function files(): Command<FlightContext>[] {
  const args = { end: { type: 'string' as const, labelKey: 'cmd.sik.endArg' } }

  return [
    { ...sikCommand('sik.fileSave', [read], (ctx, given) => saveFile(ctx, endOf(given))), args, listed: false },
    { ...sikCommand('sik.fileLoad', [free, read], (ctx, given) => loadFile(ctx, endOf(given))), args, listed: false },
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
    ...uses(),
    sikCommand('sik.load', [free, working, ported], async ctx => report(ctx, await ctx.tools.sik.load())),
    ...files(),
    sikCommand('sik.watch', [free, working, ported, quiet], async ctx => report(ctx, await ctx.tools.sik.watch())),
    sikCommand('sik.unwatch', [watched], async ctx => report(ctx, await ctx.tools.sik.unwatch())),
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
