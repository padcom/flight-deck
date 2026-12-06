// The two questions the registry may ask the user (its RegistryHost's `confirm` and `ask`), as state a component draws:
// `createCommandDialogs` gives the functions the registry is made with, and `<CommandDialogs :dialogs>` shows the question that
// is open (ConfirmDialog or ArgsDialog) and passes its answer back. One question at a time: a new one cancels the one before.
import type { Args, Command, Confirmation } from '@flight-deck/commands'
import { type ShallowRef, shallowRef } from 'vue'

/** The question that is open. */
export type DialogRequest
  = | { kind: 'confirm', question: Confirmation, answer(yes: boolean): void }
    | { kind: 'ask', command: Command<unknown>, prefill: Args, answer(args: Args | null): void }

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
   * @returns the values
   */
  prefill?(command: Command<C>, last: Args): Args
}

/**
 * The registry's questions as state.
 *
 * @param options how the dialogs are prefilled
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

  return {
    current,
    confirm: question => open<boolean>(settle => ({ kind: 'confirm', question, answer: settle }), false),
    ask: (command, last) => open<Args | null>(settle => ({
      kind: 'ask', command: command as Command<unknown>, prefill: options.prefill?.(command, last) ?? last, answer: settle,
    }), null),
  }
}
