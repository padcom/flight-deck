// The commands of the user's layers over the maps, and of looking at places on them.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { type Check, type FlightContext, report } from './context'
import type { MapLayer } from '../map/layers'
import { webShapes } from '../map/webLayers'
import { shapesOfFile } from './shapeFiles'

/** The group of the commands. */
const GROUP = 'cmd.group.view'

/** What the dialogs offer, by command. */
export const LAYER_CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'layer.remove': ctx => Promise.resolve({
    layer: [...ctx.layers.value, ...ctx.tools.ground.pictures.value].map(({ name }, i) => ({ value: String(i), label: name })),
  }),
}

const some: Check = ctx => (
  ctx.layers.value.length + ctx.tools.ground.pictures.value.length > 0 ? ENABLED : disabled('plan.reason.noLayers')
)

/**
 * A command that takes a layer from a file.
 *
 * @param id its id
 * @param kind whether the file is of zones not to fly in, or of airspaces
 * @returns the command
 */
function add(id: string, kind: Pick<MapLayer, 'noFly' | 'airspace'>): Command<FlightContext> {
  return {
    id, labelKey: `cmd.${id}`, groupKey: GROUP, isEnabled: () => ENABLED,
    run: async ctx => {
      const { name, shapes } = await shapesOfFile(ctx)
      if (shapes.length > 0) {
        ctx.layers.value = [...ctx.layers.value, { name, ...kind, shapes }]
      }
    },
  }
}

/**
 * Shows a picture of the ground, of a GeoTIFF the user chooses, and takes the map to it.
 *
 * @param ctx the context
 */
async function addPicture(ctx: FlightContext): Promise<void> {
  const { ground } = ctx.tools
  const file = await ctx.files.openBytes('.tif,.tiff')
  if (file === null) {
    return
  }
  if (await ground.addPicture(file.name, file.data)) {
    ground.show(ground.pictures.value.at(-1)!.picture.corners)
  } else {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noPicture' })
  }
}

/**
 * Takes a layer away: those of pictures come after the others.
 *
 * @param ctx the context
 * @param index which
 */
function remove(ctx: FlightContext, index: number): void {
  const { pictures } = ctx.tools.ground
  const picture = index - ctx.layers.value.length
  pictures.value = pictures.value.filter((_, i) => i !== picture)
  ctx.layers.value = ctx.layers.value.filter((_, i) => i !== index)
}

/**
 * Shows a file of the web, which is read again and again.
 *
 * @param ctx the context
 * @param address where it is
 */
async function addWeb(ctx: FlightContext, address: string): Promise<void> {
  const shapes = /^https?:\/\//u.test(address) ? await webShapes(ctx.tools.ground.file, address) : []
  if (shapes.length === 0) {
    report(ctx, { ok: false, reasonKey: 'plan.reason.noWebFile' })
  } else {
    ctx.layers.value = [...ctx.layers.value, { name: address, address, noFly: false, shapes }]
    ctx.tools.ground.show(shapes.flatMap(({ points }) => points))
  }
}

/**
 * The commands.
 *
 * @returns them, and those to be registered as pairs
 */
export function layerCommands(): { commands: Command<FlightContext>[], pairs: Command<FlightContext>[] } {
  return {
    commands: [
      add('layer.add', { noFly: false }),
      add('layer.noFly', { noFly: true }),
      add('layer.airspace', { noFly: false, airspace: true }),
      { id: 'layer.picture', labelKey: 'cmd.layer.picture', groupKey: GROUP, isEnabled: () => ENABLED, run: addPicture },
    ],
    pairs: [{
      id: 'layer.web', labelKey: 'cmd.layer.web', groupKey: GROUP, isEnabled: () => ENABLED,
      args: { address: { type: 'string', labelKey: 'cmd.layer.address' } },
      run: (ctx, args) => addWeb(ctx, String(args.address).trim()),
    }, {
      id: 'layer.remove', labelKey: 'cmd.layer.remove', groupKey: GROUP,
      isEnabled: some,
      args: { layer: { type: 'string', labelKey: 'cmd.layer.arg' } },
      run: (ctx, args) => remove(ctx, Number(args.layer)),
    }],
  }
}
