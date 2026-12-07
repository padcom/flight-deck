// The commands of the user's layers over the maps, and of looking at places on them.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { ArgChoices } from '@flight-deck/ui-commands'
import type { FlightContext } from './context'
import { shapesOfFile } from './shapeFiles'

/** The group of the commands. */
const GROUP = 'cmd.group.view'

/** What the dialogs offer, by command. */
export const LAYER_CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'layer.remove': ctx => Promise.resolve({
    layer: ctx.layers.value.map(({ name }, i) => ({ value: String(i), label: name })),
  }),
}

/**
 * A command that takes a layer from a file.
 *
 * @param id its id
 * @param noFly whether the file is of zones not to fly in
 * @returns the command
 */
function add(id: string, noFly: boolean): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: () => ENABLED,
    run: async ctx => {
      const { name, shapes } = await shapesOfFile(ctx)
      if (shapes.length > 0) {
        ctx.layers.value = [...ctx.layers.value, { name, noFly, shapes }]
      }
    },
  }
}

/**
 * The commands.
 *
 * @returns them, and those to be registered as pairs
 */
export function layerCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  return {
    commands: [add('layer.add', false), add('layer.noFly', true)],
    pairs: [{
      id: 'layer.remove', labelKey: 'cmd.layer.remove', groupKey: GROUP,
      isEnabled: ctx => (ctx.layers.value.length > 0 ? ENABLED : disabled('plan.reason.noLayers')),
      args: { layer: { type: 'string', labelKey: 'cmd.layer.arg' } },
      run: (ctx, args) => {
        ctx.layers.value = ctx.layers.value.filter((_, i) => i !== Number(args.layer))
      },
    }],
  }
}
