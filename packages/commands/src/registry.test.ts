import { expect, it } from 'vitest'
import { type Args, type Command, type Confirmation, ENABLED, disabled } from './command'
import { CommandRegistry, type TraceEntry } from './registry'

/** What the tests' commands see. */
interface Ctx {
  armed: boolean
  log: string[]
}

/** The questions the user is asked, and the answers given. */
interface Answers {
  confirm: boolean
  ask: Args | null
  asked: string[]
}

/**
 * A registry over a context, answering questions as told.
 *
 * @param ctx the context
 * @param answers the answers
 * @returns the registry
 */
function registryOf(ctx: Ctx, answers: Answers): CommandRegistry<Ctx> {
  return new CommandRegistry<Ctx>({
    context: () => ctx,
    confirm: (q: Confirmation) => {
      answers.asked.push(`confirm ${q.titleKey}`)

      return Promise.resolve(answers.confirm)
    },
    ask: (command, prefill) => {
      answers.asked.push(`ask ${command.id} ${JSON.stringify(prefill)}`)

      return Promise.resolve(answers.ask)
    },
  })
}

const altitude: Command<Ctx> = {
  id: 'vehicle.change-altitude',
  labelKey: 'Change altitude',
  groupKey: 'Vehicle',
  args: { alt: { type: 'number', labelKey: 'Altitude', unit: 'm', min: 0, max: 120 } },
  dangerous: true,
  isEnabled: ctx => (ctx.armed ? ENABLED : disabled('vehicle.notArmed')),
  confirmation: (_ctx, args) => ({ titleKey: 'Change altitude', bodyKey: 'to', params: args }),
  run: (ctx, args) => {
    ctx.log.push(`alt ${String(args.alt)}`)

    return args.alt
  },
}

/**
 * A context and answers to start a test with.
 *
 * @returns them
 */
function fresh(): { ctx: Ctx, answers: Answers } {
  return { ctx: { armed: true, log: [] }, answers: { confirm: true, ask: null, asked: [] } }
}

it('runs a command with valid arguments after its confirmation, and traces it', async () => {
  const { ctx, answers } = fresh()
  const registry = registryOf(ctx, answers)
  registry.register(altitude)
  const trace: TraceEntry[] = []
  registry.trace(entry => trace.push(entry))
  expect(await registry.invoke('vehicle.change-altitude', { alt: 50 })).toEqual({ status: 'done', value: 50 })
  expect(answers.asked).toEqual(['confirm Change altitude'])
  expect(ctx.log).toEqual(['alt 50'])
  expect(trace.map(t => `${t.id} ${t.result.status}`)).toEqual(['vehicle.change-altitude done'])
})

it('refuses invalid arguments, unknown commands and commands that may not run', async () => {
  const { ctx, answers } = fresh()
  const registry = registryOf(ctx, answers)
  registry.register(altitude)
  expect(await registry.invoke('vehicle.change-altitude', { alt: 500 }))
    .toEqual({ status: 'invalid', errors: ['alt: out of range'] })
  expect(await registry.invoke('vehicle.change-altitude', { height: 5 }))
    .toEqual({ status: 'invalid', errors: ['alt: missing', 'height: not an argument of this command'] })
  expect(await registry.invoke('nope')).toEqual({ status: 'unknown' })
  ctx.armed = false
  expect(await registry.invoke('vehicle.change-altitude', { alt: 5 }))
    .toEqual({ status: 'disabled', reasonKey: 'vehicle.notArmed' })
  expect(ctx.log).toEqual([])
})

it('checks again after the confirmation, and stops when the user says no', async () => {
  const { ctx, answers } = fresh()
  const registry = registryOf(ctx, answers)
  registry.register(altitude)
  answers.confirm = false
  expect(await registry.invoke('vehicle.change-altitude', { alt: 5 })).toEqual({ status: 'cancelled' })
  answers.confirm = true
  const disarming = registryOf(ctx, { ...answers, confirm: true })
  disarming.register({
    ...altitude, confirmation: () => {
      ctx.armed = false

      return { titleKey: 'x', bodyKey: 'y' }
    },
  })
  expect((await disarming.invoke('vehicle.change-altitude', { alt: 5 })).status).toBe('disabled')
})

it('makes a failure a result', async () => {
  const { ctx, answers } = fresh()
  const registry = registryOf(ctx, answers)
  registry.register({
    ...altitude, id: 'boom', dangerous: false, confirmation: () => null, run: () => {
      throw new Error('boom')
    },
  })
  const result = await registry.invoke('boom', { alt: 1 })
  expect(result.status).toBe('failed')
})

it('pairs a command with its asking command, which confirms once and prefills the last values', async () => {
  const { ctx, answers } = fresh()
  const registry = registryOf(ctx, answers)
  registry.registerPair(altitude)
  expect(registry.get('vehicle.change-altitude')?.listed).toBe(false)
  expect(registry.get('vehicle.change-altitude.ask')?.listed).toBe(true)
  answers.ask = { alt: 30 }
  const result = await registry.invoke('vehicle.change-altitude.ask')
  expect(result).toEqual({ status: 'done', value: { status: 'done', value: 30 } })
  expect(answers.asked).toEqual(['ask vehicle.change-altitude {}'])
  answers.ask = null
  expect(await registry.invoke('vehicle.change-altitude.ask')).toEqual({ status: 'done', value: null })
  expect(answers.asked[1]).toBe('ask vehicle.change-altitude {"alt":30}')
  expect(ctx.log).toEqual(['alt 30'])
})

it('refuses an id that is registered already', () => {
  const { ctx, answers } = fresh()
  const registry = registryOf(ctx, answers)
  const off = registry.register(altitude)
  expect(() => registry.register(altitude)).toThrow(/already registered/u)
  off()
  expect(registry.get(altitude.id)).toBeUndefined()
})
