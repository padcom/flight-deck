// The state of the Full Parameter List that is the interface's alone (docs/ELECTRON-UI.md, "State": selection, filters, layout):
// the selected parameter, the search, the group, "Modified from default", and, kept between sessions in the window's storage,
// the view, the grouping, the starred parameters and the recently used ones (by name, of every vehicle). Also the file under
// review (one loaded, or one to compare with) and the panes of the page while it is shown, so the commands can open a review
// and move the focus. The page and the commands share it: it is in the commands' context.
import type { ParamsState } from '@flight-deck/contract'
import type { FieldFacts, GroupBy, View } from '@flight-deck/param-metadata'
import type { CompareWith, ListState } from '@flight-deck/ui-forms'
import { type InjectionKey, type Ref, type ShallowRef, inject, ref, shallowRef } from 'vue'
import type { ParamStore } from '../backend/params'
import { type SettingsStorage, namesSetting, oneOfSetting, persisted } from '../settings'

/** The page of the Full Parameter List. */
export const FULL_LIST_PAGE = 'config.full-parameter-list'

/** How many recently used parameters are kept. */
export const RECENT_MAX = 10

/** The panes of the page, in the order F6 goes through them. */
export const PANES = ['groups', 'search', 'list', 'editor'] as const

/** A pane of the page. */
export type Pane = typeof PANES[number]

/** A file under review: one loaded (its changes become drafts once ticked), or what the vehicle is compared with. */
export type Review = { kind: 'load', text: string } | { kind: 'compare', other: CompareWith }

/** What the page shown gives the commands: the focus of its panes. */
export interface PaneHandle {
  /** Gives a pane the focus. */
  focus(pane: Pane): void
  /** The pane that has the focus, if one has. */
  current(): Pane | null
  /** Whether the focus is in the value field, where what is typed is not a draft until it is settled. */
  typing(): boolean
  /** Settles what is typed in the value field (it becomes a draft, as leaving the field makes it). */
  settle(): void
}

/** The list's own state. */
export interface ParamListState {
  /** The selected parameter. */
  selected: Ref<string | null>
  /** The search. */
  query: Ref<string>
  /** The chosen group ('' for all). */
  group: Ref<string>
  /** "Modified from default". */
  modifiedOnly: Ref<boolean>
  /** Standard or Full (kept). */
  view: Ref<View>
  /** How the groups are made (kept). */
  groupBy: Ref<GroupBy>
  /** The starred parameters (kept). */
  favourites: Ref<string[]>
  /** The parameters of the User Params page, in their order (kept). */
  own: Ref<string[]>
  /** The recently used parameters, newest first (kept). */
  recent: Ref<string[]>
  /** The file under review. */
  review: ShallowRef<Review | null>
  /** The page's panes while it is shown (null: it is not). */
  panes: ShallowRef<PaneHandle | null>
  /** The pane to give the focus to once the page is shown (a command asked for it while it was not). */
  wanted: Ref<Pane | null>
  /** Stars a parameter, or takes its star away. */
  star(name: string): void
  /** Notes a parameter as used: it goes to the top of the recently used. */
  use(name: string): void
}

/**
 * A list of names with one added or taken away.
 *
 * @param names the names
 * @param name the one to toggle
 * @returns the new list
 */
export function toggled(names: readonly string[], name: string): string[] {
  return names.includes(name) ? names.filter(one => one !== name) : [...names, name]
}

/**
 * The recently used with one used now: first, once, at most RECENT_MAX of them.
 *
 * @param names the recently used
 * @param name the one used
 * @returns the new list
 */
export function usedFirst(names: readonly string[], name: string): string[] {
  return [name, ...names.filter(one => one !== name)].slice(0, RECENT_MAX)
}

/**
 * The list's state, its kept parts read from the storage.
 *
 * @param storage where the kept parts are
 * @returns the state
 */
export function createParamListState(storage: SettingsStorage): ParamListState {
  const favourites = persisted(storage, 'flight-deck:params.favourites', [], namesSetting)
  const recent = persisted(storage, 'flight-deck:params.recent', [], namesSetting)

  return {
    selected: ref<string | null>(null),
    query: ref(''),
    group: ref(''),
    modifiedOnly: ref(false),
    view: persisted<View>(storage, 'flight-deck:params.view', 'full', oneOfSetting(['standard', 'full'])),
    groupBy: persisted<GroupBy>(storage, 'flight-deck:params.groupBy', 'name', oneOfSetting(['name', 'metadata'])),
    favourites,
    own: persisted(storage, 'flight-deck:params.own', [], namesSetting),
    recent,
    review: shallowRef<Review | null>(null),
    panes: shallowRef<PaneHandle | null>(null),
    wanted: ref<Pane | null>(null),
    star: name => {
      favourites.value = toggled(favourites.value, name)
    },
    use: name => {
      recent.value = usedFirst(recent.value, name)
    },
  }
}

/**
 * How the download of the list stands, as the list says it.
 *
 * @param state the list's state
 * @returns the list's words for it
 */
export function listStateOf(state: ParamsState): ListState {
  const kinds: Record<ParamsState['kind'], ListState> = {
    none: 'none', downloading: 'loading', failed: 'failed', ready: 'complete',
  }

  return state.kind === 'ready' && !state.complete ? 'incomplete' : kinds[state.kind]
}

/**
 * The facts of the parameters the person did something to (a draft, a write): the others show the vehicle's value.
 *
 * @param store the parameter store
 * @returns their facts, by name
 */
export function editedFacts(store: Pick<ParamStore, 'edits' | 'facts'>): Record<string, FieldFacts> {
  return Object.fromEntries([...store.edits.value.keys()].map(name => [name, store.facts(name)]))
}

/**
 * Why the vehicle rejected the writes it rejected, in words.
 *
 * @param store the parameter store
 * @param say the interface's words
 * @returns the words, by name
 */
export function rejectionWords(
  store: Pick<ParamStore, 'edits'>,
  say: (key: string, params: Record<string, string | number>) => string,
): Record<string, string> {
  return Object.fromEntries([...store.edits.value].flatMap(([name, edit]) => (edit.rejection === undefined
    ? []
    : [[name, say(edit.rejection.key, edit.rejection.params)]])))
}

/** Where the list's state is provided. */
export const PARAM_LIST: InjectionKey<ParamListState> = Symbol('paramList')

/**
 * The list's state the app provided.
 *
 * @returns the state
 */
export function useParamList(): ParamListState {
  const state = inject(PARAM_LIST)
  if (state === undefined) {
    throw new Error('No parameter list state was provided')
  }

  return state
}
