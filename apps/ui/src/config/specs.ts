// The screen specs of Mission Planner's Setup and Config pages (specs/config, made by tools/mp-extract), built into the app, and
// the pages they give for a vehicle: those with at least one parameter it has.
import { type PageDescriptor, type ScreenSpec, describePage, paramsOf } from './descriptor'

/** Every spec, by file. */
const FILES = import.meta.glob<ScreenSpec>('../../../../specs/config/*.json', { eager: true, import: 'default' })

/** Every spec, by screen name. */
export const SPECS: readonly ScreenSpec[] = Object.values(FILES).sort((a, b) => a.name.localeCompare(b.name, 'en'))

/**
 * The pages for a vehicle: the specs that give it at least one parameter, in name order.
 *
 * @param has whether the vehicle has a parameter
 * @param specs the specs
 * @returns the pages
 */
export function pagesFor(has: (name: string) => boolean, specs: readonly ScreenSpec[] = SPECS): PageDescriptor[] {
  return specs.map(spec => describePage(spec, has)).filter(page => paramsOf(page).length > 0)
}
