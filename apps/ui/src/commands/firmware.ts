// The commands of Install Firmware: asking ArduPilot's server what there is, choosing a file instead, writing the firmware that
// is chosen (dangerous: held to confirm) and stopping before anything is erased.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type Check, type FlightContext, allOf, isArmed, report } from './context'

/** The phases that can still be stopped. */
const STOPPABLE = new Set(['download', 'reboot', 'wait'])

/**
 * A check of a condition.
 *
 * @param holds whether it holds
 * @param reasonKey why not
 * @returns the check
 */
function given(holds: (ctx: FlightContext) => boolean, reasonKey: string): Check {
  return ctx => (holds(ctx) ? ENABLED : disabled(reasonKey))
}

const disarmed = given(ctx => !isArmed(ctx), 'firmware.reason.armed')
const resting = given(ctx => !ctx.firmware.busy(), 'firmware.reason.busy')
const running = given(ctx => ctx.firmware.busy(), 'firmware.reason.notRunning')
const stoppable = given(ctx => STOPPABLE.has(ctx.firmware.state.value.phase), 'firmware.reason.tooLate')
const notAsking = given(ctx => !ctx.firmware.loading.value, 'firmware.loading')
const filed = given(ctx => ctx.firmware.chosen.value.file !== null, 'firmware.reason.noFile')
const chosen = given(ctx => {
  const { file, url } = ctx.firmware.chosen.value

  return file !== null || url !== ''
}, 'firmware.reason.notChosen')

/**
 * What a firmware file says it is for.
 *
 * @param text the file
 * @returns its words, or none
 */
function summaryOf(text: string): string {
  try {
    const { summary } = Object(JSON.parse(text)) as { summary?: unknown }

    return typeof summary === 'string' ? summary : ''
  } catch {
    return ''
  }
}

/**
 * Asks for a firmware file and chooses it.
 *
 * @param ctx the context
 */
async function chooseFile(ctx: FlightContext): Promise<void> {
  const text = await ctx.files.open('.apj,.px4')

  if (text !== null) {
    await ctx.firmware.choose({ file: { text, summary: summaryOf(text) } })
  }
}

/**
 * Puts a parameter file into the firmware file that is chosen, and saves that.
 *
 * @param ctx the context
 */
async function saveDefaults(ctx: FlightContext): Promise<void> {
  const params = await ctx.files.open('.param,.parm')
  if (params === null) {
    return
  }
  const made = await ctx.firmware.defaults(params)

  if (made.ok) {
    ctx.files.saveBytes('with-parameters.apj', made.data)
  }
  report(ctx, made.ok ? { ok: true } : made)
}

/**
 * Asks for a firmware's file and writes it to the chip in its DFU mode.
 *
 * @param ctx the context
 */
async function writeDfuFile(ctx: FlightContext): Promise<void> {
  const file = await ctx.files.openBytes('.hex,.bin,.dfu')

  if (file !== null) {
    await ctx.firmware.dfu(file.name, file.data)
  }
}

/**
 * A command of the group.
 *
 * @param id its id
 * @param checks its preconditions
 * @param run what it does
 * @returns the command (labelled `cmd.<id>`, its button `cmd.<id>Button`)
 */
function firmwareCommand(id: string, checks: readonly Check[], run: (ctx: FlightContext) => unknown): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, buttonLabelKey: `cmd.${id}Button`, groupKey: 'cmd.group.firmware', weight: 20,
    isEnabled: ctx => allOf(ctx, checks), run,
  }
}

/**
 * The commands of Install Firmware.
 *
 * @returns the commands
 */
export function firmwareCommands(): Command<FlightContext>[] {
  const run = async (ctx: FlightContext): Promise<unknown> => report(ctx, await ctx.firmware.flash(null))

  return [
    firmwareCommand('firmware.find', [resting, disarmed, notAsking], ctx => ctx.firmware.load()),
    firmwareCommand('firmware.file', [resting], chooseFile),
    {
      ...firmwareCommand('firmware.install', [resting, disarmed, chosen], run), dangerous: true,
      confirmation: () => ({ titleKey: 'cmd.firmware.installTitle', bodyKey: 'cmd.firmware.installBody', hold: true }),
    },
    {
      ...firmwareCommand('firmware.dfu', [resting], writeDfuFile), dangerous: true,
      confirmation: () => ({ titleKey: 'cmd.firmware.dfuTitle', bodyKey: 'cmd.firmware.dfuBody', hold: true }),
    },
    firmwareCommand('firmware.defaults', [resting, filed], saveDefaults),
    firmwareCommand('firmware.cancel', [running, stoppable], async ctx => report(ctx, await ctx.firmware.cancel())),
  ]
}
