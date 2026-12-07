// The ready-made graphs: Mission Planner's (its graphs/*.xml), those whose functions Flight Deck has. Each says what it shows in
// several ways, for different logs: the first whose fields a log has is taken.
import type { LogTableInfo } from '@flight-deck/contract'
import all from './readyGraphs.json'

/** A graph a log can show. */
export interface Ready {
  /** Its name, with the group it is in (`Attitude/Roll and Pitch`). */
  name: string
  /** What is graphed. */
  expressions: readonly string[]
}

/** A field in an expression. */
const FIELD = /(?<table>[A-Za-z]\w*(?:\[\d+\])?)\.(?<field>[A-Za-z]\w*)/gu

/**
 * The graphs that a log can show.
 *
 * @param tables the log's tables
 * @returns the graphs, by name
 */
export function readyFor(tables: readonly LogTableInfo[]): Ready[] {
  const fields = new Set(tables.flatMap(table => table.fields
    .filter(field => !field.text)
    .flatMap(field => [`${table.name}.${field.name}`, `${table.name.replace(/\[0\]$/u, '')}.${field.name}`])))
  const has = (expression: string): boolean => [...expression.matchAll(FIELD)].every(([field]) => fields.has(field))

  return all.flatMap(({ name, sets }) => {
    const expressions = sets.find(set => set.every(has))

    return expressions === undefined ? [] : [{ name, expressions }]
  })
}
