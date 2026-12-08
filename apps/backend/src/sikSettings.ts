// The settings a SiK radio lists, and what each can be, as an RFD radio says. From Mission Planner's SikRadio/RFD900.cs.
import type { SikSetting } from '@flight-deck/contract'

/** A setting in a line of ATI5 (and of ATI5?, which has a type, a range and options too), after a node's number. */
const SETTING = new RegExp([
  String.raw`^(?:\[\d+\]\s*)?(?<kind>[A-Z])(?<number>\d+):\s*(?<name>[A-Za-z][\w/&]*)\s*(?:\(\w*\))?`,
  String.raw`(?:\[(?<min>-?\d+)\.\.(?<max>-?\d+)\])?\s*=\s*(?<value>-?\d+)\s*(?:\{(?<options>[^}]*)\})?$`,
].join(''), 'u')

/** A place that has no setting. */
const RESERVED = 'RESERVED'

/**
 * How much of an option's number the setting's value is: speeds are in thousands.
 *
 * @param name the setting
 * @param numbers the options
 * @param value the setting's value
 * @returns the factor
 */
function factorOf(name: string, numbers: readonly number[], value: number): number {
  const like = [!numbers.includes(value), value !== 0, numbers.some(number => Math.trunc(number / 1000) === value)].every(Boolean)
  const thousands = name === 'SERIAL_SPEED' ? numbers.every(number => number >= 1000) : like

  return thousands ? 0.001 : 1
}

/**
 * The values of options that are words: from the least on, or the least and the most.
 *
 * @param words the options
 * @param range what the setting can be
 * @returns the choices; none when they don't fit
 */
function wordChoices(words: readonly string[], range: readonly [number, number]): { value: number, label: string }[] {
  const fits = [2, range[1] - range[0] + 1].includes(words.length)

  return fits ? words.map((label, i) => ({ value: words.length === 2 ? range[i]! : range[0] + i, label })) : []
}

/**
 * What a setting can be.
 *
 * @param setting the setting
 * @param options its options, as listed
 * @param range its range
 * @returns the choices; none when none are listed
 */
function choicesOf(setting: SikSetting, options: string, range: readonly [number, number]): { value: number, label: string }[] {
  const words = options.split(',').map(word => word.trim()).filter(word => word !== '')
  const numbers = words.map(Number)

  if (words.length === 0 || numbers.some(number => !Number.isInteger(number))) {
    return wordChoices(words, range)
  }
  const factor = factorOf(setting.name, numbers, setting.value)

  return words.map((label, i) => ({ value: Math.trunc(numbers[i]! * factor), label }))
}

/**
 * A setting, with what it can be.
 *
 * @param setting the setting
 * @param range its range
 * @param options its options, as listed
 * @returns it
 */
function ranged(setting: SikSetting, range: [number, number], options: string | undefined): SikSetting {
  const choices = choicesOf(setting, options ?? '', range)

  return { ...setting, range, ...choices.length === 0 ? {} : { choices } }
}

/**
 * The setting of a line.
 *
 * @param line the line
 * @returns the setting, or null when it is of none
 */
function settingOf(line: string): SikSetting | null {
  const found = SETTING.exec(line.trim())
  if (found === null) {
    return null
  }
  const { kind, number, name, value, min, max, options } = found.groups!
  const setting = { id: kind === 'S' ? Number(number) : `${kind}${number}`, name: name!, value: Number(value) }

  return min === undefined ? setting : ranged(setting, [Number(min), Number(max)], options)
}

/**
 * The settings a radio listed.
 *
 * @param text the answer of ATI5
 * @returns the settings
 */
export function settingsOf(text: string): SikSetting[] {
  return text.split('\n').map(line => settingOf(line)).filter(setting => setting !== null).filter(({ name }) => name !== RESERVED)
}

/**
 * Settings, with what each can be.
 *
 * @param settings the settings
 * @param known the same or some of them, with that
 * @returns them
 */
export function withRanges(settings: readonly SikSetting[], known: readonly SikSetting[]): SikSetting[] {
  return settings.map(setting => {
    const { range, choices } = known.find(({ id, name }) => id === setting.id && name === setting.name) ?? {}

    return { ...setting, ...range ? { range } : {}, ...choices ? { choices } : {} }
  })
}
