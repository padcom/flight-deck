// The parameters in the command palette: found as the parameter list's search finds them, the starred ones first. Choosing one
// shows it in the Full Parameter List.
import type { Command, Entry, PaletteProvider } from '@flight-deck/commands'
import { ENABLED, disabled } from '@flight-deck/commands'
import { type ParamMeta, type SearchIndex, indexFor, search } from '@flight-deck/param-metadata'
import { nextTick } from 'vue'
import { FULL_LIST_PAGE } from '../config/paramList'
import type { FlightContext } from './context'

/** The command that shows a parameter. */
const SELECT = 'params.select'

/** No definitions (until they are read): one object, so an index made without them is kept. */
const NO_METADATA: ReadonlyMap<string, ParamMeta> = new Map()

/**
 * The command that shows a parameter in the Full Parameter List, whatever it was filtered by.
 *
 * @returns the command
 */
export function selectCommand(): Command<FlightContext> {
  return {
    id: SELECT, labelKey: 'cmd.params.select', groupKey: 'cmd.group.params', listed: false,
    args: { name: { type: 'string', labelKey: 'cmd.params.nameArg' } },
    isEnabled: (ctx, args) => (args.name === undefined || ctx.params.values.value.has(String(args.name))
      ? ENABLED
      : disabled('params.unknown', { name: args.name })),
    run: async (ctx, args) => {
      const { paramList: list } = ctx
      ctx.page.value = FULL_LIST_PAGE
      ctx.screen.value = 'config'
      list.query.value = ''
      list.group.value = ''
      list.modifiedOnly.value = false
      list.view.value = 'full'
      // (a list filtered otherwise selects its first row: what is chosen is selected after that)
      await nextTick()
      list.selected.value = String(args.name)
      await nextTick()
      list.panes.value?.focus('editor')
    },
  }
}

/**
 * The parameters as the palette's rows.
 *
 * @param ctx the context
 * @returns the provider
 */
export function paramProvider(ctx: FlightContext): PaletteProvider {
  let index: SearchIndex | null = null
  const entry = (name: string): Entry => ({
    id: SELECT, args: { name }, label: name, starred: ctx.paramList.favourites.value.includes(name),
    detail: ctx.params.meta(name)?.description ?? '',
  })
  const found = (query: string): string[] => {
    const { values: { value: values }, metadata: { value: known } } = ctx.params
    index = indexFor(index, [...values.keys()].sort(), known.kind === 'ready' ? known.metadata : NO_METADATA)

    return search(index, query).map(hit => hit.id)
  }

  return {
    commandId: SELECT,
    search: query => found(query).map(entry).toSorted((a, b) => Number(b.starred) - Number(a.starred)),
    resolve: args => (ctx.params.values.value.has(String(args.name)) ? entry(String(args.name)) : null),
  }
}
