// The commands of Setup's smaller tools: the RTK corrections, the compass/motor calibration (which arms the motors: held to
// confirm), the terminal and the Bluetooth module.
import type { ControlOutcome } from '@flight-deck/contract'
import { type Args, type ArgsSchema, type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { SavedBase } from '../backend/rtkBases'
import { canText, canTyped } from '../backend/can'
import { type RtkStore, rtkSource } from '../backend/toolStores'
import { calibrating } from './calibration'
import { type Check, type FlightContext, allOf, isArmed, linked, report } from './context'

/**
 * A check of a condition.
 *
 * @param holds whether it holds
 * @param reasonKey why not
 * @returns the check
 */
export function given(holds: (ctx: FlightContext) => boolean, reasonKey: string): Check {
  return ctx => (holds(ctx) ? ENABLED : disabled(reasonKey))
}

/**
 * A command of a tool.
 *
 * @param id its id
 * @param checks its preconditions
 * @param run what it asks of the backend; a refusal is told to the user
 * @returns the command (labelled `cmd.<id>`, its button `cmd.<id>Button`)
 */
export function toolCommand(
  id: string,
  checks: readonly Check[],
  run: (ctx: FlightContext, args: Args) => Promise<ControlOutcome>,
): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, buttonLabelKey: `cmd.${id}Button`, groupKey: 'cmd.group.tools', weight: 20,
    isEnabled: ctx => allOf(ctx, checks), run: async (ctx, args) => report(ctx, await run(ctx, args)),
  }
}

/**
 * A command that is asked first.
 *
 * @param command the command
 * @param hold whether it is held to confirm
 * @returns the command
 */
export function asked(command: Command<FlightContext>, hold: boolean): Command<FlightContext> {
  const { id } = command

  return {
    ...command, dangerous: true, confirmation: () => ({ titleKey: `cmd.${id}Title`, bodyKey: `cmd.${id}Body`, hold }),
  }
}

/** The phases in which the RTK corrections run. */
const SENDING = new Set(['opening', 'on'])

/**
 * A command of a saved base.
 *
 * @param id its id
 * @param checks its preconditions, but that there is the base
 * @param run what it does with the base
 * @returns the command
 */
function savedBaseCommand(
  id: string, checks: readonly Check[], run: (rtk: RtkStore, base: SavedBase) => void,
): Command<FlightContext> {
  const baseAt = ({ tools }: FlightContext, args: Args): SavedBase | undefined => tools.rtk.bases.value[Number(args.index)]

  return {
    id, labelKey: `cmd.${id}`, buttonLabelKey: `cmd.${id}Button`, groupKey: 'cmd.group.tools', listed: false,
    args: { index: { type: 'number', labelKey: 'cmd.rtk.indexArg', integer: true, min: 0 } },
    isEnabled: (ctx, args) => (baseAt(ctx, args) === undefined ? disabled('rtk.reason.noSaved') : allOf(ctx, checks)),
    run: (ctx, args) => run(ctx.tools.rtk, baseAt(ctx, args)!),
  }
}

/**
 * The commands of the saved bases.
 *
 * @param idle checks that no corrections are sent
 * @returns the commands
 */
function baseCommands(idle: Check): Command<FlightContext>[] {
  const known = given(ctx => ctx.tools.rtk.state.value.base !== undefined, 'rtk.reason.noPlace')
  const named = given(ctx => ctx.tools.rtk.baseName.value.trim() !== '', 'rtk.reason.noName')

  return [
    {
      id: 'rtk.baseSave', labelKey: 'cmd.rtk.baseSave', buttonLabelKey: 'cmd.rtk.baseSaveButton', groupKey: 'cmd.group.tools',
      isEnabled: ctx => allOf(ctx, [known, named]),
      run: ({ tools: { rtk } }) => {
        rtk.bases.value = [...rtk.bases.value, { name: rtk.baseName.value.trim(), ...rtk.state.value.base! }]
        rtk.baseName.value = ''
      },
    },
    savedBaseCommand('rtk.baseUse', [idle], (rtk, { lat, lon, alt }) => {
      rtk.form.value = { ...rtk.form.value, kind: 'serial', base: 'fixed', lat, lon, alt }
    }),
    asked(savedBaseCommand('rtk.baseRemove', [], (rtk, base) => {
      rtk.bases.value = rtk.bases.value.filter(one => one !== base)
    }), false),
  ]
}

/** The phases in which the motors may be turning. */
const TURNING = new Set(['starting', 'running', 'stopping'])

/**
 * Whether the compass/motor calibration may have the motors turning.
 *
 * @param ctx the context
 * @returns true when it may
 */
const turning = (ctx: FlightContext): boolean => TURNING.has(ctx.tools.mot.state.value.phase)

/**
 * The commands of the RTK corrections.
 *
 * @returns the commands
 */
function rtkCommands(): Command<FlightContext>[] {
  const sending = (ctx: FlightContext): boolean => SENDING.has(ctx.tools.rtk.state.value.phase)

  return [
    toolCommand('rtk.start', [
      given(ctx => !sending(ctx), 'rtk.reason.running'),
      given(ctx => rtkSource(ctx.tools.rtk.form.value) !== null, 'rtk.reason.missing'),
    ], ctx => ctx.tools.rtk.start()),
    toolCommand('rtk.stop', [given(sending, 'rtk.reason.notRunning')], ctx => ctx.tools.rtk.stop()),
    toolCommand('rtk.save', [given(ctx => ctx.tools.rtk.state.value.bytes > 0, 'rtk.reason.nothing')], async ctx => {
      const when = new Date().toISOString().slice(0, 19).replaceAll(':', '-')
      ctx.files.saveBytes(`base-${when}.rtcm3`, await ctx.tools.rtk.recorded())

      return { ok: true }
    }),
    ...baseCommands(given(ctx => !sending(ctx), 'rtk.reason.running')),
  ]
}

/**
 * The commands of the compass/motor calibration.
 *
 * @returns the commands
 */
function compassMotCommands(): Command<FlightContext>[] {
  const idle = given(ctx => !turning(ctx) && !calibrating(ctx), 'cal.reason.busy')
  const disarmed = given(ctx => !isArmed(ctx), 'cal.reason.armed')

  return [
    asked(toolCommand('cal.compassmot.start', [linked, disarmed, idle], ctx => ctx.tools.mot.start()), true),
    toolCommand('cal.compassmot.stop', [given(turning, 'cal.reason.notRunning')], ctx => ctx.tools.mot.stop()),
  ]
}

/**
 * The commands of the terminal and the Bluetooth module.
 *
 * @returns the commands
 */
function portCommands(): Command<FlightContext>[] {
  const open = (ctx: FlightContext): boolean => ctx.tools.terminal.state.value.path !== null
  const idle = given(ctx => !ctx.tools.bluetooth.busy.value, 'bluetooth.busy')
  const chosen = given(ctx => ctx.tools.bluetooth.setup.value.path !== '', 'ports.reason.none')
  const isOpen = given(open, 'terminal.reason.closed')

  return [
    toolCommand('terminal.open', [
      given(ctx => !open(ctx), 'ports.reason.inUse'),
      given(ctx => ctx.tools.terminal.port.value.path !== '', 'ports.reason.none'),
    ], ctx => ctx.tools.terminal.open()),
    toolCommand('terminal.close', [isOpen], ctx => ctx.tools.terminal.close()),
    {
      id: 'terminal.clear', labelKey: 'cmd.terminal.clear', groupKey: 'cmd.group.tools', isEnabled: () => ENABLED,
      run: ctx => ctx.tools.terminal.clear(),
    },
    {
      ...toolCommand('terminal.send', [isOpen], (ctx, args) => ctx.tools.terminal.send(String(args.line ?? ''))),
      args: { line: { type: 'string', labelKey: 'terminal.line', optional: true } },
    },
    toolCommand('bluetooth.setup', [idle, chosen], async ctx => {
      const outcome = await ctx.tools.bluetooth.save()
      if (outcome.ok) {
        ctx.toasts.push({ id: 'bluetooth-done', severity: 'success', text: ctx.say('bluetooth.done') })
      }

      return outcome
    }),
  ]
}

/**
 * The commands of the antenna tracker.
 *
 * @returns the commands
 */
function trackerCommands(): Command<FlightContext>[] {
  const following = (ctx: FlightContext): boolean => ctx.tools.tracker.state.value.on

  return [
    toolCommand('tracker.start', [
      given(ctx => !following(ctx), 'tracker.reason.running'),
      given(ctx => ctx.tools.tracker.setup.value.path !== '', 'ports.reason.none'),
    ], ctx => ctx.tools.tracker.start()),
    toolCommand('tracker.find', [
      given(following, 'tracker.reason.off'),
      given(ctx => ctx.tools.tracker.state.value.finding !== true, 'tracker.reason.finding'),
    ], ctx => ctx.tools.tracker.find()),
    toolCommand('tracker.stop', [given(following, 'tracker.reason.off')], ctx => ctx.tools.tracker.stop()),
    {
      ...toolCommand('tracker.trim', [given(following, 'tracker.reason.off')], (ctx, args) => (
        ctx.tools.tracker.trim(args.axis === 'tilt' ? 'tilt' : 'pan', Number(args.degrees))
      )),
      listed: false,
      args: {
        axis: { type: 'string', labelKey: 'cmd.tracker.axisArg' },
        degrees: { type: 'number', labelKey: 'cmd.tracker.degreesArg' },
      },
    },
  ]
}

/**
 * The commands of the antenna tracker and the WiFi bridge.
 *
 * @returns the commands
 */
function vehicleToolCommands(): Command<FlightContext>[] {
  const free = given(ctx => !ctx.tools.esp.busy.value, 'esp.reason.busy')
  const disarmed = given(ctx => !isArmed(ctx), 'esp.reason.armed')
  const read = given(ctx => ctx.tools.esp.settings.value !== null, 'esp.reason.notRead')

  return [
    ...trackerCommands(),
    asked(toolCommand('esp.reset', [linked, free, read, disarmed], async ctx => {
      const outcome = await ctx.tools.esp.reset()

      return outcome.ok ? ctx.tools.esp.load() : outcome
    }), false),
    toolCommand('esp.load', [linked, free], ctx => ctx.tools.esp.load()),
    asked(toolCommand('esp.save', [linked, free, read, disarmed], ctx => ctx.tools.esp.save()), false),
  ]
}

/** The phases in which a CubeID is updated. */
const UPDATING = new Set(['download', 'wait', 'write'])

/**
 * The commands of the devices and the scripts.
 *
 * @returns the commands
 */
function deviceCommands(): Command<FlightContext>[] {
  const updating = (ctx: FlightContext): boolean => UPDATING.has(ctx.tools.cubeid.state.value.phase)
  const showing = (ctx: FlightContext): boolean => ctx.tools.flow.on.value
  const ported = (tool: 'cubeid' | 'flow'): Check => given(ctx => ctx.tools[tool].port.value.path !== '', 'ports.reason.none')
  const disarmed = given(ctx => !isArmed(ctx), 'scripting.reason.armed')
  const idle = given(ctx => !showing(ctx), 'flow.reason.running')
  const free = given(ctx => !updating(ctx), 'cubeid.reason.running')

  return [
    asked(toolCommand('cubeid.start', [free, ported('cubeid')], ctx => ctx.tools.cubeid.start()), true),
    toolCommand('cubeid.stop', [given(updating, 'cubeid.reason.off')], ctx => ctx.tools.cubeid.stop()),
    toolCommand('flow.start', [idle, ported('flow')], ctx => ctx.tools.flow.start()),
    toolCommand('flow.stop', [given(showing, 'flow.reason.off')], ctx => ctx.tools.flow.stop()),
    asked(toolCommand('scripting.restart', [linked, disarmed], ctx => ctx.tools.stopScripts(true)), false),
    asked(toolCommand('scripting.stop', [linked, disarmed], ctx => ctx.tools.stopScripts(false)), false),
  ]
}

/**
 * Says when a node's firmware was replaced.
 *
 * @param ctx the context
 * @param outcome how it went
 * @returns the same
 */
function told(ctx: FlightContext, outcome: ControlOutcome): ControlOutcome {
  if (outcome.ok) {
    ctx.toasts.push({ id: 'can-updated', severity: 'success', text: ctx.say('can.updated') })
  }

  return outcome
}

/**
 * Asks for a firmware, and gives it to the DroneCAN node chosen.
 *
 * @param ctx the context
 * @returns how it went
 */
async function replaceFirmware(ctx: FlightContext): Promise<ControlOutcome> {
  const file = await ctx.files.openBytes('.bin')

  return file === null ? { ok: true } : told(ctx, await ctx.tools.can.update(file.data))
}

/**
 * The commands of the files of a node's parameters.
 *
 * @param chosen that a node is chosen, and can be talked to
 * @returns the commands
 */
function canFiles(chosen: readonly Check[]): Command<FlightContext>[] {
  const read = given(ctx => ctx.tools.can.params.value !== null, 'can.reason.notRead')

  return [
    toolCommand('can.fileSave', [...chosen, read], ({ files, tools: { can } }) => {
      files.save(`node-${can.node.value}.param`, canText(can.params.value!, can.typed.value))

      return Promise.resolve({ ok: true })
    }),
    toolCommand('can.fileLoad', [...chosen, read], async ({ files, tools: { can } }) => {
      canTyped(await files.open('.param,.txt') ?? '', can.params.value!).forEach(([name, value]) => can.type(name, value))

      return { ok: true }
    }),
  ]
}

/**
 * The commands of the DroneCAN nodes.
 *
 * @returns the commands
 */
function canCommands(): Command<FlightContext>[] {
  const following = given(ctx => ctx.tools.can.on.value !== null, 'can.reason.off')
  const disarmed = given(ctx => !isArmed(ctx), 'can.reason.armed')
  const reached: Check = ctx => (ctx.tools.can.via.value === 'vehicle' ? linked(ctx) : ENABLED)
  const chosen = [
    given(ctx => ctx.tools.can.node.value !== null, 'can.reason.node'),
    given(ctx => !ctx.tools.can.busy.value, 'can.reason.busy'),
  ]
  const differs = given(ctx => ctx.tools.can.changed.value.length > 0, 'can.reason.same')

  return [
    toolCommand('can.start', [reached, disarmed], ctx => ctx.tools.can.start()),
    toolCommand('can.share', [given(ctx => ctx.tools.can.on.value !== null, 'can.reason.off')], ctx => ctx.tools.can.share()),
    ...canFiles(chosen),
    toolCommand('can.look', [], ctx => ctx.tools.can.look(!ctx.tools.can.looking.value)),
    asked(toolCommand('can.updateOnline', [...chosen, disarmed], async ctx => (
      told(ctx, await ctx.tools.can.updateOnline())
    )), true),
    toolCommand('can.stop', [following], ctx => ctx.tools.can.stop()),
    toolCommand('can.read', chosen, ctx => ctx.tools.can.read()),
    asked(toolCommand('can.write', [...chosen, disarmed, differs], ctx => ctx.tools.can.write()), false),
    asked(toolCommand('can.restart', [...chosen, disarmed], ctx => ctx.tools.can.restart()), false),
    asked(toolCommand('can.update', [...chosen, disarmed], replaceFirmware), true),
  ]
}

/** A number of a row of the OSD's. */
const SLOT_NUMBERS = ['screen', 'index', 'type', 'min', 'max', 'increment'] as const

/**
 * The commands of the OSD's screens of parameters.
 *
 * @returns the commands
 */
function osdCommands(): Command<FlightContext>[] {
  const free = given(ctx => !ctx.tools.osd.busy.value, 'osd.reason.busy')
  const number = (name: string): ArgsSchema => ({ [name]: { type: 'number', labelKey: `cmd.osd.${name}Arg` } })
  const numbers = Object.assign({}, ...SLOT_NUMBERS.map(number)) as ArgsSchema

  return [
    {
      ...toolCommand('osd.read', [linked, free], (ctx, args) => ctx.tools.osd.read(Number(args.screen))),
      listed: false, args: number('screen'),
    },
    {
      ...toolCommand('osd.set', [linked, free], (ctx, args) => {
        const [screen, index, type, min, max, increment] = SLOT_NUMBERS.map(name => Number(args[name]))

        return ctx.tools.osd.set(screen!, {
          index: index!, name: String(args.name), type: type!, min: min!, max: max!, increment: increment!,
        })
      }),
      listed: false, args: { ...numbers, name: { type: 'string', labelKey: 'cmd.osd.nameArg' } },
    },
  ]
}

/**
 * The commands of the tools.
 *
 * @returns the commands
 */
export function toolCommands(): Command<FlightContext>[] {
  return [
    ...rtkCommands(),
    ...compassMotCommands(),
    ...portCommands(),
    ...vehicleToolCommands(),
    ...deviceCommands(),
    ...canCommands(),
    ...osdCommands(),
  ]
}
