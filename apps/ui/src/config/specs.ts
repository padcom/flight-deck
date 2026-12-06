// The screen specs of Mission Planner's Setup and Config pages (specs/config, made by tools/mp-extract), built into the app with
// their hand edits (specs/overrides, overrides.ts) applied, and the spec of a page's screen.
import { type ScreenSpec, describePage, paramsOf } from './descriptor'
import { type SpecOverrides, withOverrides } from './overrides'

/** Every spec, by file. */
const FILES = import.meta.glob<ScreenSpec>('../../../../specs/config/*.json', { eager: true, import: 'default' })

/** Every overrides file, by file. */
const OVERRIDES = import.meta.glob<SpecOverrides>('../../../../specs/overrides/*.json', { eager: true, import: 'default' })

/** The overrides by screen. */
const OVERRIDES_BY_SCREEN = new Map(Object.values(OVERRIDES).map(o => [o.screen, o]))

/** Every spec, overrides applied, by screen name. */
export const SPECS: readonly ScreenSpec[] = Object.values(FILES)
  .map(spec => withOverrides(spec, OVERRIDES_BY_SCREEN.get(spec.name)))
  .sort((a, b) => a.name.localeCompare(b.name, 'en'))

/** The screens the overrides are for. */
export const OVERRIDDEN: readonly string[] = [...OVERRIDES_BY_SCREEN.keys()]

/**
 * The spec of a screen (case ignored: MP's ConfigHWESP8266 is in ConfigHWesp8266.Designer.cs).
 *
 * @param screen the screen's class
 * @param specs the specs
 * @returns the spec, if there is one
 */
export function specOf(screen: string, specs: readonly ScreenSpec[] = SPECS): ScreenSpec | undefined {
  const name = screen.toLowerCase()

  return specs.find(spec => spec.name.toLowerCase() === name)
}

/**
 * The spec of a screen when it is a parameter page: one that gives parameter rows to a vehicle that has every parameter.
 *
 * @param screen the screen's class
 * @returns the spec, or undefined for a screen that has none or whose spec has no parameter rows
 */
export function paramSpecOf(screen: string): ScreenSpec | undefined {
  const spec = specOf(screen)

  return spec !== undefined && paramsOf(describePage(spec, () => true)).length > 0 ? spec : undefined
}
