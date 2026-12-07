// The commands of the logs: open one, graph its fields, save it for other programs, and those on the vehicle.
import type { ControlOutcome, FtpData, LogFormat, VehicleLog } from '@flight-deck/contract'
import { type ArgsSchema, type Command } from '@flight-deck/commands'
import { type Check, type FlightContext, allOf, isArmed, linked } from './context'
import { numberText } from '@flight-deck/numbers'
import type { Axis } from '../backend/logs'
import type { Folder } from '../files'
import { readyFor } from '../logs/ready'
import { asked, given, toolCommand } from './tools'

/** The files that are logs. */
export const LOG_FILES = '.bin,.BIN,.tlog,.rlog,.log'

/** The kinds of files a log can be saved as, with their extensions. */
const FORMATS: Readonly<Record<LogFormat, string>> = {
  kml: 'kml', gpx: 'gpx', matlab: 'mat', waypoints: 'waypoints', all: 'csv', text: 'log',
}

/** The tables of a wide CSV file, when none are named. */
const WIDE = 'GPS ATT NTUN CTUN MODE BAT'

/** The argument that is an expression. */
const EXPRESSION_ARGS: ArgsSchema = { expression: { type: 'string', labelKey: 'cmd.log.expressionArg' } }

/** The argument that names a log on the vehicle. */
const ID_ARGS: ArgsSchema = { id: { type: 'number', labelKey: 'cmd.logs.idArg', integer: true, min: 0 } }

const opened = given(ctx => ctx.tools.logs.log.value !== null, 'logs.reason.none')
const free = given(ctx => !ctx.tools.logs.opening.value, 'logs.reason.opening')
const plotted = given(ctx => ctx.tools.logs.graphs.value.length > 0, 'logs.reason.noGraph')
const disarmed = given(ctx => !isArmed(ctx), 'logs.reason.armed')
const ticked = given(ctx => ctx.tools.logs.ticked.value.length > 0, 'logs.reason.noneTicked')
const idle = given(ctx => !ctx.tools.logs.busy.value, 'logs.reason.busy')

/** The preconditions of what is done with the logs on the vehicle. */
const THERE: readonly Check[] = [linked, disarmed, idle]

/**
 * Saves what came of something.
 *
 * @param ctx the context
 * @param name the file's name
 * @param result what came of it
 * @returns how it went
 */
function saved(ctx: FlightContext, name: string, result: FtpData): ControlOutcome {
  if (!result.ok) {
    return result
  }
  ctx.files.saveBytes(name, result.data)

  return { ok: true }
}

/**
 * The name of the log that is open, without its extension.
 *
 * @param ctx the context
 * @returns the name
 */
const baseName = (ctx: FlightContext): string => ctx.tools.logs.log.value!.name.replace(/\.\w+$/u, '')

/**
 * Shows the log browser.
 *
 * @param ctx the context
 * @returns done
 */
function showLogs(ctx: FlightContext): Promise<void> {
  return ctx.go('logs')
}

/**
 * A command that saves the log for another program.
 *
 * @param to the kind of file
 * @returns the command
 */
function exporting(to: LogFormat): Command<FlightContext> {
  return toolCommand(`log.${to}`, [opened], async ctx => {
    const name = `${baseName(ctx)}.${FORMATS[to]}`

    return saved(ctx, name, await ctx.tools.logs.export({ to }))
  })
}

const fitted = given(ctx => Boolean(ctx.tools.logs.log.value?.compasses.length), 'logs.reason.noFit')

/**
 * The commands that save something of a log.
 *
 * @returns the commands
 */
function savingCommands(): Command<FlightContext>[] {
  return [
    ...(Object.keys(FORMATS) as LogFormat[]).map(exporting),
    toolCommand('log.anonymize', [], async ctx => {
      const file = await ctx.files.openBytes('.bin,.BIN,.tlog,.rlog')

      return file === null
        ? { ok: true }
        : saved(ctx, `anonymous-${file.name}`, await ctx.tools.logs.anonymize(file.name, file.data))
    }),
    toolCommand('log.compasses', [opened, fitted], ctx => {
      const lines = ctx.tools.logs.log.value!.compasses.flatMap(one => one.params)
        .map(({ name, value }) => `${name},${numberText(value)}\n`)
      ctx.files.save(`${baseName(ctx)}-compasses.param`, lines.join(''))

      return Promise.resolve({ ok: true })
    }),
    toolCommand('log.params', [opened], ctx => {
      const lines = ctx.tools.logs.log.value!.params.map(({ name, value }) => `${name},${numberText(value)}\n`)
      ctx.files.save(`${baseName(ctx)}.param`, lines.join(''))

      return Promise.resolve({ ok: true })
    }),
  ]
}

/**
 * The commands of the log that is open.
 *
 * @returns the commands
 */
function hereCommands(): Command<FlightContext>[] {
  const open = async (ctx: FlightContext): Promise<ControlOutcome> => {
    const file = await ctx.files.openBytes(LOG_FILES)
    if (file === null) {
      return { ok: true }
    }
    await showLogs(ctx)

    return ctx.tools.logs.open(file.name, file.data)
  }

  return [
    { ...toolCommand('log.open', [free], open), icon: 'folder', weight: 40 },
    toolCommand('log.close', [opened], ctx => ctx.tools.logs.close()),
    {
      ...toolCommand('log.csv', [opened], async (ctx, args) => saved(
        ctx, `${baseName(ctx)}-${String(args.table)}.csv`, await ctx.tools.logs.export({ to: 'csv', table: String(args.table) }),
      )),
      listed: false, args: { table: { type: 'string', labelKey: 'cmd.log.tableArg' } },
    },
  ]
}

/**
 * The command that shows a ready-made graph.
 *
 * @returns the command
 */
function readyCommand(): Command<FlightContext> {
  return {
    ...toolCommand('log.ready', [opened], (ctx, args) => {
      const found = readyFor(ctx.tools.logs.log.value!.tables).find(one => one.name === args.name)

      return found === undefined
        ? Promise.resolve({ ok: false, reasonKey: 'logs.reason.noReady' })
        : ctx.tools.logs.plotAll(found.name, found.expressions)
    }),
    listed: false, args: { name: { type: 'string', labelKey: 'cmd.log.nameArg' } },
  }
}

/**
 * The command that chooses a graph's axis.
 *
 * @returns the command
 */
function axisCommand(): Command<FlightContext> {
  return {
    ...toolCommand('log.axis', [plotted], (ctx, args) => {
      const others = [...ctx.tools.logs.axes.value].filter(([expression]) => expression !== args.expression)
      const own = args.axis === 'own' ? [] : [[String(args.expression), args.axis as Axis] as const]
      ctx.tools.logs.axes.value = new Map([...others, ...own])

      return Promise.resolve({ ok: true })
    }),
    listed: false, args: { ...EXPRESSION_ARGS, axis: { type: 'string', labelKey: 'cmd.log.axisArg' } },
  }
}

/**
 * The commands of the graphs.
 *
 * @returns the commands
 */
function graphCommands(): Command<FlightContext>[] {
  const ok: ControlOutcome = { ok: true }
  const keep = (ctx: FlightContext, expressions: (expression: string) => boolean): Promise<ControlOutcome> => {
    ctx.tools.logs.ready.value = ''
    ctx.tools.logs.graphs.value = ctx.tools.logs.graphs.value.filter(graph => expressions(graph.expression))

    return Promise.resolve(ok)
  }
  const show = async (ctx: FlightContext, stretch: { from: number, to: number } | null): Promise<ControlOutcome> => {
    await ctx.tools.logs.show(stretch)

    return ok
  }

  return [
    {
      ...toolCommand('log.unplot', [plotted], (ctx, args) => keep(ctx, one => one !== args.expression)),
      listed: false, args: EXPRESSION_ARGS,
    },
    readyCommand(),
    toolCommand('log.unplotAll', [plotted], ctx => keep(ctx, () => false)),
    {
      ...toolCommand('log.show', [plotted], (ctx, args) => show(ctx, { from: Number(args.from), to: Number(args.to) })),
      listed: false, args: {
        from: { type: 'number', labelKey: 'cmd.log.fromArg' }, to: { type: 'number', labelKey: 'cmd.log.toArg' },
      },
    },
    axisCommand(),
    toolCommand('log.showAll', [plotted], ctx => show(ctx, null)),
  ]
}

/**
 * Downloads a log of the vehicle's, and does something with it.
 *
 * @param use what
 * @returns what a command runs
 */
function downloading(
  use: (ctx: FlightContext, name: string, result: FtpData) => ControlOutcome | Promise<ControlOutcome>,
): (ctx: FlightContext, args: Readonly<Record<string, unknown>>) => Promise<ControlOutcome> {
  return async (ctx, args) => {
    const log = ctx.tools.logs.there.value?.find(one => one.id === args.id)
    if (log === undefined) {
      return { ok: false, reasonKey: 'logs.reason.noSuch' }
    }

    return use(ctx, `log-${log.id}.bin`, await ctx.tools.logs.download(log))
  }
}

/**
 * The name of a vehicle's log, as a file: when it was made, if it says, and its number.
 *
 * @param log the log
 * @returns the name
 */
function fileName(log: VehicleLog): string {
  const at = log.time === 0 ? '' : `${new Date(log.time * 1000).toISOString().slice(0, 19).replaceAll(':', '-')} `

  return `${at}log-${log.id}.bin`
}

/**
 * The logs that are ticked.
 *
 * @param ctx the context
 * @returns them
 */
function tickedLogs(ctx: FlightContext): VehicleLog[] {
  return (ctx.tools.logs.there.value ?? []).filter(log => ctx.tools.logs.ticked.value.includes(log.id))
}

/**
 * Downloads the logs that are ticked, one after another, to a folder.
 *
 * @param ctx the context
 * @param folder the folder
 * @returns how it went
 */
async function saveAll(ctx: FlightContext, folder: Folder): Promise<ControlOutcome> {
  const { ticked: chosen, download } = ctx.tools.logs
  const wanted = tickedLogs(ctx)

  for (const log of wanted) {
    // eslint-disable-next-line no-await-in-loop -- the vehicle sends one at a time
    const result = await download(log)
    if (!result.ok) {
      return result
    }
    // eslint-disable-next-line no-await-in-loop -- as above
    await folder.save(fileName(log), result.data)
    chosen.value = chosen.value.filter(id => id !== log.id)
  }
  ctx.toasts.push({ id: 'logs-saved', severity: 'success', text: ctx.say('logs.saved', { count: wanted.length }) })

  return { ok: true }
}

/**
 * Asks for a folder, and downloads the logs that are ticked to it.
 *
 * @param ctx the context
 * @returns how it went
 */
async function saveTicked(ctx: FlightContext): Promise<ControlOutcome> {
  const folder = await ctx.files.folder()

  return folder === null ? { ok: true } : saveAll(ctx, folder)
}

/**
 * The commands of the logs on the vehicle.
 *
 * @returns the commands
 */
function thereCommands(): Command<FlightContext>[] {
  const opening = downloading((ctx, name, result) => (result.ok ? ctx.tools.logs.open(name, result.data) : result))

  return [
    toolCommand('logs.list', THERE, async ctx => {
      await showLogs(ctx)

      return ctx.tools.logs.list()
    }),
    { ...toolCommand('logs.save', THERE, downloading(saved)), listed: false, args: ID_ARGS },
    toolCommand('logs.saveTicked', [...THERE, ticked], saveTicked),
    { ...toolCommand('logs.open', [...THERE, free], opening), listed: false, args: ID_ARGS },
    asked(toolCommand('logs.erase', THERE, ctx => ctx.tools.logs.erase()), true),
    toolCommand('logs.stop', [given(ctx => ctx.tools.logs.busy.value, 'logs.reason.idle')], ctx => ctx.tools.logs.stop()),
  ]
}

/** Makes a file of another, with its path; or says why it can't. */
type Maker = (name: string, data: Uint8Array) => Promise<FtpData & { path: string }>

/**
 * Saves files made of others in a folder, one after the other.
 *
 * @param ctx the context
 * @param files the files
 * @param make makes the file of one
 * @param folder the folder
 * @returns how it went
 */
async function made(ctx: FlightContext, files: readonly File[], make: Maker, folder: Folder): Promise<ControlOutcome> {
  /* eslint-disable no-await-in-loop -- each may be large */
  for (const file of files) {
    const result = await make(file.name, new Uint8Array(await file.arrayBuffer()))
    if (!result.ok) {
      return result
    }
    await folder.save(result.path, result.data)
  }
  /* eslint-enable no-await-in-loop */
  ctx.toasts.push({ id: 'logs-saved', severity: 'success', text: ctx.say('logs.saved', { count: files.length }) })

  return { ok: true }
}

/**
 * Saves files made of others in a folder the user chooses.
 *
 * @param ctx the context
 * @param files the files
 * @param make makes the file of one
 * @returns how it went
 */
async function intoFolder(ctx: FlightContext, files: readonly File[], make: Maker): Promise<ControlOutcome> {
  const folder = files.length === 0 ? null : await ctx.files.folder()

  return folder === null ? { ok: true } : made(ctx, files, make, folder)
}

/**
 * Converts several logs.
 *
 * @returns the command, to be registered as a pair
 */
function convertPair(): Command<FlightContext> {
  const options = Object.keys(FORMATS).map(value => ({ value, labelKey: `logs.format.${value}` }))

  return {
    ...toolCommand('log.convert', [], async (ctx, args) => {
      const to = args.to as LogFormat

      return intoFolder(ctx, await ctx.files.openMany(LOG_FILES), async (name, data) => ({
        ...await ctx.tools.logs.convert(name, data, to), path: `${name.replace(/\.\w+$/u, '')}.${FORMATS[to]}`,
      }))
    }),
    args: { to: { type: 'enum', labelKey: 'cmd.log.toFormatArg', options } },
  }
}

/**
 * Saves tables as one wide CSV file.
 *
 * @returns the command, to be registered as a pair
 */
function widePair(): Command<FlightContext> {
  return {
    ...toolCommand('log.wide', [opened], async (ctx, args) => {
      const tables = String(args.tables ?? WIDE).split(/[\s,;]+/u)

      return saved(ctx, `${baseName(ctx)}-dashware.csv`, await ctx.tools.logs.export({ to: 'wide', tables }))
    }),
    args: { tables: { type: 'string', labelKey: 'cmd.log.tablesArg', optional: true } },
  }
}

/**
 * Saves the files inside a log in a folder.
 *
 * @param ctx the context
 * @returns how it went
 */
async function saveInside(ctx: FlightContext): Promise<ControlOutcome> {
  const file = await ctx.files.openBytes('.bin,.BIN')
  if (file === null) {
    return { ok: true }
  }
  const inside = await ctx.tools.logs.inside(file.data)
  const files = inside.map(one => new File([Uint8Array.from(one.data)], one.name))

  return files.length === 0
    ? { ok: false, reasonKey: 'logs.reason.noFiles' }
    : intoFolder(ctx, files, (name, data) => Promise.resolve({ ok: true, data, path: name }))
}

/**
 * The commands of logs that are not opened.
 *
 * @returns the commands
 */
function manyCommands(): Command<FlightContext>[] {
  return [
    toolCommand('log.sort', [], async ctx => (
      intoFolder(ctx, await ctx.files.openMany(LOG_FILES), async (name, data) => ({
        ok: true, data, path: `${await ctx.tools.logs.folderOf(name, data) ?? 'Other'}/${name}`,
      })))),
    toolCommand('log.inside', [], saveInside),
  ]
}

/**
 * The commands of the logs.
 *
 * @returns the commands, and those to be registered as pairs
 */
export function logCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  const plot: Command<FlightContext> = {
    ...toolCommand('log.plot', [opened], (ctx, args) => ctx.tools.logs.plot(String(args.expression))), args: EXPRESSION_ARGS,
    isEnabled: ctx => allOf(ctx, [opened]),
  }

  return {
    commands: [...hereCommands(), ...savingCommands(), ...manyCommands(), ...graphCommands(), ...thereCommands()],
    pairs: [plot, convertPair(), widePair()],
  }
}
