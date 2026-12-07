// Which parameters the User Params page offers to add for what is typed. Pure.
import { fuzzyCost } from '@flight-deck/fuzzy'

/** How many are offered at most. */
export const OFFERED_MAX = 24

/**
 * The parameters to offer: those whose name begins with the text, then has it, then has its letters in their order.
 *
 * @param query what is typed
 * @param names the vehicle's parameters
 * @param chosen those on the page already
 * @returns the names, none while nothing is typed
 */
export function matching(query: string, names: readonly string[], chosen: readonly string[]): string[] {
  const text = query.trim().toUpperCase()
  if (text === '') {
    return []
  }
  const rank = (name: string): number => {
    const at = name.indexOf(text)

    return at < 0 ? 2 + (fuzzyCost(text, name) ?? Infinity) : Math.min(at, 1)
  }

  return names.filter(name => !chosen.includes(name))
    .map(name => ({ name, rank: rank(name) }))
    .filter(one => one.rank < Infinity)
    .toSorted((a, b) => a.rank - b.rank || (a.name < b.name ? -1 : 1))
    .slice(0, OFFERED_MAX)
    .map(one => one.name)
}
