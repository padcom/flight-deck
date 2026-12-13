// The wizard's commands: go to a step, take the values it proposes (as drafts: the Write command writes them), say it is done and
// go to the next, and start over.
import { type Args, type ArgsSchema, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type Kind, PARTS_PAGE, type Step, kindOf, kindOfStep, phasesFor, stepById, vehicleIs } from '../wizard/steps'
import { proposals } from '../wizard/values'
import { type FlightContext, linked } from './context'

/** The group of the wizard's commands. */
const GROUP = 'cmd.nav.wizard'

/** The argument that says which step. */
const STEP: ArgsSchema = { step: { type: 'string', labelKey: 'wizard.title' } }

/** Goes to a step. */
const GO: Command<FlightContext> = {
  id: 'wizard.step', labelKey: 'cmd.wizard.step', groupKey: GROUP, weight: 20, listed: false, args: STEP,
  isEnabled: () => ENABLED,
  run: (ctx, args) => ctx.go('wizard', String(args.step)),
}

/**
 * Makes drafts of the values a step proposes.
 *
 * @param ctx the context
 * @param args the step, and the parameters chosen
 */
function use(ctx: FlightContext, args: Args): void {
  const step = stepById(String(args.step))
  const names = String(args.names).split(',')
  const read = (name: string): number | undefined => ctx.params.values.value.get(name)?.value
  const all = step === undefined ? [] : proposals(step, ctx.wizard.parts.value, read)

  for (const { name, value } of all.filter(one => names.includes(one.name) && one.current !== undefined)) {
    ctx.params.draft(name, value)
  }
}

/** Takes the values. */
const USE: Command<FlightContext> = {
  id: 'wizard.use', labelKey: 'cmd.wizard.use', groupKey: GROUP, weight: 20, listed: false,
  args: { ...STEP, names: { type: 'string', labelKey: 'wizard.parameter' } },
  isEnabled: linked,
  run: use,
}

/**
 * Makes drafts of the values an assistant of a step worked out ("NAME=value,…"), of the parameters the vehicle has.
 *
 * @param ctx the context
 * @param args the values
 */
function draftAll(ctx: FlightContext, args: Args): void {
  const pairs = String(args.values).split(',').map(pair => pair.split('='))
    .map(([name = '', value]) => ({ name, value: Number(value) }))

  for (const { name, value } of pairs.filter(one => ctx.params.has(one.name) && Number.isFinite(one.value))) {
    ctx.params.draft(name, value)
  }
}

/** Takes the values an assistant worked out. */
const DRAFT: Command<FlightContext> = {
  id: 'wizard.servos', labelKey: 'cmd.wizard.servos', groupKey: GROUP, weight: 20, listed: false,
  args: { values: { type: 'string', labelKey: 'wizard.parameter' } },
  isEnabled: linked,
  run: draftAll,
}

/**
 * The connected vehicle's MAV_TYPE.
 *
 * @param ctx the context
 * @returns it; null: none is heard
 */
const typeOf = (ctx: FlightContext): number | null => ctx.vehicle.state.value.heartbeat?.type ?? null

/**
 * The kind of vehicle a step is of; for the first page, that of the vehicle connected, or chosen.
 *
 * @param ctx the context
 * @param step the step
 * @returns the kind
 */
function kindFor(ctx: FlightContext, step: string): Kind {
  return kindOfStep(step) ?? kindOf(typeOf(ctx), ctx.wizard.parts.value.vehicle) ?? 'copter'
}

/**
 * The steps of a step's kind, as the vehicle has them (a QuadPlane's only for one).
 *
 * @param ctx the context
 * @param step the step
 * @returns them, in order
 */
function stepsFor(ctx: FlightContext, step: string): Step[] {
  const is = vehicleIs(ctx.params.values.value.get('Q_ENABLE')?.value, ctx.wizard.parts.value.vtol)

  return phasesFor(kindFor(ctx, step), is).flatMap(phase => phase.steps)
}

/**
 * Says a step is done, and goes to the next.
 *
 * @param ctx the context
 * @param args the step
 * @returns once it is there
 */
async function next(ctx: FlightContext, args: Args): Promise<void> {
  const step = String(args.step)
  const { done } = ctx.wizard
  const steps = stepsFor(ctx, step)
  const at = steps.findIndex(one => one.id === step)
  done.value = [...new Set([...done.value, ...at < 0 ? [] : [step]])]
  await ctx.go('wizard', steps[at + 1]?.id ?? PARTS_PAGE)
}

/** The next step. */
const NEXT: Command<FlightContext> = {
  id: 'wizard.next', labelKey: 'cmd.wizard.next', groupKey: GROUP, weight: 20, listed: false, args: STEP,
  isEnabled: () => ENABLED,
  run: next,
}

/** Starts over. */
const RESET: Command<FlightContext> = {
  id: 'wizard.reset', labelKey: 'cmd.wizard.reset', groupKey: GROUP, weight: 10,
  confirmation: () => ({ titleKey: 'cmd.wizard.reset', bodyKey: 'wizard.resetBody' }),
  isEnabled: ctx => (ctx.wizard.done.value.length > 0 ? ENABLED : disabled('wizard.noneDone')),
  run: async ctx => {
    ctx.wizard.done.value = []
    await ctx.go('wizard', PARTS_PAGE)
  },
}

/**
 * The wizard's commands.
 *
 * @returns the commands
 */
export const wizardCommands = (): Command<FlightContext>[] => [GO, USE, DRAFT, NEXT, RESET]
