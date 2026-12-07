// The commands of the user's own warnings.
import { type Args, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { QUICK_FIELDS } from '../flight/fields'
import { SIDES, type Side } from '../flight/conditions'
import { TONES, type Warning } from '../flight/warnings'
import type { FlightContext } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.tools'

/** The values there are conditions on. */
export const FIELD_OPTIONS = QUICK_FIELDS.filter(({ number }) => number === undefined)
  .map(({ id, labelKey }) => ({ value: id, labelKey }))

/** How a value may be compared. */
export const SIDE_OPTIONS = SIDES.map(value => ({ value, labelKey: `warnings.${value}` }))

/** A second condition that is none. */
const NONE = { value: 'none', labelKey: 'warnings.noSecond' }

/**
 * How a value is compared.
 *
 * @param raw what was said
 * @returns it
 */
export function sideOf(raw: unknown): Side {
  return SIDES.find(side => side === raw) ?? 'over'
}

/**
 * The warning of some arguments.
 *
 * @param args the arguments
 * @returns the warning
 */
function warningOf(args: Args): Warning {
  const all = { field2: NONE.value, limit2: 0, repeat: 0, ...args }
  const second = { field: String(all.field2), side: sideOf(args.side2), limit: Number(all.limit2) }

  return {
    field: String(args.field), side: sideOf(args.side), limit: Number(args.limit), text: String(args.text),
    ...second.field === NONE.value ? {} : { and: second },
    repeat: Number(all.repeat), tone: TONES.find(tone => tone === args.tone) ?? 'error',
  }
}

/** The command that adds one, to be registered as a pair. */
export const ADD_WARNING: Command<FlightContext> = {
  id: 'warning.add', labelKey: 'cmd.warning.add', buttonLabelKey: 'cmd.warning.addButton', groupKey: GROUP,
  args: {
    field: { type: 'enum', labelKey: 'cmd.warning.fieldArg', options: FIELD_OPTIONS },
    side: { type: 'enum', labelKey: 'cmd.warning.sideArg', options: SIDE_OPTIONS },
    limit: { type: 'number', labelKey: 'cmd.warning.limitArg' },
    field2: { type: 'enum', labelKey: 'cmd.warning.field2Arg', options: [NONE, ...FIELD_OPTIONS], optional: true },
    side2: { type: 'enum', labelKey: 'cmd.warning.sideArg', options: SIDE_OPTIONS, optional: true },
    limit2: { type: 'number', labelKey: 'cmd.warning.limitArg', optional: true },
    text: { type: 'string', labelKey: 'cmd.warning.textArg' },
    repeat: { type: 'number', labelKey: 'cmd.warning.repeatArg', unit: 's', min: 0, optional: true },
    tone: {
      type: 'enum', labelKey: 'cmd.warning.toneArg', optional: true,
      options: TONES.map(value => ({ value, labelKey: `warnings.tone.${value}` })),
    },
  },
  isEnabled: () => ENABLED,
  run: ({ warnings }, args) => {
    warnings.value = [...warnings.value, warningOf(args)]
  },
}

/** The command that takes one away. */
export const REMOVE_WARNING: Command<FlightContext> = {
  id: 'warning.remove', labelKey: 'cmd.warning.remove', buttonLabelKey: 'cmd.warning.removeButton', groupKey: GROUP,
  listed: false,
  args: { index: { type: 'number', labelKey: 'cmd.warning.indexArg', integer: true, min: 0 } },
  isEnabled: ({ warnings }, args) => (Number(args.index) < warnings.value.length ? ENABLED : disabled('warnings.none')),
  run: ({ warnings }, args) => {
    warnings.value = warnings.value.filter((_, i) => i !== args.index)
  },
}
