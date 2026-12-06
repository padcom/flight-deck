<template>
  <nav class="param-groups" :aria-label="t('forms.params.groups')" @keydown="move" @keydown.esc="leave">
    <!-- By the name or by the metadata's groups, when the metadata has groups. The arrows choose in it (radio buttons); the keys
         of the list of groups below are for the groups' buttons alone. -->
    <SegmentedControl
      v-if="byMetadataAvailable"
      v-model="groupBy"
      class="group-by"
      :label="t('forms.params.groupBy.label')"
      :options="byOptions"
    />
    <button
      v-for="one in all"
      :key="one.id"
      type="button"
      class="param-group"
      :class="{ chosen: one.id === current }"
      :aria-pressed="one.id === current ? 'true' : 'false'"
      :tabindex="one.id === stop ? 0 : -1"
      :data-group="one.id"
      :title="noteOf(one.id)"
      :aria-description="noteOf(one.id)"
      @click="pick(one.id)"
      @focus="focused = one.id"
    >
      <span>{{ labelOf(one.id) }}</span>
      <span class="count">{{ one.count }}</span>
    </button>
  </nav>
</template>

<script setup lang="ts">
// The groups of the parameter list, with how many parameters are in each ("All" first, then the user's own: Favourites and
// Recently used, then the groups), from Drone Configurator (MIT). A click shows only that group and clears the search. The groups
// come from the parameters' names, or from the metadata when it has groups and that is chosen. A group that is no longer there
// (another vehicle) is as if All were chosen. There may be a hundred of them, so the list is one stop of the Tab key (the chosen
// group, or the one the arrows moved to) and Up, Down, Home and End move within it; Escape says `leave` (the caller gives the
// list the focus). The choices are the caller's (`v-model:group`, `v-model:group-by`, `v-model:query`).
import { SegmentedControl, edge, step } from '@flight-deck/design'
import {
  FAVOURITES_GROUP,
  type GroupBy,
  type Metadata,
  type ParamEntry,
  RECENT_GROUP,
  type View,
  effectiveGroup,
  groupingFor,
  groupsOf,
  hasMetadataGroups,
  inViewOf,
} from '@flight-deck/param-metadata'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const props = withDefaults(defineProps<{
  /** The vehicle's parameters. */
  params: readonly ParamEntry[]
  /** What the metadata says of them (empty: none loaded). */
  metadata?: Metadata
  /** The view the counts are of (Standard leaves out the advanced ones); the groups are all of them. */
  view?: View
  /** The starred parameters, of every vehicle. */
  favourites?: readonly string[]
  /** The recently used parameters, newest first. */
  recent?: readonly string[]
  /** Whether the user's own groups (Favourites, Recently used) are listed. */
  own?: boolean
}>(), { metadata: () => new Map(), view: 'full', favourites: () => [], recent: () => [], own: true })

const emit = defineEmits<{
  /** Escape in the groups: the caller gives the list the focus. */
  leave: []
}>()

/** The chosen group ('' for all). */
const group = defineModel<string>('group', { default: '' })

/** How the groups are made. */
const groupBy = defineModel<GroupBy>('groupBy', { default: 'name' })

/** The search, cleared when a group is chosen (a search for a name of another group would leave the list empty). */
const query = defineModel<string>('query', { default: '' })

const { t } = useI18n()
const byOptions = computed(() => [
  { value: 'name' as const, label: t('forms.params.groupBy.name') },
  { value: 'metadata' as const, label: t('forms.params.groupBy.metadata') },
])
const byMetadataAvailable = computed(() => hasMetadataGroups(props.metadata))
const named = computed(() => props.params.map(param => ({ id: param.name })))
const grouping = computed(() => groupingFor(groupBy.value, props.metadata))
const listed = computed(() => inViewOf(named.value, props.metadata, props.view))
const groups = computed(() => groupsOf(named.value, listed.value, grouping.value))
const onVehicle = computed(() => new Set(named.value.map(param => param.id)))
// The favourites the vehicle has, and how many it does not (the group's count is the first, its tooltip says the second).
const present = computed(() => props.favourites.filter(name => onVehicle.value.has(name)).length)
const missing = computed(() => props.favourites.length - present.value)
const recentCount = computed(() => props.recent.filter(name => onVehicle.value.has(name)).length)
const ownGroups = computed(() => (props.own
  ? [{ id: FAVOURITES_GROUP, count: present.value }, { id: RECENT_GROUP, count: recentCount.value }]
  : []))
const all = computed(() => [{ id: '', count: listed.value.length }, ...ownGroups.value, ...groups.value])

/**
 * What is said of a group besides its name: for Favourites, how many of them this vehicle does not have.
 *
 * @param id the group
 * @returns the words, or undefined
 */
function noteOf(id: string): string | undefined {
  const said = id === FAVOURITES_GROUP && missing.value > 0

  return said ? t('forms.params.favourites.notOnVehicle', { count: missing.value }) : undefined
}

/**
 * What a group is called in the list.
 *
 * @param id the group
 * @returns All, Favourites, Recently used, or the group's own name
 */
function labelOf(id: string): string {
  const own: Record<string, string> = {
    '': t('forms.params.allGroups'),
    [FAVOURITES_GROUP]: t('forms.params.favourites.group'),
    [RECENT_GROUP]: t('forms.params.recent.group'),
  }

  return own[id] ?? id
}

const current = computed(() => effectiveGroup(named.value, group.value, grouping.value))
// The group the arrows moved the focus to; the one Tab stops at is that, else the chosen one.
const focused = ref<string | null>(null)
const stop = computed(() => (all.value.some(one => one.id === focused.value) ? focused.value : current.value))

/**
 * Chooses a group (by a click, or Enter or Space on its button). The search is cleared with it.
 *
 * @param id the group, or an empty string for all
 */
function pick(id: string): void {
  query.value = ''
  group.value = id
}

const KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End'])

/**
 * Where a key sends the focus.
 *
 * @param key the key
 * @param from the index of the group that has the focus
 * @returns the index to move to
 */
function target(key: string, from: number): number {
  const items = all.value.map(one => ({ id: one.id, label: one.id }))
  const moves: Record<string, () => number> = {
    Home: () => edge(items, 'first'),
    End: () => edge(items, 'last'),
    ArrowDown: () => step(items, from, 1),
    ArrowUp: () => step(items, from, -1),
  }

  return moves[key]?.() ?? from
}

/**
 * Escape leaves the groups for the list (a key something else took is left alone).
 *
 * @param event the key press
 */
function leave(event: KeyboardEvent): void {
  if (!event.defaultPrevented) {
    emit('leave')
  }
}

/**
 * Up, Down, Home and End move the focus between the groups.
 *
 * @param event the key press
 */
function move(event: KeyboardEvent): void {
  const buttons = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button.param-group')]
  const from = buttons.indexOf(event.target as HTMLElement)
  if (!KEYS.has(event.key) || from < 0) {
    return
  }
  event.preventDefault()
  buttons[target(event.key, from)]?.focus()
}
</script>
