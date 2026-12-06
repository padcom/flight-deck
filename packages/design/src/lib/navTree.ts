// What a navigation with search shows (SearchNav.vue), apart from the DOM: a tree of places as rows, each with its depth, kept by
// a search. A place whose words have the search in them is kept with every place under it; a place under which one is kept is
// kept too, so a match is never seen without the places it is in.

/** A place of the tree. */
export interface NavNode {
  /** What `select` says when it is chosen; unique in the tree. */
  id: string
  /** Its words. */
  label: string
  /** The places under it, in order. */
  children?: readonly NavNode[]
}

/** A place as a row of the list. */
export interface NavRow {
  /** The place's id. */
  id: string
  /** Its words. */
  label: string
  /** How deep it is: 0 for a place at the top. */
  depth: number
}

/**
 * The rows of a place and of the places under it, as the search keeps them.
 *
 * @param node the place
 * @param query the search, lower case ('' keeps everything)
 * @param depth the place's depth
 * @returns the rows
 */
function rowsOf(node: NavNode, query: string, depth: number): NavRow[] {
  const own = node.label.toLocaleLowerCase().includes(query)
  const inner = (node.children ?? []).flatMap(child => rowsOf(child, own ? '' : query, depth + 1))

  return own || inner.length > 0 ? [{ id: node.id, label: node.label, depth }, ...inner] : []
}

/**
 * The rows of a tree, in order, as a search keeps them (case and the spaces around it do not count).
 *
 * @param nodes the places at the top
 * @param query the search
 * @returns the rows
 */
export function navRows(nodes: readonly NavNode[], query: string): NavRow[] {
  const q = query.trim().toLocaleLowerCase()

  return nodes.flatMap(node => rowsOf(node, q, 0))
}
