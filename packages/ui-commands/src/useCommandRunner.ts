// Running a command from the interface: what the palette, the buttons and the keys do when they are asked for one. All go
// through the registry's `invoke` (arguments, preconditions, confirmation, check again, run), and what follows is the same for
// all: an entry that ran is noted in the recent list, and one that did not run says why in a toast.
import type { Args, Command, InvokeResult, RecentEntry } from '@flight-deck/commands'
import { useToasts } from '@flight-deck/design'
import { useI18n } from 'vue-i18n'
import { type CommandHost, useCommands } from './host'

/** Who asked: the palette (whatever it lists is remembered, a parameter too), or a control or a key. */
export type RunFrom = 'palette' | 'control'

/** Runs a command by its id, with its arguments, and sees to what follows. */
export type RunCommand = (id: string, args?: Args, from?: RunFrom) => Promise<InvokeResult>

/**
 * Whether an entry is worth remembering as used: from the palette, any it lists (a provider's entry too); from elsewhere, one
 * whose command the palette lists. Never a dangerous one: those are never promoted, so there is nothing to keep.
 *
 * @param command the entry's command, if it is registered
 * @param from who asked
 * @returns true when it is
 */
function remembered(command: Command<unknown> | undefined, from: RunFrom): boolean {
  if (command === undefined || command.dangerous === true) {
    return false
  }

  return from === 'palette' || command.listed !== false
}

/**
 * The words of a toast for a command that did not run, or null when there is nothing to say (it ran, or the user cancelled).
 *
 * @param host the host
 * @param result how it ended
 * @param failed the words for a failure
 * @returns the toast's severity and text, or null
 */
function complaintOf(host: CommandHost, result: InvokeResult, failed: string): { warn: boolean, text: string } | null {
  if (result.status === 'disabled') {
    return { warn: true, text: host.say(result.reasonKey, result.reasonParams) }
  }

  return ['done', 'cancelled'].includes(result.status) ? null : { warn: false, text: failed }
}

/**
 * Runs commands for the interface. Call it in a component's `setup` below `provideCommands`.
 *
 * @returns the function that runs a command and sees to what follows
 */
export function useCommandRunner(): RunCommand {
  const host = useCommands()
  const toasts = useToasts()
  const { t } = useI18n()

  const complain = (result: InvokeResult): void => {
    const complaint = complaintOf(host, result, t('commands.failed'))
    if (complaint !== null) {
      toasts.push({ id: `command-${result.status}`, severity: complaint.warn ? 'warning' : 'error', text: complaint.text })
    }
  }

  const note = (entry: RecentEntry, from: RunFrom, result: InvokeResult): void => {
    if (result.status === 'done' && remembered(host.registry.get(entry.id), from)) {
      host.recent.used(entry)
    }
  }

  return async (id, args = {}, from = 'control') => {
    const result = await host.registry.invoke(id, args)
    note({ id, args }, from, result)
    complain(result)

    return result
  }
}
