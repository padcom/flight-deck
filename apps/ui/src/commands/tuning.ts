// The command of the Tuning view.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import { QUICK_FIELDS } from '../flight/fields'
import type { FlightContext } from './context'

/** Draws a value over time, or no more. */
export const TOGGLE_TUNING: Command<FlightContext> = {
  id: 'tuning.toggle', labelKey: 'cmd.tuning.toggle', groupKey: 'cmd.group.view', listed: false,
  args: { field: { type: 'string', labelKey: 'cmd.warning.fieldArg' } },
  isEnabled: (_, args) => (QUICK_FIELDS.some(({ id }) => id === args.field) ? ENABLED : disabled('planner.notAValue')),
  run: ({ quick: { tuning } }, args) => {
    const field = String(args.field)
    tuning.value = tuning.value.includes(field) ? tuning.value.filter(one => one !== field) : [...tuning.value, field]
  },
}
