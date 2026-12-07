// The mission the Flight Planner edits: one for the window, kept while the app runs (it is not lost by looking at another
// screen). Every change is an edit (@flight-deck/mission) done through the history, so Undo and Redo take back and do again
// whatever was done, a mission read from the vehicle or a file included. Nothing here is sent to a vehicle.
import { injectable } from '../injectable'
import {
  AddItem, type BareItem, type Edit, History, MAX_ITEMS, MoveItem, type Pin, type Plan, type PlanDocument, type PlanItem,
  type Problem, RemoveItem, ReplaceItems, type Stats, UpdateItem, definitionOf, emptyPlan, freshItem, indexOfItem, pinsOf,
  problemsOf, statsOf,
} from '@flight-deck/mission'
import { type ComputedRef, type Ref, computed, reactive, ref } from 'vue'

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
  /** Its numbers. */
  stats: ComputedRef<Stats>
  /** The items that have a place, for the map. */
  pins: ComputedRef<Pin[]>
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
  /** Adds an item of a command after the selected one (at the end when none is selected), and selects it. */
  add(command: number): void
  /** Adds a waypoint at a place after the selected item, and selects it. */
  addAt(lat: number, lon: number): void
  /** Adds an item of a command at a place (nowhere, for a command that has none) after the selected item, and selects it. */
  addCommandAt(command: number, lat: number, lon: number): void
  /** Puts a waypoint at a place right after an item (a drop on a line of the route), and selects it. */
  insertAfter(id: number, lat: number, lon: number): void
  /** Takes an item to another place; `join` says whether it may become one edit with the nudges around it. */
  placeItem(id: number, lat: number, lon: number, join: boolean): void
  /** Makes an item another command, where it is. */
  changeCommand(id: number, command: number): void
  /** Adds a copy of the selected item after it, and selects the copy. */
  duplicate(): void
  /** Takes the selected item out; the one that takes its place is selected. */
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

/** MAV_CMD_NAV_WAYPOINT: what a click on the map adds. */
const WAYPOINT = 16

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
  readonly home = ref<PlannedHome | null>(null)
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
    this.insert(WAYPOINT, { lat: onWire(lat), lon: onWire(lon) }, this.insertionIndex())
  }

  addCommandAt(command: number, lat: number, lon: number): void {
    const placed = definitionOf(command).place === 'none' ? {} : { lat: onWire(lat), lon: onWire(lon) }
    this.insert(command, placed, this.insertionIndex())
  }

  insertAfter(id: number, lat: number, lon: number): void {
    const at = indexOfItem(this.doc.plan, id)
    if (at >= 0) {
      this.insert(WAYPOINT, { lat: onWire(lat), lon: onWire(lon) }, at + 1)
    }
  }

  placeItem(id: number, lat: number, lon: number, join: boolean): void {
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

  duplicate(): void {
    const item = this.doc.plan.items[this.index()]
    if (item !== undefined) {
      this.insert(item.command, item, this.index() + 1)
    }
  }

  remove(): void {
    if (this.doc.selected !== null) {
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
  const { doc, history, revision, adding, replaced, home } = planner

  return {
    adding, replaced, home,
    plan: computed(() => doc.plan),
    selected: computed(() => doc.selected),
    problems: computed(() => problemsOf(doc.plan)),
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
