// The spoken messages and their recordings ("clips"): which clips a message needs, and which of them says a value. Imports
// nothing: tools/voice reads it too, to know what to record.

/** Numbers that are recorded: from one to another, in steps. */
export interface Numbers {
  /** The first. */
  from: number
  /** The last. */
  to: number
  /** How far apart they are. */
  step: number
}

/** A spoken message. */
export interface Message {
  /** Its words; `{value}` is where the value goes. */
  words: string
  /** What switches it on and off (settings.ts). */
  kind: string
  /** Whether it goes before the others, and cuts them short. */
  urgent?: boolean
  /** The values it is recorded with: numbers, or the words of each text. */
  values?: Numbers[] | Record<string, string>
  /** Its words for any other value (none: nothing is said). */
  otherwise?: string
  /** The vehicle's messages it is said for, a regular expression; its first group is the value. */
  hears?: string
  /** What must be so in the vehicle for it to be said. */
  when?: {
    /** A value's name. */
    field: string
    /** How it is compared. */
    side: 'over' | 'under' | 'equal' | 'different'
    /** What with. */
    limit: number
    /** How often it is said again (s; 0: once). */
    repeat?: number
  }
}

/** The messages by name. */
export type Messages = Readonly<Record<string, Message>>

/** A recording: its name, and what is said in it. */
export interface Clip {
  /** The file's name, without its ending. */
  name: string
  /** What is said. */
  words: string
}

/**
 * The numbers a message is recorded with.
 *
 * @param ranges the ranges
 * @returns the numbers
 */
function numbersIn(ranges: readonly Numbers[]): number[] {
  const count = ({ from, to, step }: Numbers): number => Math.floor((to - from) / step) + 1

  return ranges.flatMap(range => Array.from({ length: count(range) }, (_, i) => range.from + i * range.step))
}

/**
 * What each value a message is recorded with sounds like.
 *
 * @param values the values
 * @returns the values and their words
 */
function spokenValues(values: Numbers[] | Record<string, string>): [string, string][] {
  return Array.isArray(values) ? numbersIn(values).map(value => [String(value), String(value)]) : Object.entries(values)
}

/**
 * The clips of a message.
 *
 * @param id its name
 * @param message it
 * @returns the clips
 */
export function clipsOf(id: string, message: Message): Clip[] {
  const { words, values, otherwise } = message
  const all = values === undefined
    ? [{ name: id, words }]
    : spokenValues(values).map(([value, spoken]) => ({ name: `${id}.${value}`, words: words.replace('{value}', spoken) }))

  return otherwise === undefined ? all : [...all, { name: `${id}.other`, words: otherwise }]
}

/**
 * The number recorded that is nearest to one.
 *
 * @param ranges the numbers recorded
 * @param value the number
 * @returns the nearest, or undefined when it is more than the most of them
 */
function nearest(ranges: readonly Numbers[], value: number): number | undefined {
  const all = numbersIn(ranges)
  const closer = (best: number, one: number): number => (Math.abs(one - value) < Math.abs(best - value) ? one : best)

  return value <= Math.max(...all) + ranges.at(-1)!.step / 2 ? all.reduce(closer) : undefined
}

/**
 * The value recorded that says one.
 *
 * @param values the values recorded
 * @param value the value
 * @returns it, or undefined when none does
 */
function recordedValue(values: Numbers[] | Record<string, string>, value: string | number): string | number | undefined {
  if (Array.isArray(values)) {
    return nearest(values, Number(value))
  }

  return Object.hasOwn(values, value) ? value : undefined
}

/**
 * The clip that says a message.
 *
 * @param id the message's name
 * @param message it
 * @param value its value
 * @returns the clip's name, or null when there is none for the value
 */
export function clipFor(id: string, message: Message, value: string | number): string | null {
  if (message.values === undefined) {
    return id
  }
  const other = message.otherwise === undefined ? null : `${id}.other`
  const recorded = recordedValue(message.values, value)

  return recorded === undefined ? other : `${id}.${recorded}`
}
