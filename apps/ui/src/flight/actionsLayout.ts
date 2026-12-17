// The Actions view's layout: its groups, in order, each with its name and its actions (a command, with fixed arguments when it is
// one palette entry of it, such as a flight mode), kept in this window's storage. One level only: a group holds actions, never
// another group. It begins as Mission Planner's Actions tab does, by what each is for.
import type { Args } from '@flight-deck/commands'
import type { ModeFamily } from '@flight-deck/contract'
import { type Ref, ref } from 'vue'
import { injectable } from '../injectable'
import { type SettingReader, type SettingsStorage, persisted } from '../settings'

/** One button of the Actions view. */
export interface ActionItem {
  /** The command it runs. */
  command: string
  /** Its fixed arguments (none: the command's own button; for `vehicle.mode`, the chooser of the vehicle's modes). */
  args?: Args
  /** The vehicles it is for (a flight mode's number means another mode to each): none, every vehicle. */
  family?: ModeFamily
  /** The name the user gave its button (none: the command's own words). */
  label?: string
}

/** A group of the Actions view. */
export interface ActionGroup {
  /** Unique in the layout; the first groups' are the names of their words (`flight.actions.<id>`). */
  id: string
  /** The name the user gave it, or null for the first groups' own. */
  title: string | null
  /** Its actions, in order. */
  items: ActionItem[]
}

/** The common Copter modes, a button each: Stabilize, AltHold, Loiter, Guided, Auto, RTL and Land. */
const COPTER_BUTTONS = [0, 2, 5, 4, 3, 6, 9].map((mode): ActionItem => ({
  command: 'vehicle.mode', args: { mode }, family: 'copter',
}))

/**
 * The actions of some commands, without arguments.
 *
 * @param commands the commands
 * @returns the actions
 */
const plain = (...commands: string[]): ActionItem[] => commands.map(command => ({ command }))

/** The commands of the groups it begins with, by group: Mission Planner's actions, by what they are for. */
const DEFAULT_COMMANDS: Readonly<Record<string, readonly string[]>> = {
  mission: [
    'vehicle.missionStart',
    'vehicle.missionRestart',
    'vehicle.missionCurrent.ask',
    'mission.resume.ask',
    'vehicle.pause',
    'vehicle.continue',
  ],
  flying: [
    'vehicle.altitude.ask',
    'vehicle.speed.ask',
    'vehicle.loiterRadius.ask',
    'vehicle.goto.ask',
    'vehicle.homeHere',
    'map.clearTrack',
  ],
  ground: [
    'vehicle.prearm',
    'vehicle.calibrateGyro',
    'vehicle.calibrateBaro',
    'vehicle.reboot',
    'link.telemetry',
    'vehicle.emergencyStop',
  ],
  more: [
    'vehicle.safetyOn',
    'vehicle.safetyOff',
    'vehicle.aux.ask',
    'vehicle.forceArm',
    'vehicle.batteryReset',
    'vehicle.jumpTag.ask',
    'vehicle.abortLanding',
    'vehicle.engineStart',
    'vehicle.engineStop',
    'vehicle.parachute',
    'vehicle.terminate',
    'vehicle.note.ask',
    'vehicle.clock',
    'vehicle.highLatencyOn',
    'vehicle.highLatencyOff',
    'vehicle.formatCard',
  ],
}

/** The layout it begins with: arming and takeoff, the flight modes, then the rest by what they are for. */
export const DEFAULT_GROUPS: readonly ActionGroup[] = [
  { id: 'arming', items: plain('vehicle.arm', 'vehicle.disarm', 'vehicle.takeoff.ask') },
  { id: 'modes', items: [...COPTER_BUTTONS, { command: 'vehicle.mode' }] },
  ...Object.entries(DEFAULT_COMMANDS).map(([id, commands]) => ({ id, items: plain(...commands) })),
].map(group => ({ ...group, title: null }))

/** The ids of the groups it begins with, whose words are the app's own. */
export const DEFAULT_IDS: readonly string[] = DEFAULT_GROUPS.map(group => group.id)

/** What the commands, the Actions view and its page share. */
export interface ActionsLayout {
  /** The groups, in order. */
  readonly groups: Ref<ActionGroup[]>
  /** The group a new action is being chosen for, or null. */
  readonly choosing: Ref<string | null>
  /**
   * Adds a group at the end.
   *
   * @param title its name
   * @returns its id
   */
  addGroup(title: string): string
  /** Names a group. */
  renameGroup(id: string, title: string): void
  /** Takes a group out, with its actions. */
  removeGroup(id: string): void
  /** Puts a group at another place (from 0). */
  moveGroup(id: string, to: number): void
  /** Adds an action at the end of a group. */
  add(group: string, item: ActionItem): void
  /** Puts another action in an action's place. */
  change(group: string, at: number, item: ActionItem): void
  /** Takes an action out of a group. */
  remove(group: string, at: number): void
  /** Puts an action at a place of a group, this one or another. */
  move(from: { group: string, at: number }, to: { group: string, at: number }): void
  /** Puts the first layout back. */
  reset(): void
}

/** Where the layout is kept. */
const KEY = 'flight-deck:actions'

/**
 * Whether a value is fixed arguments.
 *
 * @param raw the value
 * @returns true when it is
 */
export const isArgs = (raw: unknown): raw is Args => typeof raw === 'object' && raw !== null && !Array.isArray(raw)
  && Object.values(raw).every(value => ['string', 'number', 'boolean'].includes(typeof value))

/**
 * Whether a value is a text.
 *
 * @param raw the value
 * @returns true when it is
 */
const isText = (raw: unknown): raw is string => typeof raw === 'string'

/**
 * A field of a kept value, when it is sound.
 *
 * @param name its name
 * @param value its value
 * @param sound whether it is
 * @returns the field, or nothing
 */
const kept = (name: string, value: unknown, sound: boolean): Record<string, unknown> => (sound ? { [name]: value } : {})

/**
 * Reads a kept action.
 *
 * @param raw the value
 * @returns the action, or undefined when it is not one
 */
function readItem(raw: unknown): ActionItem | undefined {
  const { command, args, family, label } = { ...raw as Partial<ActionItem> | null }
  const extras = {
    ...kept('args', args, isArgs(args)), ...kept('family', family, isText(family)), ...kept('label', label, Boolean(label)),
  }

  return isText(command) && (args === undefined || isArgs(args)) ? { command, ...extras } as ActionItem : undefined
}

/**
 * Whether a group's name is one: the user's, or none for a group the app names.
 *
 * @param id the group
 * @param title its name
 * @returns true when it is
 */
const isGroupTitle = (id: string, title: unknown): boolean => isText(title) || (title === null && DEFAULT_IDS.includes(id))

/**
 * Reads a kept group.
 *
 * @param raw the value
 * @returns the group, or undefined when it is not one
 */
function readGroup(raw: unknown): ActionGroup | undefined {
  const { id, title, items } = { ...raw as Partial<ActionGroup> | null }
  const sound = isText(id) && Array.isArray(items) && isGroupTitle(id, title)

  return sound ? { id, title: title!, items: items.map(readItem).filter(item => item !== undefined) } : undefined
}

/**
 * Reads a kept layout.
 *
 * @param raw the value
 * @returns the groups, or undefined when they are not
 */
export const readGroups: SettingReader<ActionGroup[]> = raw => {
  if (!Array.isArray(raw)) {
    return undefined
  }
  const groups = raw.map(readGroup)
  const sound = groups.every(group => group !== undefined) && new Set(groups.map(group => group.id)).size === groups.length

  return sound ? groups as ActionGroup[] : undefined
}

/**
 * An id no group has.
 *
 * @param groups the groups
 * @returns the id
 */
function freeId(groups: readonly ActionGroup[]): string {
  const taken = new Set(groups.map(group => group.id))
  let n = groups.length + 1
  while (taken.has(`group-${n}`)) {
    n += 1
  }

  return `group-${n}`
}

/**
 * A list with one of its elements at another place.
 *
 * @param list the list
 * @param from where it is
 * @param to where it goes (kept in the list)
 * @returns the new list
 */
function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const rest = list.filter((_, i) => i !== from)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, list[from]!)

  return rest
}

/**
 * The layout's groups changed through one of them.
 *
 * @param groups the layout
 * @returns what changes a group by its id
 */
function editing(groups: Ref<ActionGroup[]>): (id: string, change: (group: ActionGroup) => ActionGroup) => void {
  return (id, change) => {
    groups.value = groups.value.map(group => (group.id === id ? change(group) : group))
  }
}

/**
 * The changes of the actions in the groups.
 *
 * @param groups the layout
 * @returns them
 */
function itemChanges(groups: Ref<ActionGroup[]>): Pick<ActionsLayout, 'add' | 'change' | 'remove' | 'move'> {
  const edit = editing(groups)
  const without = (group: ActionGroup, at: number) => group.items.filter((_, i) => i !== at)

  return {
    add: (id, item) => edit(id, group => ({ ...group, items: [...group.items, item] })),
    change: (id, at, item) => edit(id, group => ({ ...group, items: group.items.with(at, item) })),
    remove: (id, at) => edit(id, group => ({ ...group, items: without(group, at) })),
    move: (from, to) => {
      const item = groups.value.find(group => group.id === from.group)?.items[from.at]
      if (item === undefined) {
        return
      }
      if (from.group === to.group) {
        edit(from.group, group => ({ ...group, items: moved(group.items, from.at, to.at) }))
      } else {
        edit(from.group, group => ({ ...group, items: without(group, from.at) }))
        edit(to.group, group => ({ ...group, items: group.items.toSpliced(to.at, 0, item) }))
      }
    },
  }
}

/**
 * The state of the Actions view.
 *
 * @param storage where the layout is kept
 * @returns the state
 */
export function createActionsLayout(storage: SettingsStorage): ActionsLayout {
  const groups = persisted<ActionGroup[]>(storage, KEY, structuredClone([...DEFAULT_GROUPS]), readGroups)
  const edit = editing(groups)

  return {
    groups, choosing: ref(null), ...itemChanges(groups),
    addGroup: title => {
      const id = freeId(groups.value)
      groups.value = [...groups.value, { id, title, items: [] }]

      return id
    },
    renameGroup: (id, title) => edit(id, group => ({ ...group, title })),
    removeGroup: id => {
      groups.value = groups.value.filter(group => group.id !== id)
    },
    moveGroup: (id, to) => {
      groups.value = moved(groups.value, groups.value.findIndex(group => group.id === id), to)
    },
    reset: () => {
      groups.value = structuredClone([...DEFAULT_GROUPS])
    },
  }
}

/** The Actions view's state: what makes and provides it, what injects it, and its key. */
export const [provideActionsLayout, useActionsLayout, ACTIONS_LAYOUT] = injectable('Actions layout', createActionsLayout)
