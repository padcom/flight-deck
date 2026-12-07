// The two questions the registry may ask the user (its RegistryHost's `confirm` and `ask`), as state a component draws:
// `createCommandDialogs` gives the functions the registry is made with, and `<CommandDialogs :dialogs>` shows the question that
// is open (ConfirmDialog or ArgsDialog) and passes its answer back. One question at a time: a new one cancels the one before.
import type { Args, Command, Confirmation } from '@flight-deck/commands'
import { type ShallowRef, shallowRef } from 'vue'

/** A value an argument may be given. */
export interface ArgChoice {
  /** The value. */
  value: string
  /** What it is called. */
  label: string
  /** What other fields are set to once it is chosen. */
  sets?: Readonly<Record<string, string>>
}

/**
 * What some arguments may be chosen from, known only when the dialog opens (the serial ports there are now), by argument
 * name: each choice is the field's text and its label. An argument with choices is picked from a list; with none (or an
 * empty list), it is typed.
 */
export type ArgChoices = Readonly<Record<string, readonly ArgChoice[]>>

/** The question that is open. */
export type DialogRequest
  = | { kind: 'confirm', question: Confirmation, answer(yes: boolean): void }
    | { kind: 'ask', command: Command<unknown>, prefill: Args, choices: ArgChoices, answer(args: Args | null): void }

/** The questions of the registry, and the one that is open. */
export interface CommandDialogState<C = unknown> {
  /** The question that is open, or null. */
  readonly current: Readonly<ShallowRef<DialogRequest | null>>
  /** Asks the user to confirm (the RegistryHost's `confirm`). */
  confirm(question: Confirmation): Promise<boolean>
  /** Opens the dialog of an asking command (the RegistryHost's `ask`). */
  ask(command: Command<C>, prefill: Args): Promise<Args | null>
}

/** How the dialogs are made. */
export interface CommandDialogsOptions<C> {
  /**
   * The values a dialog starts from: by default the ones used last time; the app may add its defaults or the current state.
   *
   * @param command the real command
   * @param last the values used last time (empty the first time)
   * @param choices what its arguments may be chosen from (see `choices`)
   * @returns the values
   */
  prefill?(command: Command<C>, last: Args, choices: ArgChoices): Args
  /**
   * What a dialog's arguments may be chosen from, asked for as it opens (it opens once they are known; a failure is none).
   *
   * @param command the real command
   * @returns the choices by argument
   */
  choices?(command: Command<C>): ArgChoices | Promise<ArgChoices>
}

/**
 * The choices once known; choices that fail are none.
 *
 * @param choices the choices to come
 * @returns them
 */
async function settled(choices: Promise<ArgChoices>): Promise<ArgChoices> {
  try {
    return await choices
  } catch {
    return {}
  }
}

/**
 * Waits for the choices, then asks.
 *
 * @param choices the choices to come
 * @param asking asks with them
 * @returns the answer
 */
async function askKnowing(
  choices: Promise<ArgChoices>,
  asking: (choices: ArgChoices) => Promise<Args | null>,
): Promise<Args | null> {
  return asking(await settled(choices))
}

/**
 * Asks with the choices: at once when they are known, else once they are (the dialog opens later).
 *
 * @param choices the choices, or the choices to come
 * @param asking asks with them
 * @returns the answer
 */
function withChoices(
  choices: ArgChoices | Promise<ArgChoices>,
  asking: (choices: ArgChoices) => Promise<Args | null>,
): Promise<Args | null> {
  return choices instanceof Promise ? askKnowing(choices, asking) : asking(choices)
}

/**
 * The question of an asking command.
 *
 * @param options how it is prefilled
 * @param question the real command, the values used last time and the choices
 * @param question.command the real command
 * @param question.last the values used last time
 * @param question.choices what its arguments may be chosen from
 * @param settle answers it
 * @returns the question
 */
function askRequest<C>(
  options: CommandDialogsOptions<C>,
  question: { command: Command<C>, last: Args, choices: ArgChoices },
  settle: (args: Args | null) => void,
): DialogRequest {
  const { command, last, choices } = question
  const prefill = options.prefill?.(command, last, choices) ?? last

  return { kind: 'ask', command: command as Command<unknown>, prefill, choices, answer: settle }
}

/**
 * The registry's questions as state.
 *
 * @param options how the dialogs are prefilled and what their arguments may be chosen from
 * @returns the questions
 */
export function createCommandDialogs<C>(options: CommandDialogsOptions<C> = {}): CommandDialogState<C> {
  const current = shallowRef<DialogRequest | null>(null)
  let cancel: (() => void) | null = null
  const open = <T>(make: (settle: (value: T) => void) => DialogRequest, cancelled: T): Promise<T> => {
    cancel?.()

    return new Promise<T>(resolve => {
      const request = make(value => {
        if (current.value === request) {
          current.value = null
          cancel = null
        }
        resolve(value)
      })
      current.value = request
      cancel = () => request.answer(cancelled as never)
    })
  }
  const asking = (command: Command<C>, last: Args) => (choices: ArgChoices): Promise<Args | null> => open<Args | null>(
    settle => askRequest(options, { command, last, choices }, settle),
    null,
  )

  return {
    current,
    confirm: question => open<boolean>(settle => ({ kind: 'confirm', question, answer: settle }), false),
    ask: (command, last) => withChoices(options.choices?.(command) ?? {}, asking(command, last)),
  }
}
