// Tuning a multicopter: the sliders of Mission Planner's Basic Tuning, each of one parameter and those that go with it, and roll
// and pitch changed together (Extended Tuning). Pure.

/** A slider. */
export interface Slider {
  /** Its name, in the messages. */
  id: string
  /** Its parameter. */
  name: string
  /** The least. */
  min: number
  /** The most. */
  max: number
  /** A step. */
  step: number
  /** The parameters that go with it, and how many times as much each is. */
  also: Readonly<Record<string, number>>
}

/** The sliders there are. Climbing is called otherwise since ArduPilot 4.7, and is in other units. */
const SLIDERS: readonly Slider[] = [
  { id: 'feel', name: 'ATC_INPUT_TC', min: 0, max: 0.5, step: 0.01, also: {} },
  {
    id: 'rollPitch', name: 'ATC_RAT_RLL_P', min: 0.08, max: 0.4, step: 0.005,
    also: { ATC_RAT_RLL_I: 1, ATC_RAT_PIT_P: 1, ATC_RAT_PIT_I: 1 },
  },
  { id: 'hover', name: 'MOT_THST_HOVER', min: 0.2, max: 0.8, step: 0.01, also: {} },
  { id: 'climb', name: 'PSC_ACCZ_P', min: 0.3, max: 1, step: 0.01, also: { PSC_ACCZ_I: 2 } },
  { id: 'climb', name: 'PSC_D_ACC_P', min: 0.03, max: 0.1, step: 0.001, also: { PSC_D_ACC_I: 2 } },
]

/**
 * The sliders a vehicle has.
 *
 * @param has whether it has a parameter
 * @returns the sliders
 */
export function slidersOf(has: (name: string) => boolean): Slider[] {
  return SLIDERS.filter(({ name }) => has(name))
}

/**
 * What a slider makes of its parameters.
 *
 * @param slider the slider
 * @param value where it is
 * @returns the parameters and their values
 */
export function slid(slider: Slider, value: number): [string, number][] {
  const all = Object.entries({ [slider.name]: 1, ...slider.also })

  return all.map(([name, times]) => [name, Number((value * times).toFixed(6))])
}

/**
 * Whether a value is about to be more than doubled.
 *
 * @param facts what is known of the parameter: its value, and the one to write
 * @param facts.vehicle its value
 * @param facts.draft the one to write
 * @returns true when it is
 */
export function isDoubled({ vehicle, draft }: { vehicle?: number | undefined, draft: number | null }): boolean {
  return draft !== null && vehicle !== undefined && draft > vehicle * 2
}

/** What is roll's in a name is pitch's in the other's. */
const PAIRS: readonly (readonly [RegExp, string])[] = [
  [/_RLL_/u, '_PIT_'],
  [/_PIT_/u, '_RLL_'],
  [/_(?<a>ACC|ACCEL|RATE)_R_MAX$/u, '_$<a>_P_MAX'],
  [/_(?<a>ACC|ACCEL|RATE)_P_MAX$/u, '_$<a>_R_MAX'],
]

/**
 * The parameter that goes with one: pitch's with roll's, roll's with pitch's.
 *
 * @param name the parameter
 * @returns the other, or null for one that is neither
 */
export function pairOf(name: string): string | null {
  const pair = PAIRS.find(([own]) => own.test(name))

  return pair === undefined ? null : name.replace(pair[0], pair[1])
}

/**
 * Whether roll and pitch are the same in all parameters.
 *
 * @param values the parameters' values
 * @returns true when they are
 */
export function alike(values: ReadonlyMap<string, number>): boolean {
  return [...values].every(([name, value]) => {
    const other = values.get(pairOf(name) ?? name)

    return other === undefined || Math.abs(other - value) < 1e-6
  })
}
