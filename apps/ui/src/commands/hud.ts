// The commands of the values under the HUD.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { fieldsOf, quickField } from '../flight/fields'
import type { FlightContext } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.view'

/**
 * The values to choose from, by name.
 *
 * @param ctx the context
 * @param ids their ids
 * @returns the choices
 */
function choicesOf(ctx: FlightContext, ids: readonly string[]): ArgChoices {
  const named = ids.flatMap(id => {
    const field = quickField(id)

    return field === undefined ? [] : [{ value: id, label: ctx.say(field.labelKey, { number: field.number }) }]
  })

  return { field: named.toSorted((a, b) => a.label.localeCompare(b.label)) }
}

/** What the dialogs offer, by command. */
export const HUD_CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'hud.add': ctx => Promise.resolve(choicesOf(ctx, fieldsOf(ctx.vehicle.state.value).map(({ id }) => id)
    .filter(id => !ctx.quick.hud.value.includes(id)))),
  'hud.remove': ctx => Promise.resolve(choicesOf(ctx, ctx.quick.hud.value)),
}

/**
 * The commands.
 *
 * @returns them, to be registered as pairs
 */
export function hudCommands(): Command<FlightContext>[] {
  const base = { groupKey: GROUP, args: { field: { type: 'string', labelKey: 'cmd.quick.fieldArg' } } } as const

  return [{
    ...base, id: 'hud.add', labelKey: 'cmd.hud.add', buttonLabelKey: 'cmd.hud.addButton', isEnabled: () => ENABLED,
    run: ({ quick }, args) => {
      const id = String(args.field)
      quick.hud.value = [...quick.hud.value.filter(one => one !== id), ...quickField(id) === undefined ? [] : [id]]
    },
  }, {
    ...base, id: 'hud.remove', labelKey: 'cmd.hud.remove', buttonLabelKey: 'cmd.hud.removeButton',
    isEnabled: ({ quick }) => (quick.hud.value.length > 0 ? ENABLED : disabled('flight.reason.noHudValue')),
    run: ({ quick }, args) => {
      quick.hud.value = quick.hud.value.filter(one => one !== args.field)
    },
  }]
}
