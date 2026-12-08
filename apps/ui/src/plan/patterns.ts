// The patterns of the mission: the one being made on the map, and those that were made, so that they can be made anew. Kept while
// the app runs; the items of a pattern have its number.
import {
  type BareItem, PATTERNS, type PatternKind, type PatternValues, type Position, freshPattern, keptPattern,
} from '@flight-deck/mission'
import { type ComputedRef, type ShallowRef, computed, shallowRef } from 'vue'
import { injectable } from '../injectable'
import type { SurveyForm } from './surveyForm'

/** A pattern being made. */
export interface Draft {
  /** Its number. */
  id: number
  /** What it is. */
  kind: PatternKind
  /** Where it is: a place (none yet: the map is clicked), or an outline. */
  points: readonly Position[]
  /** How it is. */
  values: PatternValues
}

/** A survey that was made. */
export interface MadeSurvey {
  /** What it is. */
  kind: 'survey'
  /** Its polygon. */
  polygon: readonly Position[]
  /** How it was asked for, when that is known. */
  form: SurveyForm | null
}

/** A point of a pattern that can be dragged. */
export interface PatternHandle extends Position {
  /** What it says. */
  text: string
  /** Whether it is the one that changes how the pattern is. */
  grip: boolean
}

/** The patterns, and what is done to them. */
export interface PatternsState {
  /** The one being made, or null. */
  readonly draft: ShallowRef<Draft | null>
  /** Those that were made, by their numbers. */
  readonly made: ShallowRef<ReadonlyMap<number, Draft | MadeSurvey>>
  /** The number of the survey that is made anew next (null: a new one is). */
  readonly survey: ShallowRef<number | null>
  /** The items of the one being made; null when there are none that are safe. */
  readonly items: ComputedRef<BareItem[] | null>
  /** Its points that can be dragged. */
  readonly handles: ComputedRef<PatternHandle[]>
  /** The number for a new one. */
  newId(): number
  /** The next survey is a new one. */
  newSurvey(): void
  /** Begins one. */
  begin(kind: PatternKind, points: readonly Position[], values?: PatternValues): void
  /** Puts it somewhere. */
  putAt(at: Position): void
  /** Changes how it is. */
  set(values: PatternValues): void
  /** Moves one of its points. */
  move(index: number, to: Position): void
  /** Keeps one that was made. */
  keep(id: number, pattern: Draft | MadeSurvey): void
  /** Forgets some: their items are plain ones from now on. */
  forget(ids: readonly (number | undefined)[]): void
}

/**
 * The items of a pattern being made.
 *
 * @param draft the pattern
 * @returns the items (none yet when it has no place)
 */
function itemsOf(draft: Draft | null): BareItem[] | null {
  return draft === null || draft.points.length === 0 ? [] : PATTERNS[draft.kind].items(draft.points, draft.values)
}

/**
 * The points of a pattern that can be dragged.
 *
 * @param draft the pattern
 * @returns the points
 */
function handlesOf(draft: Draft | null): PatternHandle[] {
  const { points, values, kind } = draft ?? { points: [], values: {}, kind: 'structure' as const }
  const { grip } = PATTERNS[kind]
  const own = points.map((at, i) => ({ ...at, text: String(i + 1), grip: false }))

  return grip && points[0] ? [...own, { ...grip(points[0], values), text: '↔', grip: true }] : own
}

/**
 * A pattern with one of its points elsewhere.
 *
 * @param draft the pattern
 * @param index the point
 * @param to where it goes
 * @returns the pattern
 */
function moved(draft: Draft, index: number, to: Position): Draft {
  const { points, values, kind } = draft
  const { dragged } = PATTERNS[kind]

  return index < points.length || !dragged
    ? { ...draft, points: points.map((at, i) => (i === index ? { lat: to.lat, lon: to.lon } : at)) }
    : { ...draft, values: dragged(points[0]!, values, to) }
}

/**
 * The patterns, none at first.
 *
 * @returns their state
 */
export function createPatterns(): PatternsState {
  const draft = shallowRef<Draft | null>(null)
  const survey = shallowRef<number | null>(null)
  const made = shallowRef<PatternsState['made']['value']>(new Map())
  let next = 1
  const newId = (): number => next++
  const change = (how: (now: Draft) => Draft): void => {
    draft.value &&= how(draft.value)
  }

  return {
    draft, made, newId, survey,
    newSurvey: () => {
      survey.value = null
    },
    items: computed(() => itemsOf(draft.value)), handles: computed(() => handlesOf(draft.value)),
    begin: (kind, points, values = {}) => {
      draft.value = { id: newId(), kind, points, values: { ...freshPattern(kind), ...values } }
    },
    putAt: ({ lat, lon }) => change(now => ({ ...now, points: [{ lat, lon }] })),
    set: values => change(now => ({ ...now, values: keptPattern(now.kind, values) })),
    move: (index, to) => change(now => moved(now, index, to)),
    keep: (id, pattern) => {
      made.value = new Map([...made.value, [id, pattern]])
    },
    forget: ids => {
      made.value = new Map([...made.value].filter(([id]) => !ids.includes(id)))
    },
  }
}

/** The patterns: what makes and provides them, what injects them, and their key. */
export const [providePatterns, usePatterns, PATTERNS_KEY] = injectable('patterns', createPatterns)
