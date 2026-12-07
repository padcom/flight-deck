// The commands of the user's own cameras.
import { type Command, ENABLED, disabled } from '@flight-deck/commands'
import type { ArgChoices } from '@flight-deck/ui-commands'
import { FIRST_FORM } from '../plan/surveyForm'
import type { FlightContext } from './context'

/** The group of the commands. */
const GROUP = 'cmd.group.mission'

/** What the dialogs offer, by command. */
export const CAMERA_CHOICES: Readonly<Record<string, (ctx: FlightContext) => Promise<ArgChoices>>> = {
  'camera.remove': ctx => Promise.resolve({
    name: Object.keys(ctx.cameras.value).map(value => ({ value, label: value })),
  }),
}

/**
 * Keeps the camera of the survey thought of under a name.
 *
 * @param ctx the context
 * @param name the name
 * @param pixels how many pixels wide its pictures are
 */
function save(ctx: FlightContext, name: string, pixels: number): void {
  const form = ctx.areas.survey.value ?? FIRST_FORM
  const { focal, sensorWidth, sensorHeight } = form.numbers
  ctx.cameras.value = { ...ctx.cameras.value, [name]: { focal, sensorWidth, sensorHeight, pixels } }
  ctx.areas.survey.value = { ...form, camera: name }
}

/**
 * The commands.
 *
 * @returns the commands
 */
export function cameraPairs(): Command<FlightContext>[] {
  return [
    {
      id: 'camera.save', labelKey: 'cmd.camera.save', groupKey: GROUP, isEnabled: () => ENABLED,
      args: {
        name: { type: 'string', labelKey: 'cmd.camera.name' },
        pixels: { type: 'number', labelKey: 'cmd.camera.pixels', min: 1, max: 100_000, integer: true },
      },
      run: (ctx, args) => save(ctx, String(args.name).trim(), Number(args.pixels)),
    },
    {
      id: 'camera.remove', labelKey: 'cmd.camera.remove', groupKey: GROUP,
      isEnabled: ctx => (Object.keys(ctx.cameras.value).length > 0 ? ENABLED : disabled('plan.reason.noCameras')),
      args: { name: { type: 'string', labelKey: 'cmd.camera.name' } },
      run: (ctx, args) => {
        ctx.cameras.value = Object.fromEntries(Object.entries(ctx.cameras.value).filter(([name]) => name !== args.name))
      },
    },
  ]
}
