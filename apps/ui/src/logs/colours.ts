// The colours of graphs.

/** The colours, told apart on the dark ground. */
export const COLOURS = ['#4cc9f0', '#f4a261', '#62e3a6', '#f72585', '#ffd166', '#b392f0', '#ff6b6b', '#90be6d']

/**
 * The colour of a graph.
 *
 * @param i which
 * @returns the colour
 */
export const colourOf = (i: number): string => COLOURS[i % COLOURS.length]!
