// The parameters' commands: download them all from the vehicle, write every draft (each read back; Mod+Enter, ⌘↩ on macOS, in the
// parameter list, which first settles what is typed in its value field). Through the parameter store,
// which asks the backend; why a write was refused is said by its field.
import { type Availability, type Command, ENABLED, disabled } from '@flight-deck/commands'
import { type FlightContext, allOf, linked } from './context'
import { PARAMS_SCOPE } from './paramList'

/** The group of the parameters' commands. */
const GROUP = 'cmd.group.params'

/**
 * Whether the list is not being downloaded now.
 *
 * @param ctx the context
 * @returns the availability
 */
function notDownloading(ctx: FlightContext): Availability {
  return ctx.params.state.value.kind === 'downloading' ? disabled('setup.reason.downloading') : ENABLED
}

/**
 * Whether there are drafts to write.
 *
 * @param ctx the context
 * @returns the availability
 */
function drafts(ctx: FlightContext): Availability {
  const typing = ctx.paramList.panes.value?.typing() === true

  return typing || ctx.params.drafted().length > 0 ? ENABLED : disabled('setup.reason.noDrafts')
}

/**
 * The parameters' commands.
 *
 * @returns the commands
 */
export function paramCommands(): Command<FlightContext>[] {
  return [
    {
      id: 'params.download',
      labelKey: 'cmd.params.download',
      buttonLabelKey: 'cmd.params.downloadButton',
      groupKey: GROUP,
      icon: 'download',
      weight: 70,
      isEnabled: ctx => allOf(ctx, [linked, notDownloading]),
      run: ctx => ctx.params.download(),
    },
    {
      id: 'params.write',
      labelKey: 'cmd.params.write',
      buttonLabelKey: 'cmd.params.writeButton',
      groupKey: GROUP,
      icon: 'save',
      weight: 70,
      keys: [{ chord: 'Mod+Enter', scope: PARAMS_SCOPE }],
      isEnabled: ctx => allOf(ctx, [linked, drafts]),
      run: ctx => {
        // What is typed in the parameter list's value field is a draft first, as leaving the field would make it.
        ctx.paramList.panes.value?.settle()

        return ctx.params.writeAll()
      },
    },
  ]
}
