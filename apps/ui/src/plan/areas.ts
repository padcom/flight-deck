// The fences, the rally points and the survey polygon the Flight Planner edits, kept while the app runs. Each change makes new
// areas of the ones before, so Undo is only going back to those. Nothing here is sent to a vehicle.
import { injectable } from '../injectable'
import {
  type Areas, type Fence, type FenceKind, NO_AREAS, type Position, isSoundFence,
} from '@flight-deck/mission'
import { type ComputedRef, type Ref, type ShallowRef, computed, ref, shallowRef } from 'vue'

import type { SurveyForm } from './surveyForm'

/** What the Flight Planner edits: the mission, the fences, the rally points or the polygon. */
export const LAYERS = ['mission', 'fence', 'rally', 'polygon'] as const

/** One of them. */
export type Layer = typeof LAYERS[number]

/** What a click on the map adds to: corners to a fence, a circle, rally points, corners of the polygon. */
export type Drawing
  = | { what: 'fence', index: number }
    | { what: 'circle', kind: FenceKind }
    | { what: 'rally' }
    | { what: 'return' }
    | { what: 'polygon' }

/** A point that can be dragged. */
export interface Handle extends Position {
  /** What names it: `fence.<fence>.<corner>`, `rally.<n>`, `polygon.<n>` or `return.0`. */
  id: string
  /** What it says. */
  text: string
  /** Which layer it is of. */
  layer: Layer
}

/** The areas, and what is done to them. */
export interface AreasState {
  /** The areas. */
  readonly areas: Readonly<ShallowRef<Areas>>
  /** What the planner edits. */
  readonly layer: Ref<Layer>
  /** What a click on the map adds to (null: nothing). */
  readonly drawing: ShallowRef<Drawing | null>
  /** The route of the survey being thought of (none: empty). */
  readonly preview: ShallowRef<readonly Position[]>
  /** The ground each picture of that survey shows. */
  readonly footprints: ShallowRef<readonly Position[][]>
  /** The survey being thought of (null: not yet). */
  readonly survey: ShallowRef<SurveyForm | null>
  /** The points that can be dragged. */
  readonly handles: ComputedRef<Handle[]>
  /** The middles of the edges, where a corner can be put in; each is named by the corner before it. */
  readonly edges: ComputedRef<Handle[]>
  /** Whether every fence can be written. */
  readonly sound: ComputedRef<boolean>
  /** Whether there is a change to take back. */
  readonly canUndo: ComputedRef<boolean>
  /** Whether there is a change to do again. */
  readonly canRedo: ComputedRef<boolean>
  /** Changes some of the areas. */
  change(patch: Partial<Areas>): void
  /** A click on the map while drawing; `alt` is the altitude a rally point gets. */
  clickAt(at: Position, alt: number): void
  /** Moves a point. */
  move(id: string, to: Position): void
  /** Puts a corner in after another. */
  insert(id: string, at: Position): void
  /** Takes a point out (a polygon with no corners left goes, and so does a circle). */
  remove(id: string): void
  /** Begins a polygon fence, drawn by the clicks that follow. */
  beginFence(kind: FenceKind): void
  /** Takes the last change back. */
  undo(): void
  /** Does it again. */
  redo(): void
}

/** How far from its centre a new circle goes (m). */
const NEW_RADIUS = 50

/** How many changes can be taken back. */
const HISTORY = 100

/**
 * A place as the vehicle keeps it, to 7 decimals.
 *
 * @param at the place
 * @returns the place
 */
function rounded(at: Position): Position {
  return { lat: Math.round(at.lat * 1e7) / 1e7, lon: Math.round(at.lon * 1e7) / 1e7 }
}

/**
 * A list with something in place of one of its things.
 *
 * @param list the list
 * @param at which
 * @param things what goes there (nothing takes it out)
 * @returns the new list
 */
function spliced<T>(list: readonly T[], at: number, ...things: T[]): T[] {
  return [...list.slice(0, at), ...things, ...list.slice(at + 1)]
}

/**
 * A fence with a corner, or its centre, changed.
 *
 * @param fence the fence
 * @param corner which corner
 * @param to where it goes (null: it goes away)
 * @returns the fence, or null when nothing is left of it
 */
function changedFence(fence: Fence, corner: number, to: Position | null): Fence | null {
  if (fence.shape === 'circle') {
    return to && { ...fence, centre: to }
  }
  const points = spliced(fence.points, corner, ...[to].filter(one => one !== null))

  return points.length === 0 ? null : { ...fence, points }
}

/** What moves a point of each kind, or takes it out. */
const CHANGES: Readonly<Record<string, (areas: Areas, index: number, corner: number, to: Position | null) => Partial<Areas>>> = {
  fence: ({ fences }, index, corner, to) => {
    const fence = changedFence(fences[index]!, corner, to)

    return { fences: fence === null ? spliced(fences, index) : spliced(fences, index, fence) }
  },
  rally: ({ rally }, index, _corner, to) => ({
    rally: to === null ? spliced(rally, index) : spliced(rally, index, { ...rally[index]!, ...to }),
  }),
  polygon: ({ polygon }, index, _corner, to) => ({
    polygon: to === null ? spliced(polygon, index) : spliced(polygon, index, to),
  }),
  return: (_areas, _index, _corner, to) => ({ returnPoint: to }),
}

/**
 * The points of a fence that can be dragged.
 *
 * @param fence the fence
 * @param index which it is
 * @returns the points
 */
function fenceHandles(fence: Fence, index: number): Handle[] {
  const points = fence.shape === 'circle' ? [fence.centre] : fence.points

  return points.map((at, corner) => ({ ...at, id: `fence.${index}.${corner}`, text: String(index + 1), layer: 'fence' }))
}

/**
 * The points of the areas that can be dragged.
 *
 * @param areas the areas
 * @returns the points
 */
export function handlesOf(areas: Areas): Handle[] {
  const { fences, rally, polygon, returnPoint } = areas

  return [
    ...fences.flatMap(fenceHandles),
    ...returnPoint === null ? [] : [{ ...returnPoint, id: 'return.0', text: '↩', layer: 'fence' as const }],
    ...rally.map(({ lat, lon }, i) => ({ lat, lon, id: `rally.${i}`, text: `R${i + 1}`, layer: 'rally' as const })),
    ...polygon.map((at, i) => ({ ...at, id: `polygon.${i}`, text: String(i + 1), layer: 'polygon' as const })),
  ]
}

/**
 * The middles of the edges round some corners.
 *
 * @param corners the corners
 * @returns the middles
 */
function middles(corners: readonly Handle[]): Handle[] {
  return corners.length < 2
    ? []
    : corners.map((from, i) => {
      const to = corners[(i + 1) % corners.length]!

      return { ...from, lat: (from.lat + to.lat) / 2, lon: (from.lon + to.lon) / 2, text: '+' }
    })
}

/**
 * The middles of the edges of the areas.
 *
 * @param areas the areas
 * @returns the middles
 */
export function edgesOf(areas: Areas): Handle[] {
  const fences = areas.fences.map((fence, i) => (fence.shape === 'polygon' ? fenceHandles(fence, i) : []))
  const polygon = handlesOf({ ...areas, fences: [], rally: [], returnPoint: null })

  return [...fences, polygon].flatMap(middles)
}

/** The areas, with their history. */
class AreaEditor {
  readonly areas = shallowRef<Areas>(NO_AREAS)
  readonly past = shallowRef<readonly Areas[]>([])
  readonly future = shallowRef<readonly Areas[]>([])
  readonly drawing = shallowRef<Drawing | null>(null)
  readonly layer = ref<Layer>('mission')

  change(patch: Partial<Areas>): void {
    this.past.value = [...this.past.value, this.areas.value].slice(-HISTORY)
    this.future.value = []
    this.areas.value = { ...this.areas.value, ...patch }
  }

  clickAt(place: Position, alt: number): void {
    const at = rounded(place)
    const { fences, rally, polygon } = this.areas.value
    const clicks: { [W in Drawing['what']]: (drawing: Extract<Drawing, { what: W }>) => void } = {
      fence: ({ index }) => this.addCorner(index, at),
      circle: ({ kind }) => {
        this.change({ fences: [...fences, { shape: 'circle', kind, centre: at, radius: NEW_RADIUS }] })
        this.drawing.value = null
      },
      rally: () => this.change({ rally: [...rally, { ...at, alt }] }),
      polygon: () => this.change({ polygon: [...polygon, at] }),
      return: () => {
        this.change({ returnPoint: at })
        this.drawing.value = null
      },
    }
    const drawing = this.drawing.value
    if (drawing !== null) {
      (clicks[drawing.what] as (drawing: Drawing) => void)(drawing)
    }
  }

  beginFence(kind: FenceKind): void {
    const { fences } = this.areas.value
    this.change({ fences: [...fences, { shape: 'polygon', kind, points: [] }] })
    this.drawing.value = { what: 'fence', index: fences.length }
  }

  edit(id: string, to: Position | null): void {
    const [what, index, corner] = id.split('.')
    this.change(CHANGES[what!]!(this.areas.value, Number(index), Number(corner), to && rounded(to)))
  }

  insert(id: string, place: Position): void {
    const at = rounded(place)
    const [what, index, corner] = id.split('.')
    const { fences, polygon } = this.areas.value
    const fence = fences[Number(index)]
    if (what === 'polygon') {
      this.change({ polygon: polygon.toSpliced(Number(index) + 1, 0, at) })
    } else if (fence?.shape === 'polygon') {
      const points = fence.points.toSpliced(Number(corner) + 1, 0, at)
      this.change({ fences: spliced(fences, Number(index), { ...fence, points }) })
    }
  }

  step(from: typeof this.past, to: typeof this.past): void {
    const areas = from.value.at(-1)
    if (areas !== undefined) {
      from.value = from.value.slice(0, -1)
      to.value = [...to.value, this.areas.value]
      this.areas.value = areas
      this.drawing.value = null
    }
  }

  /**
   * Adds a corner to a fence.
   *
   * @param index the fence
   * @param at the corner
   */
  private addCorner(index: number, at: Position): void {
    const fence = this.areas.value.fences[index]
    if (fence?.shape === 'polygon') {
      this.change({ fences: spliced(this.areas.value.fences, index, { ...fence, points: [...fence.points, at] }) })
    }
  }
}

/**
 * Areas to edit, none at first.
 *
 * @returns their state
 */
export function createAreasState(): AreasState {
  const e = new AreaEditor()

  return {
    areas: e.areas, layer: e.layer, drawing: e.drawing, preview: shallowRef<readonly Position[]>([]),
    footprints: shallowRef<readonly Position[][]>([]),
    survey: shallowRef(null), edges: computed(() => edgesOf(e.areas.value)),
    insert: (id, at) => e.insert(id, at),
    handles: computed(() => handlesOf(e.areas.value)),
    sound: computed(() => e.areas.value.fences.every(isSoundFence)),
    canUndo: computed(() => e.past.value.length > 0), canRedo: computed(() => e.future.value.length > 0),
    change: patch => e.change(patch), clickAt: (at, alt) => e.clickAt(at, alt), beginFence: kind => e.beginFence(kind),
    move: (id, to) => e.edit(id, to), remove: id => e.edit(id, null),
    undo: () => e.step(e.past, e.future), redo: () => e.step(e.future, e.past),
  }
}

/** The areas: what makes and provides it, what injects it, and its key. */
export const [provideAreas, useAreas, AREAS] = injectable('areas', createAreasState)
