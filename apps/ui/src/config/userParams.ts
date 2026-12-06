// Which parameters the User Params page offers to add for what is typed. Pure.

/** How many are offered at most. */
export const OFFERED_MAX = 24

/**
 * The parameters to offer: those whose name has the text, those that begin with it first.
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
  const found = names.filter(name => name.includes(text) && !chosen.includes(name)).sort()

  return [...found.filter(name => name.startsWith(text)), ...found.filter(name => !name.startsWith(text))].slice(0, OFFERED_MAX)
}
