// Fuzzy matching: the letters typed are looked for in a name in their order, with anything between them (fencrad in
// FENCE_RADIUS). What is found is worth more the fewer pieces it is in, and a piece that starts a word is worth more than one
// inside a word.

/** Fewer letters than this match too much to be looked for this way. */
const MIN_LETTERS = 3

/** What a new piece costs where a word starts, and inside a word. */
const AT_WORD = 1
const IN_WORD = 2

/** The letters with a stroke, which is no accent that could be taken away. */
const STROKES: Readonly<Record<string, string>> = { ł: 'l', đ: 'd', ø: 'o' }

/**
 * The letters and digits of a text, in lower case, without accents.
 *
 * @param text any text
 * @returns them
 */
function lettersOf(text: string): string {
  return text.normalize('NFD').toLowerCase().replaceAll(/[łđø]/gu, c => STROKES[c]!).replaceAll(/[^\p{L}\p{N}]/gu, '')
}

/**
 * What it costs to begin a piece at each letter of a text.
 *
 * @param text the text
 * @returns the costs, one for each letter or digit
 */
function startsOf(text: string): number[] {
  return text.split(/[^\p{L}\p{M}\p{N}]+/u)
    .flatMap(word => Array.from(lettersOf(word), (_, i) => (i === 0 ? AT_WORD : IN_WORD)))
}

/** The name looked in: its letters, and what a piece costs to begin at each. */
interface Name {
  letters: string
  starts: number[]
}

/**
 * The costs once one more letter typed is found, by where in the name it is.
 *
 * @param before the costs with the letter before it found at each place
 * @param letter the letter
 * @param name the name
 * @returns the costs (Infinity where the letter isn't)
 */
function follow(before: readonly number[], letter: string, name: Name): number[] {
  let apart = Infinity

  return before.map((_, at) => {
    const next = before[at - 1] ?? Infinity
    const cost = Math.min(next, apart + name.starts[at]!)
    apart = Math.min(apart, next)

    return name.letters[at] === letter ? cost : Infinity
  })
}

/**
 * How badly a query matches a name: its letters, in order, with anything between them.
 *
 * @param query what is typed
 * @param text the name
 * @returns the cost (0: in one piece, where a word starts), or null when it doesn't match, or too loosely to be meant
 */
export function fuzzyCost(query: string, text: string): number | null {
  const [first = '', ...rest] = lettersOf(query)
  const name = { letters: lettersOf(text), starts: startsOf(text) }
  // the first piece costs nothing where a word starts
  let costs = name.starts.map((cost, at) => (name.letters[at] === first ? (cost === AT_WORD ? 0 : IN_WORD) : Infinity))
  rest.forEach(letter => {
    costs = follow(costs, letter, name)
  })
  const best = Math.min(...costs)
  const length = rest.length + 1

  return length >= MIN_LETTERS && best <= Math.floor(length / 2) ? best : null
}
