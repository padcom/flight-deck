// The registry of commands, and the one way to run one: `invoke(id, args)`. It checks the arguments against the schema, the
// preconditions before and after the confirmation (the vehicle may have armed while the question was open), asks the
// confirmation of a dangerous command once, runs it, and logs every call in the trace. A failure is a result, never thrown at
// the caller.
//
// Commands that need input the user has to give come in pairs (docs/ELECTRON-UI.md): the command itself takes the
// arguments and never asks; `<id>.ask` takes none, opens a dialog made from the schema (prefilled with the values used last
// time), and its OK runs the real command through `invoke`, its OK being the confirmation.
import type { Args, Availability, Command, Confirmation, InvokeResult } from './command'
import { validateArgs } from './validate'

/** What the registry needs from the application: the context, and the two questions it may ask the user. */
export interface RegistryHost<C> {
  /** The context commands run in. */
  context(): C
  /** Asks the user to confirm; false for "no" and for Escape. */
  confirm(question: Confirmation): Promise<boolean>
  /** Opens the dialog of an asking command: the real command's arguments, prefilled; null when cancelled. */
  ask(command: Command<C>, prefill: Args): Promise<Args | null>
}

/** How `invoke` is called. */
export interface InvokeOptions {
  /** The caller has had the user confirm already (an asking command's dialog): `invoke` doesn't ask again. */
  confirmed?: boolean
}

/** One line of the trace: every `invoke`, with its arguments and result. */
export interface TraceEntry {
  /** The command's id. */
  id: string
  /** Its arguments. */
  args: Args
  /** How it ended. */
  result: InvokeResult
  /** When it was invoked (ms since 1970). */
  at: number
}

/** What an asking command doesn't take from its real command: it has no arguments, entries, keys or question of its own. */
const NOT_ASKED = new Set(['args', 'entries', 'keys', 'confirmation'])

/** The suffix of an asking command's id. */
export const ASK = '.ask'

/**
 * The result of a command that may not run.
 *
 * @param availability why it may not
 * @returns the result, or null when it may run
 */
function refusal(availability: Availability): InvokeResult | null {
  if (availability.enabled) {
    return null
  }
  const { reasonKey, reasonParams } = availability

  return reasonParams === undefined ? { status: 'disabled', reasonKey } : { status: 'disabled', reasonKey, reasonParams }
}

/** The commands the application has, and the protocol that runs them. */
export class CommandRegistry<C> {
  private readonly commands = new Map<string, Command<C>>()
  private readonly lastArgs = new Map<string, Args>()
  private readonly tracers = new Set<(entry: TraceEntry) => void>()

  /**
   * A registry.
   *
   * @param host the context and the questions
   */
  constructor(private readonly host: RegistryHost<C>) {}

  /**
   * Adds a command.
   *
   * @param command the command
   * @returns the function that takes it out again
   */
  register(command: Command<C>): () => void {
    if (this.commands.has(command.id)) {
      throw new Error(`A command with the id ${command.id} is already registered`)
    }
    this.commands.set(command.id, command)

    return () => {
      this.commands.delete(command.id)
    }
  }

  /**
   * Adds a command that needs input from the user, with its asking command (`<id>.ask`). The real command isn't listed
   * in the palette (the asking one is).
   *
   * @param command the real command
   * @returns the function that takes both out again
   */
  registerPair(command: Command<C>): () => void {
    const off = [this.register({ ...command, listed: false }), this.register(this.asking(command))]

    return () => off.forEach(f => f())
  }

  /**
   * The asking command of a command: no arguments; it opens the dialog and runs the real command with what was entered.
   *
   * @param real the real command
   * @returns the asking command
   */
  private asking(real: Command<C>): Command<C> {
    const shown = Object.fromEntries(Object.entries(real).filter(([name]) => !NOT_ASKED.has(name))) as Command<C>

    return {
      ...shown,
      id: `${real.id}${ASK}`,
      listed: real.listed ?? true,
      isEnabled: ctx => real.isEnabled(ctx, this.lastArgs.get(real.id) ?? {}),
      run: async (): Promise<unknown> => {
        const args = await this.host.ask(real, this.lastArgs.get(real.id) ?? {})

        return args === null ? null : this.invoke(real.id, args, { confirmed: true })
      },
    }
  }

  /**
   * The registered commands, in the order they were registered.
   *
   * @returns a copy of the list
   */
  list(): Command<C>[] {
    return [...this.commands.values()]
  }

  /**
   * One registered command.
   *
   * @param id its id
   * @returns the command, or undefined
   */
  get(id: string): Command<C> | undefined {
    return this.commands.get(id)
  }

  /**
   * Whether a command may run now: what buttons and menu items bound to it show.
   *
   * @param id its id
   * @param args its arguments
   * @returns whether it may, and if not why; undefined when there's no such command
   */
  availability(id: string, args: Args = {}): Availability | undefined {
    return this.get(id)?.isEnabled(this.host.context(), args)
  }

  /**
   * Calls `tracer` with every `invoke` from now on.
   *
   * @param tracer the listener
   * @returns the function that stops it
   */
  trace(tracer: (entry: TraceEntry) => void): () => void {
    this.tracers.add(tracer)

    return () => this.tracers.delete(tracer)
  }

  /**
   * Runs a command, the one way a command runs.
   *
   * @param id the command's id
   * @param args its arguments
   * @param options how it's called
   * @returns how it ended
   */
  async invoke(id: string, args: Args = {}, options: InvokeOptions = {}): Promise<InvokeResult> {
    const command = this.get(id)
    const result = command === undefined ? { status: 'unknown' as const } : await this.attempt(command, args, options)
    const entry: TraceEntry = { id, args, result, at: Date.now() }
    this.tracers.forEach(tracer => tracer(entry))

    return result
  }

  /**
   * The steps of `invoke` for a known command, with an exception made a result.
   *
   * @param command the command
   * @param args its arguments
   * @param options how it's called
   * @returns how it ended
   */
  private async attempt(command: Command<C>, args: Args, options: InvokeOptions): Promise<InvokeResult> {
    const errors = validateArgs(command.args, args)
    if (errors.length > 0) {
      return { status: 'invalid', errors }
    }
    try {
      return await this.run(command, args, options.confirmed === true)
    } catch (error) {
      return { status: 'failed', error }
    }
  }

  /**
   * Checks, confirms, checks again, runs.
   *
   * @param command the command
   * @param args its valid arguments
   * @param confirmed whether the user confirmed already
   * @returns how it ended
   */
  private async run(command: Command<C>, args: Args, confirmed: boolean): Promise<InvokeResult> {
    const before = refusal(command.isEnabled(this.host.context(), args))
    if (before !== null) {
      return before
    }
    if (await this.declined(command, args, confirmed)) {
      return { status: 'cancelled' }
    }

    return refusal(command.isEnabled(this.host.context(), args)) ?? this.execute(command, args)
  }

  /**
   * Runs a command that may run, remembering its arguments for the dialog's next prefill.
   *
   * @param command the command
   * @param args its arguments
   * @returns the result
   */
  private async execute(command: Command<C>, args: Args): Promise<InvokeResult> {
    if (Object.keys(args).length > 0) {
      this.lastArgs.set(command.id, args)
    }

    return { status: 'done', value: await command.run(this.host.context(), args) }
  }

  /**
   * Asks the confirmation of a command, if it has one.
   *
   * @param command the command
   * @param args its arguments
   * @param confirmed whether the user confirmed already
   * @returns true when it asked and the answer was no
   */
  private async declined(command: Command<C>, args: Args, confirmed: boolean): Promise<boolean> {
    const question = confirmed ? null : this.questionOf(command, args)

    return question !== null && !await this.host.confirm(question)
  }

  /**
   * What a command asks before it runs.
   *
   * @param command the command
   * @param args its arguments
   * @returns the question, or null
   */
  private questionOf(command: Command<C>, args: Args): Confirmation | null {
    return command.confirmation?.(this.host.context(), args) ?? null
  }
}
