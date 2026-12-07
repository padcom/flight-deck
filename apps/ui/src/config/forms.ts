// The form of a Setup or Config page: a group of the vehicle's parameters (groups.ts), or what Mission Planner's screen has
// (specs/config), of the parameters the vehicle has.
import type { ParamStore } from '../backend/params'
import { type PageDescriptor, describePage } from './descriptor'
import { groupPage } from './groups'
import { paramSpecOf } from './specs'

/**
 * A page's form.
 *
 * @param id the page
 * @param screen Mission Planner's screen of it
 * @param params the vehicle's parameters
 * @returns the form; undefined for a page that is none
 */
export function pageForm(id: string, screen: string, params: Pick<ParamStore, 'has' | 'values'>): PageDescriptor | undefined {
  const spec = paramSpecOf(screen)
  const own = spec === undefined ? undefined : describePage(spec, name => params.has(name))

  return groupPage(id, screen, params.values.value.keys()) ?? own
}
