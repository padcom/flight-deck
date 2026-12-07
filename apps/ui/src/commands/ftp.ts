// The commands of the vehicle's files (Mission Planner's MAVFtp). What changes them is refused while the vehicle is armed.
import type { ControlOutcome } from '@flight-deck/contract'
import { type ArgsSchema, type Command, ENABLED } from '@flight-deck/commands'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'
import { asked, given, toolCommand } from './tools'

/** The argument that names a file or directory. */
const NAME_ARGS: ArgsSchema = { name: { type: 'string', labelKey: 'cmd.ftp.nameArg', pattern: '^[^/\\0]+$' } }

const idle = given(ctx => !ctx.tools.ftp.busy.value, 'ftp.reason.busy')
const listed = given(ctx => ctx.tools.ftp.entries.value !== null, 'ftp.reason.notListed')
const disarmed = given(ctx => !isArmed(ctx), 'ftp.reason.armed')
const chosen = given(ctx => ctx.tools.ftp.chosen.value !== null, 'ftp.reason.none')
const file = given(ctx => ctx.tools.ftp.chosen.value?.directory === false, 'ftp.reason.noFile')

/** The preconditions of what changes the directory. */
const CHANGES: readonly Check[] = [linked, idle, listed, disarmed]

/**
 * Whether the directory has something of a name (the card tells no capitals from small letters).
 *
 * @param ctx the context
 * @param name the name
 * @returns true when it has
 */
function taken(ctx: FlightContext, name: string): boolean {
  return (ctx.tools.ftp.entries.value ?? []).some(e => e.name.toLowerCase() === name.toLowerCase())
}

/**
 * Copies the file chosen to the computer.
 *
 * @param ctx the context
 * @returns how it went
 */
async function download(ctx: FlightContext): Promise<ControlOutcome> {
  const { name } = ctx.tools.ftp.chosen.value!
  const result = await ctx.tools.ftp.read()
  if (result.ok) {
    ctx.files.saveBytes(name, result.data)
  }

  return result.ok ? { ok: true } : result
}

/**
 * Copies files to the directory shown, one after the other, until one can't be.
 *
 * @param ctx the context
 * @param files the files
 * @returns how it went
 */
async function put(ctx: FlightContext, files: readonly { name: string, data: Uint8Array }[]): Promise<ControlOutcome> {
  const [picked, ...rest] = files
  if (picked === undefined) {
    return { ok: true }
  }
  const outcome: ControlOutcome = taken(ctx, picked.name)
    ? { ok: false, reasonKey: 'ftp.reason.taken', reasonParams: { name: picked.name } }
    : await ctx.tools.ftp.write(picked.name, picked.data)

  return outcome.ok ? put(ctx, rest) : outcome
}

/**
 * Copies a file that is chosen, to the directory shown.
 *
 * @param ctx the context
 * @returns how it went
 */
async function upload(ctx: FlightContext): Promise<ControlOutcome> {
  const picked = await ctx.files.openBytes()

  return put(ctx, picked === null ? [] : [picked])
}

/**
 * Copies the files that were dropped, to the directory shown.
 *
 * @param ctx the context
 * @returns how it went
 */
function drop(ctx: FlightContext): Promise<ControlOutcome> {
  const { dropped } = ctx.tools.ftp
  const files = dropped.value
  dropped.value = []

  return put(ctx, files)
}

/**
 * Asks for a file's checksum, which the page shows.
 *
 * @param ctx the context
 * @returns how it went
 */
async function checksum(ctx: FlightContext): Promise<ControlOutcome> {
  const result = await ctx.tools.ftp.ask()

  return result.ok ? { ok: true } : result
}

/**
 * A command that is given a name.
 *
 * @param id its id
 * @param checks its preconditions
 * @param run what it does with the name
 * @returns the command (to be registered as a pair)
 */
function naming(
  id: string, checks: readonly Check[], run: (ctx: FlightContext, name: string) => Promise<ControlOutcome>,
): Command<FlightContext> {
  return {
    ...toolCommand(id, checks, () => Promise.resolve({ ok: true })), args: NAME_ARGS,
    isEnabled: ctx => allOf(ctx, checks),
    run: async (ctx, args) => {
      const name = String(args.name)
      report(ctx, taken(ctx, name) ? { ok: false, reasonKey: 'ftp.reason.taken', reasonParams: { name } } : await run(ctx, name))
    },
  }
}

/**
 * The commands of the files.
 *
 * @returns the commands, and those to be registered as pairs
 */
export function ftpCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const open: Command<FlightContext> = {
    ...toolCommand('ftp.open', [linked, idle], (ctx, args) => ctx.tools.ftp.open(String(args.path))),
    listed: false, args: { path: { type: 'string', labelKey: 'cmd.ftp.pathArg' } },
  }
  const choose: Command<FlightContext> = {
    id: 'ftp.choose', labelKey: 'cmd.ftp.choose', groupKey: 'cmd.group.tools', listed: false, args: NAME_ARGS,
    isEnabled: () => ENABLED,
    run: ({ tools: { ftp } }, args) => {
      ftp.chosen.value = ftp.entries.value?.find(e => e.name === args.name) ?? null
    },
  }

  return {
    commands: [
      open,
      choose,
      toolCommand('ftp.refresh', [linked, idle], ctx => ctx.tools.ftp.open(ctx.tools.ftp.path.value)),
      toolCommand('ftp.download', [linked, idle, file], download),
      toolCommand('ftp.upload', CHANGES, upload),
      { ...toolCommand('ftp.drop', CHANGES, drop), listed: false },
      toolCommand('ftp.sum', [linked, idle, file], checksum),
      asked(toolCommand('ftp.remove', [...CHANGES, chosen], ctx => ctx.tools.ftp.remove()), false),
      toolCommand('ftp.stop', [given(ctx => ctx.tools.ftp.busy.value, 'ftp.reason.idle')], ctx => ctx.tools.ftp.stop()),
    ],
    pairs: [
      naming('ftp.folder', CHANGES, (ctx, name) => ctx.tools.ftp.mkdir(name)),
      naming('ftp.rename', [...CHANGES, chosen], (ctx, name) => ctx.tools.ftp.rename(name)),
    ],
  }
}
