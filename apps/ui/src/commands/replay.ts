// The commands of the recordings of links: open one to look through or to play, and its playing.
import type { ControlOutcome, FtpData } from '@flight-deck/contract'
import { type ArgsSchema, type Command } from '@flight-deck/commands'
import type { FlightContext } from './context'
import { given, toolCommand } from './tools'

/** The speeds it plays at. */
export const SPEEDS = [0.25, 0.5, 1, 2, 5, 10, 20]

/** The argument that names a recording. */
const NAME_ARGS: ArgsSchema = { name: { type: 'string', labelKey: 'cmd.replay.nameArg' } }

const playing = given(ctx => ctx.tools.replay.state.value !== null, 'replay.reason.none')

/**
 * Shows Flight Data.
 *
 * @param ctx the context
 * @returns done
 */
function showFlight(ctx: FlightContext): Promise<void> {
  return ctx.go('flight')
}

/**
 * Plays a recording.
 *
 * @param ctx the context
 * @param name its name
 * @param data what it holds
 * @returns how it went
 */
async function play(ctx: FlightContext, name: string, data: Uint8Array): Promise<ControlOutcome> {
  const outcome = await ctx.tools.replay.load(name, data)
  if (!outcome.ok) {
    return outcome
  }
  const link = await ctx.vehicle.connect({ kind: 'replay', name })
  if (link.kind === 'failed') {
    return { ok: false, reasonKey: 'replay.reason.failed', reasonParams: { error: link.error } }
  }
  await showFlight(ctx)

  return outcome
}

/**
 * Does something with a recording on this computer.
 *
 * @param use what
 * @returns what a command runs
 */
function reading(
  use: (ctx: FlightContext, name: string, data: Uint8Array) => Promise<ControlOutcome>,
): (ctx: FlightContext, args: Readonly<Record<string, unknown>>) => Promise<ControlOutcome> {
  return async (ctx, args) => {
    const name = String(args.name)
    const result: FtpData = await ctx.tools.replay.read(name)

    return result.ok ? use(ctx, name, result.data) : result
  }
}

/**
 * Lists the recordings.
 *
 * @param ctx the context
 * @returns done
 */
async function list(ctx: FlightContext): Promise<ControlOutcome> {
  await ctx.go('logs')
  await ctx.tools.replay.list()

  return { ok: true }
}

/**
 * The commands of the recordings.
 *
 * @returns the commands
 */
export function replayCommands(): Command<FlightContext>[] {
  const open = async (ctx: FlightContext): Promise<ControlOutcome> => {
    const file = await ctx.files.openBytes('.tlog,.rlog')

    return file === null ? { ok: true } : play(ctx, file.name, file.data)
  }

  return [
    toolCommand('replay.open', [], open),
    toolCommand('replay.list', [], list),
    { ...toolCommand('replay.start', [], reading(play)), listed: false, args: NAME_ARGS },
    {
      ...toolCommand('replay.look', [], reading((ctx, name, data) => ctx.tools.logs.open(name, data))), listed: false,
      args: NAME_ARGS,
    },
    toolCommand('replay.pause', [playing], ctx => ctx.tools.replay.play(0)),
    {
      ...toolCommand('replay.play', [playing], (ctx, args) => ctx.tools.replay.play(Number(args.speed))),
      args: { speed: { type: 'number', labelKey: 'cmd.replay.speedArg', min: 0.1, max: 100 } },
      entries: ctx => SPEEDS.map(speed => (
        { id: 'replay.play', args: { speed }, label: ctx.say('cmd.replay.playAt', { speed }) })),
    },
    {
      ...toolCommand('replay.seek', [playing], (ctx, args) => ctx.tools.replay.seek(Number(args.position))),
      listed: false, args: { position: { type: 'number', labelKey: 'cmd.replay.positionArg', min: 0 } },
    },
  ]
}
