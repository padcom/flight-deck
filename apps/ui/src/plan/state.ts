// The mission the Flight Planner edits: one for the window, kept while the app runs (it is not lost by looking at another
// screen). Every change is an edit (@flight-deck/mission) done through the history, so Undo and Redo take back and do again
// whatever was done, a mission read from the vehicle or a file included. Nothing here is sent to a vehicle.
import { injectable } from '../injectable'
import {
  AddItem, type BareItem, type Edit, History, MAX_ITEMS, MoveItem, type Pin, type Plan, type PlanDocument, type PlanItem,
  type Problem, RemoveItem, ReplaceItems, Several, type Stats, UpdateItem, definitionOf, emptyPlan, freshItem, indexOfItem,
  marksOf, pinsOf,
  problemsOf, statsOf,
} from '@flight-deck/mission'
import { type ComputedRef, type Ref, type ShallowRef, computed, reactive, ref, shallowRef } from 'vue'

/** Where home is planned. */
export interface PlannedHome {
  /** Degrees. */
  lat: number
  /** Degrees. */
  lon: number
  /** Metres above the sea. */
  alt: number
}

/** What is read of the mission. */
export interface PlanView {
  /** The mission. */
  plan: ComputedRef<Plan>
  /** The id of the selected item, or null. */
  selected: ComputedRef<number | null>
  /** What is wrong with the mission. */
  problems: ComputedRef<Problem[]>
  /** What is wrong with it by what is round it: the fences, the airspace. */
  checks: ShallowRef<() => Problem[]>
  /** Its numbers. */
  stats: ComputedRef<Stats>
  /** The items that have a place, for the map. */
  pins: ComputedRef<Pin[]>
  /** The places that are not flown to (points of interest), for the map. */
  marks: ComputedRef<Pin[]>
  /** The ids of the items that are marked, to change several at once. */
  marked: ComputedRef<ReadonlySet<number>>
  /** Whether what is put on the map or moved there keeps its height over the ground. */
  verify: Ref<boolean>
  /** Whether it has as many items as it may. */
  full: ComputedRef<boolean>
  /** Whether there is an edit to take back. */
  canUndo: ComputedRef<boolean>
  /** Whether there is an edit to do again. */
  canRedo: ComputedRef<boolean>
  /** Whether a click on the map adds a waypoint (the map's mode: not part of the mission, not taken back). */
  adding: Ref<boolean>
  /** Where home is planned, for when no vehicle says (m above the sea); null: nowhere. */
  home: Ref<PlannedHome | null>
  /** How often the whole mission was replaced: the map shows all of a new one. */
  replaced: Ref<number>
}

/** What is done to the mission. */
export interface PlanActions {
  /** Selects an item (null: none). */
  select(id: number | null): void
  /** Marks items, and no others. */
  mark(ids: Iterable<number>): void
  /** Marks an item, or no longer. */
  toggleMark(id: number): void
  /** Changes the marked items (every item when none is), as one edit; `change` says how (null: not at all). */
  changeEach(change: (item: PlanItem) => Partial<PlanItem> | null, labelKey: string): void
  /** Adds an item of a command after the selected one (at the end when none is selected), and selects it. */
  add(command: number): void
  /** Adds a waypoint at a place after the selected item, and selects it. */
  addAt(lat: number, lon: number): void
  /** Adds an item of a command at a place (nowhere, for a command that has none) after the selected item, and selects it. */
  addCommandAt(command: number, lat: number, lon: number): void
  /** Puts a waypoint at a place right after an item (a drop on a line of the route), and selects it. */
  insertAfter(id: number, lat: number, lon: number): void
  /**
   * Takes an item to another place, and the marked ones with it when it is one of them; `join` says whether it may become one
   * edit with the nudges around it.
   */
  placeItem(id: number, lat: number, lon: number, join: boolean): void
  /** Makes an item another command, where it is. */
  changeCommand(id: number, command: number): void
  /** Adds a copy of the selected item after it, and selects the copy. */
  duplicate(): void
  /** Takes the marked items out, else the selected one; the one that takes its place is selected. */
  remove(): void
  /** Whether the selected item can go up or down the list. */
  canMove(by: -1 | 1): boolean
  /** Moves the selected item up or down the list. */
  move(by: -1 | 1): void
  /** Changes some fields of an item. */
  update(id: number, patch: Partial<PlanItem>): void
  /** Replaces every item (the message says what did). */
  replace(items: readonly BareItem[], labelKey: string): void
  /** Takes the last edit back. */
  undo(): void
  /** Does the edit that was taken back again. */
  redo(): void
}

/** The mission, and what is done to it. */
export type PlanState = PlanView & PlanActions

/** MAV_CMD_NAV_WAYPOINT and MAV_CMD_NAV_SPLINE_WAYPOINT: what a click on the map adds. */
const WAYPOINT = 16
const SPLINE = 82

/**
 * A degree as the vehicle keeps it: a whole number of 1e-7 degrees.
 *
 * @param degrees the degrees
 * @returns the degrees, to 7 places
 */
function onWire(degrees: number): number {
  return Math.round(degrees * 1e7) / 1e7
}

/** The mission's document, with its history. */
class Planner implements PlanActions {
  readonly doc: PlanDocument = reactive({ plan: emptyPlan(), selected: null })
  readonly adding = ref(false)
  readonly replaced = ref(0)
  readonly verify = ref(false)
  readonly marks = shallowRef<ReadonlySet<number>>(new Set())
  readonly home = ref<PlannedHome | null>(null)
  readonly checks = shallowRef<() => Problem[]>(() => [])
  readonly history = new History()
  /** Goes up with every edit, so that what asks the history (it is not reactive) is asked again. */
  readonly revision = ref(0)
  private nextId = 1

  select(id: number | null): void {
    this.doc.selected = id
  }

  add(command: number): void {
    this.insert(command, {}, this.insertionIndex())
  }

  addAt(lat: number, lon: number): void {
    this.insert(this.waypoint(), { lat: onWire(lat), lon: onWire(lon) }, this.insertionIndex())
  }

  addCommandAt(command: number, lat: number, lon: number): void {
    const placed = definitionOf(command).place === 'none' ? {} : { lat: onWire(lat), lon: onWire(lon) }
    this.insert(command, placed, this.insertionIndex())
  }

  insertAfter(id: number, lat: number, lon: number): void {
    const at = indexOfItem(this.doc.plan, id)
    if (at >= 0) {
      this.insert(this.waypoint(), { lat: onWire(lat), lon: onWire(lon) }, at + 1)
    }
  }

  placeItem(id: number, lat: number, lon: number, join: boolean): void {
    const from = this.doc.plan.items.find(item => item.id === id)
    if (from && this.marked().has(id)) {
      const by = { lat: lat - Number(from.lat), lon: lon - Number(from.lon) }
      this.changeEach(item => (item.lat === null || item.lon === null || definitionOf(item.command).place === 'none'
        ? null
        : { lat: onWire(item.lat + by.lat), lon: onWire(item.lon + by.lon) }), 'plan.edit.change')

      return
    }
    this.run(new UpdateItem(id, { lat: onWire(lat), lon: onWire(lon) }, Date.now(), join))
  }

  changeCommand(id: number, command: number): void {
    const item = this.doc.plan.items.find(one => one.id === id)
    if (item !== undefined) {
      const { lat, lon } = item
      const fresh = freshItem(definitionOf(command), this.doc.plan, id)
      const alt = fresh.alt === null ? null : item.alt ?? fresh.alt
      this.run(new UpdateItem(id, { ...fresh, lat, lon, alt }, Date.now(), false))
    }
  }

  /**
   * What a click on the map adds.
   *
   * @returns the command
   */
  waypoint(): number {
    return this.doc.plan.defaults.spline ? SPLINE : WAYPOINT
  }

  duplicate(): void {
    const item = this.doc.plan.items[this.index()]
    if (item !== undefined) {
      this.insert(item.command, { ...item, pattern: undefined }, this.index() + 1)
    }
  }

  /**
   * The marked items that are still there.
   *
   * @returns their ids
   */
  marked(): ReadonlySet<number> {
    return new Set(this.doc.plan.items.map(({ id }) => id).filter(id => this.marks.value.has(id)))
  }

  mark(ids: Iterable<number>): void {
    this.marks.value = new Set(ids)
  }

  toggleMark(id: number): void {
    const ids = new Set(this.marked())
    if (!ids.delete(id)) {
      ids.add(id)
    }
    this.marks.value = ids
  }

  changeEach(change: (item: PlanItem) => Partial<PlanItem> | null, labelKey: string): void {
    const marked = this.marked()
    const edits = this.doc.plan.items.filter(({ id }) => marked.size === 0 || marked.has(id)).flatMap(item => {
      const patch = change(item)

      return patch === null ? [] : [new UpdateItem(item.id, patch, Date.now(), false)]
    })
    this.run(new Several(edits, labelKey))
  }

  remove(): void {
    const marked = [...this.marked()]
    if (marked.length > 0) {
      this.run(new Several(marked.map(id => new RemoveItem(id)), 'plan.edit.remove'))
    } else if (this.doc.selected !== null) {
      this.run(new RemoveItem(this.doc.selected))
    }
  }

  canMove(by: -1 | 1): boolean {
    return this.index() >= 0 && this.doc.plan.items[this.index() + by] !== undefined
  }

  move(by: -1 | 1): void {
    if (this.canMove(by)) {
      this.run(new MoveItem(this.doc.selected!, by))
    }
  }

  update(id: number, patch: Partial<PlanItem>): void {
    this.run(new UpdateItem(id, patch))
  }

  replace(items: readonly BareItem[], labelKey: string): void {
    this.run(new ReplaceItems(items.map(item => ({ ...item, id: this.newId() })), labelKey))
    this.replaced.value += 1
  }

  undo(): void {
    this.history.undo(this.doc)
    this.revision.value += 1
  }

  redo(): void {
    this.history.redo(this.doc)
    this.revision.value += 1
  }

  /**
   * Whether the mission has as many items as it may.
   *
   * @returns true when it has
   */
  full(): boolean {
    return this.doc.plan.items.length >= MAX_ITEMS
  }

  /**
   * Puts a new item in, unless the mission is full.
   *
   * @param command its command
   * @param fields what it has besides what a new one has
   * @param at where
   */
  private insert(command: number, fields: Partial<PlanItem>, at: number): void {
    if (!this.full()) {
      const id = this.newId()
      this.run(new AddItem({ ...freshItem(definitionOf(command), this.doc.plan, id), ...fields, id }, at))
      this.adding.value &&= !this.full()
    }
  }

  /**
   * Does an edit, and tells whoever asks the history that it changed.
   *
   * @param edit the edit
   */
  private run(edit: Edit): void {
    this.history.run(this.doc, edit)
    this.revision.value += 1
  }

  /**
   * The place of the selected item in the mission.
   *
   * @returns the index, or -1
   */
  private index(): number {
    return this.doc.selected === null ? -1 : indexOfItem(this.doc.plan, this.doc.selected)
  }

  /**
   * Where a new item goes: after the selected one, else at the end.
   *
   * @returns the index
   */
  private insertionIndex(): number {
    return this.index() < 0 ? this.doc.plan.items.length : this.index() + 1
  }

  /**
   * The next id for an item.
   *
   * @returns the id
   */
  private newId(): number {
    this.nextId += 1

    return this.nextId
  }
}

/**
 * What is read of a mission.
 *
 * @param planner the mission
 * @returns the view
 */
function viewOf(planner: Planner): PlanView {
  const { doc, history, revision, adding, replaced, home, verify, checks } = planner

  return {
    adding, replaced, home, verify, checks,
    marks: computed(() => marksOf(doc.plan)),
    marked: computed(() => planner.marked()),
    plan: computed(() => doc.plan),
    selected: computed(() => doc.selected),
    problems: computed(() => [...problemsOf(doc.plan), ...checks.value()]),
    stats: computed(() => statsOf(doc.plan)),
    pins: computed(() => pinsOf(doc.plan)),
    full: computed(() => planner.full()),
    canUndo: computed(() => revision.value >= 0 && history.canUndo()),
    canRedo: computed(() => revision.value >= 0 && history.canRedo()),
  }
}

/**
 * An empty mission to edit.
 *
 * @returns its state
 */
export function createPlanState(): PlanState {
  const p = new Planner()

  return {
    ...viewOf(p),
    mark: ids => p.mark(ids), toggleMark: id => p.toggleMark(id),
    changeEach: (change, labelKey) => p.changeEach(change, labelKey),
    select: id => p.select(id), add: command => p.add(command), addAt: (lat, lon) => p.addAt(lat, lon),
    addCommandAt: (command, lat, lon) => p.addCommandAt(command, lat, lon),
    insertAfter: (id, lat, lon) => p.insertAfter(id, lat, lon),
    placeItem: (id, lat, lon, join) => p.placeItem(id, lat, lon, join),
    changeCommand: (id, command) => p.changeCommand(id, command), duplicate: () => p.duplicate(), remove: () => p.remove(),
    canMove: by => p.canMove(by), move: by => p.move(by), update: (id, patch) => p.update(id, patch),
    replace: (items, labelKey) => p.replace(items, labelKey), undo: () => p.undo(), redo: () => p.redo(),
  }
}

/** The mission's state: what makes and provides it, what injects it, and its key. */
export const [providePlan, usePlan, PLAN] = injectable('mission', createPlanState)
