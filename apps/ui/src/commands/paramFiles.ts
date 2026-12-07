// The parameter files (Mission Planner's Save, Load, Compare of the Full Parameter List): save the vehicle's parameters as a
// parameter file (`.param`, MAVProxy's `.parm`, QGroundControl's `.params`) or a snapshot, load a file to review what it would
// change, compare with a file or with the firmware's defaults. A file goes out as a download and comes in from a file input
// (files.ts); a loaded file or a comparison opens on the Full Parameter List, where the ticked changes become drafts.
import { type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import {
  EXTENSIONS, PARAM_FILE_FORMATS, type ParamFileFormat, formatParamFile, listParams, parseParamFile, saveSnapshot,
} from '@flight-deck/param-metadata'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { listEntries, typeNumber } from '../backend/params'
import { FULL_LIST_PAGE, type Review } from '../config/paramList'
import { vehicleInfoOf } from '../config/vehicleInfo'
import { type FlightContext, allOf, linked, report } from './context'

/** The group of the parameters' commands. */
const GROUP = 'cmd.group.params'

/** What a file can be saved as: a parameter file's format, or a snapshot. */
export type SaveFormat = ParamFileFormat | 'snapshot'

/** The files offered when one is opened: the parameter files and snapshots. */
export const OPEN_ACCEPT = '.param,.parm,.params,.json,.txt'

/** The argument of `params.save`. */
const FORMAT_ARGS = {
  format: {
    type: 'enum',
    labelKey: 'cmd.params.formatArg',
    options: [...PARAM_FILE_FORMATS, 'snapshot'].map(format => ({ value: format, labelKey: `params.format.${format}` })),
    optional: true,
  },
} as const

/**
 * Whether the vehicle's parameters are known.
 *
 * @param ctx the context
 * @returns the availability
 */
function haveParams(ctx: FlightContext): Availability {
  return ctx.params.values.value.size > 0 ? ENABLED : disabled('params.reason.noParams')
}

/**
 * Whether the firmware's defaults are known.
 *
 * @param ctx the context
 * @returns the availability
 */
function haveDefaults(ctx: FlightContext): Availability {
  return ctx.params.defaults.value === null ? disabled('params.reason.noDefaults') : ENABLED
}

/**
 * A file of the vehicle's parameters: its name (the date, and the format's extension) and its text.
 *
 * @param ctx the context
 * @param format the format
 * @param now when it is saved
 * @returns the name and the text
 */
export function fileOf(ctx: FlightContext, format: SaveFormat, now = new Date()): { name: string, text: string } {
  const list = listParams(listEntries(ctx.params.values.value))
  const vehicle = vehicleInfoOf(ctx.vehicle.link.value, ctx.vehicle.state.value)
  const name = `parameters-${now.toISOString().slice(0, 10)}`
  if (format === 'snapshot') {
    return { name: `${name}.json`, text: saveSnapshot(list, vehicle, now) }
  }

  return { name: `${name}${EXTENSIONS[format]}`, text: formatParamFile(list, format, { ...(vehicle && { vehicle }), now }) }
}

/**
 * Opens a review on the Full Parameter List.
 *
 * @param ctx the context
 * @param file the file under review
 * @returns the review
 */
async function review(ctx: FlightContext, file: Review): Promise<Review> {
  ctx.paramList.review.value = file
  await ctx.go('config', FULL_LIST_PAGE)

  return file
}

/**
 * Asks for a file and opens it for review.
 *
 * @param ctx the context
 * @param as what it is for
 * @returns the review, or null when no file was chosen
 */
async function openFile(ctx: FlightContext, as: 'load' | 'compare'): Promise<Review | null> {
  const text = await ctx.files.open(OPEN_ACCEPT)
  if (text === null) {
    return null
  }

  return review(ctx, as === 'load' ? { kind: 'load', text } : { kind: 'compare', other: { kind: 'file', text } })
}

/** What the dialog of the frames' files offers. */
export const FRAME_CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'params.frame': async ctx => {
    const names = await ctx.params.frames()

    return { file: names.map(value => ({ value, label: value.replace(/\.param$/u, '') })) }
  },
}

/**
 * Opens a parameter file without a vehicle, to be changed and saved.
 *
 * @param ctx the context
 * @returns null: nothing to review
 */
async function editFile(ctx: FlightContext): Promise<null> {
  const { entries } = parseParamFile(await ctx.files.open('.param,.parm,.params,.txt') ?? '')

  if (entries.length > 0) {
    ctx.params.openFile(entries.map(({ id, value, type }) => ({ name: id, value, type: typeNumber(type) })))
    await ctx.go('config', FULL_LIST_PAGE)
  }

  return null
}

/**
 * The command that takes a ready-made frame's parameters, to be reviewed as a file's.
 *
 * @returns the command, to be registered as a pair
 */
export function framePair(): Command<FlightContext> {
  return {
    id: 'params.frame', labelKey: 'cmd.params.frame', groupKey: GROUP, weight: 30,
    args: { file: { type: 'string', labelKey: 'cmd.params.frameArg' } },
    isEnabled: ctx => allOf(ctx, [linked, haveParams]),
    run: async (ctx, args) => {
      const text = await ctx.params.frame(String(args.file))
      if (text === null) {
        report(ctx, { ok: false, reasonKey: 'params.reason.noFrame' })
      } else {
        await review(ctx, { kind: 'load', text })
      }
    },
  }
}

/**
 * The commands of the parameter files.
 *
 * @returns the commands
 */
export function paramFileCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'params.save', labelKey: 'cmd.params.save', groupKey: GROUP, icon: 'save', weight: 50, args: FORMAT_ARGS,
      isEnabled: haveParams,
      run: (ctx, args) => {
        const file = fileOf(ctx, (args.format ?? 'param') as SaveFormat)
        ctx.files.save(file.name, file.text)

        return file.name
      },
    },
    {
      id: 'params.load', labelKey: 'cmd.params.load', groupKey: GROUP, icon: 'upload', weight: 50,
      isEnabled: ctx => (ctx.vehicle.link.value.kind === 'disconnected' ? ENABLED : allOf(ctx, [linked, haveParams])),
      run: ctx => (ctx.vehicle.link.value.kind === 'disconnected' ? editFile(ctx) : openFile(ctx, 'load')),
    },
    {
      id: 'params.compare', labelKey: 'cmd.params.compare', groupKey: GROUP, weight: 40,
      isEnabled: haveParams,
      run: ctx => openFile(ctx, 'compare'),
    },
    {
      id: 'params.compareDefaults', labelKey: 'cmd.params.compareDefaults', groupKey: GROUP, weight: 40,
      isEnabled: ctx => allOf(ctx, [haveParams, haveDefaults]),
      run: ctx => review(ctx, { kind: 'compare', other: { kind: 'defaults', defaults: ctx.params.defaults.value ?? new Map() } }),
    },
  ]
}
