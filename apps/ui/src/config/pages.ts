// Mission Planner's Setup and Config page trees (specs/pages.json, written from GCSViews/InitialSetup.cs and SoftwareConfig.cs):
// which pages a vehicle is shown, from its MAV_TYPE and its parameters, as the trees the navigation lists; and the spec of each
// page's screen, when it has one (specs/config). Pure.
import type { NavNode } from '@flight-deck/design'
import FILE from '../../../../specs/pages.json'

/** A kind of vehicle a condition names (MP's firmware checks). */
export type Firmware = 'copter' | 'plane' | 'rover' | 'sub' | 'heli' | 'tracker'

/** When a page is shown: every field given holds (specs/pages.schema.json). */
export interface Condition {
  /** The vehicle is one of these kinds. */
  firmware?: Firmware[]
  /** It has this parameter. */
  hasParam?: string
  /** It has one of these. */
  hasAnyParam?: string[]
  /** It does not have this one. */
  lacksParam?: string
}

/** The two trees: Setup (MP's Initial Setup) and Config (Config/Tuning). */
export type View = 'setup' | 'config'

/** A page of a tree. */
export interface PageEntry {
  /** Unique: `<view>.<words>`. */
  id: string
  /** MP's title. */
  title: string
  /** MP's screen class. */
  screen: string
  /** The page it is listed under. */
  parent?: string
  /** When it is shown: a condition, or conditions of which one holds; always without. */
  when?: Condition | Condition[]
  /** Only in MP's advanced mode (listed here all the same). */
  advanced?: true
}

/** What the conditions are asked of: the vehicle's MAV_TYPE (null: none heard) and its parameters. */
export interface VehicleFacts {
  /** The heartbeat's MAV_TYPE. */
  type: number | null
  /** Whether it has a parameter. */
  has(name: string): boolean
}

/** Mission Planner's pages that are not to come: signing the firmware of a secure bootloader. */
const LEFT_OUT = ['setup.secure']

/** Flight Deck's own pages, which Mission Planner has not: they come last in Config. */
const OWN: readonly PageEntry[] = [
  { id: 'config.shortcuts', title: 'Keyboard shortcuts', screen: 'Shortcuts' },
  { id: 'config.actions', title: 'Actions tab', screen: 'ActionsLayout' },
]

/** Flight Deck's own page of Setup, which comes after Flight Modes: what each channel of the radio does. */
const CHANNEL_ACTIONS: PageEntry = {
  id: 'setup.channel-actions', title: 'Channel Actions', screen: 'ChannelActions', parent: 'setup.mandatory-hardware',
}

/** Flight Deck's own first page of Setup: what has to be done before the vehicle can be armed at all. */
const FIRST_USE: PageEntry = {
  id: 'setup.first-use', title: 'Before First Use', screen: 'FirstUse', when: { firmware: ['copter', 'plane', 'rover', 'sub'] },
}

/** Every page, Setup's then Config's, in MP's order, with Flight Deck's own. */
export const PAGES: readonly PageEntry[] = [FIRST_USE]
  .concat((FILE.views as { pages: PageEntry[] }[]).flatMap(view => view.pages))
  .filter(page => !LEFT_OUT.includes(page.id))
  .flatMap(page => (page.id === 'setup.flight-modes' ? [page, CHANNEL_ACTIONS] : [page])).concat(OWN)

/** The MAV_TYPEs of each kind: copter as MP's ArduCopter firmware (every multirotor and the helicopter), heli the helicopter. */
const KINDS: Readonly<Record<Firmware, readonly number[]>> = {
  copter: [2, 3, 4, 13, 14, 15, 29, 35],
  heli: [4],
  plane: [1, 19, 20, 21, 22, 23, 24, 25],
  rover: [10, 11],
  sub: [12],
  tracker: [5],
}

/**
 * The tree a page is in.
 *
 * @param id the page
 * @returns its view
 */
export const viewOf = (id: string): View => (id.startsWith('config.') ? 'config' : 'setup')

/**
 * A page by its id.
 *
 * @param id the id
 * @returns the page, if there is one
 */
export const pageById = (id: string | null | undefined): PageEntry | undefined => PAGES.find(page => page.id === id)

/**
 * Whether the vehicle is one of some kinds.
 *
 * @param kinds the kinds (none: any vehicle)
 * @param type its MAV_TYPE
 * @returns true when it is
 */
function isKind(kinds: readonly Firmware[] | undefined, type: number | null): boolean {
  return kinds === undefined || kinds.some(kind => type !== null && KINDS[kind].includes(type))
}

/**
 * A condition's parameter as a list.
 *
 * @param name the parameter, if the condition names one
 * @returns none or it
 */
const namesOf = (name: string | undefined): string[] => (name === undefined ? [] : [name])

/**
 * Whether the vehicle's parameters are as a condition says.
 *
 * @param condition the condition
 * @param vehicle the vehicle
 * @returns true when they are
 */
function paramsHold(condition: Condition, vehicle: VehicleFacts): boolean {
  const has = (name: string): boolean => vehicle.has(name)
  const any = condition.hasAnyParam === undefined || condition.hasAnyParam.some(has)

  return any && namesOf(condition.hasParam).every(has) && !namesOf(condition.lacksParam).some(has)
}

/**
 * Whether a condition holds for a vehicle.
 *
 * @param condition the condition
 * @param vehicle the vehicle
 * @returns true when it does
 */
export const holds = (condition: Condition, vehicle: VehicleFacts): boolean => isKind(condition.firmware, vehicle.type)
  && paramsHold(condition, vehicle)

/**
 * Whether a page is shown for a vehicle (its parent's condition aside).
 *
 * @param page the page
 * @param vehicle the vehicle
 * @returns true when it is
 */
export function isShown(page: PageEntry, vehicle: VehicleFacts): boolean {
  const { when } = page
  if (when === undefined) {
    return true
  }

  return (Array.isArray(when) ? when : [when]).some(condition => holds(condition, vehicle))
}

/**
 * The pages of a tree shown for a vehicle, in order (a page under a parent that is not shown is not shown either).
 *
 * @param view the tree
 * @param vehicle the vehicle
 * @returns the pages
 */
export function shownPages(view: View, vehicle: VehicleFacts): PageEntry[] {
  const shown = PAGES.filter(page => viewOf(page.id) === view && isShown(page, vehicle))
  const ids = new Set(shown.map(page => page.id))

  return shown.filter(page => page.parent === undefined || ids.has(page.parent))
}

/**
 * Pages as the navigation's tree: each parent with the pages under it.
 *
 * @param pages the pages, in order
 * @param say a page's title, in words
 * @returns the tree
 */
export function navTree(pages: readonly PageEntry[], say: (page: PageEntry) => string): NavNode[] {
  const node = (page: PageEntry): NavNode => {
    const children = pages.filter(child => child.parent === page.id).map(child => node(child))

    return children.length === 0 ? { id: page.id, label: say(page) } : { id: page.id, label: say(page), children }
  }

  return pages.filter(page => page.parent === undefined).map(page => node(page))
}

/**
 * A page's title message.
 *
 * @param id the page
 * @returns the key
 */
export const titleKey = (id: string): string => `page.${id}`
