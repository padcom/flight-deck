// What an output of the vehicle is for (SERVOn_FUNCTION), asked the other way round: which output has a function. Pure.

/** The outputs there may be. */
const OUTPUTS = Array.from({ length: 32 }, (_, i) => i + 1)

/** A parameter's value; undefined when the vehicle has it not. */
type ValueOf = (name: string) => number | undefined

/**
 * The parameter of an output's function.
 *
 * @param output the output
 * @returns its name
 */
export const functionOf = (output: number): string => `SERVO${output}_FUNCTION`

/**
 * The outputs the vehicle has.
 *
 * @param valueOf the parameters
 * @returns their numbers
 */
export function outputsOf(valueOf: ValueOf): number[] {
  return OUTPUTS.filter(output => valueOf(functionOf(output)) !== undefined)
}

/**
 * The outputs with a function.
 *
 * @param what the function
 * @param valueOf the parameters
 * @returns their numbers
 */
export function outputsWith(what: number, valueOf: ValueOf): number[] {
  return OUTPUTS.filter(output => valueOf(functionOf(output)) === what)
}

/**
 * What gives a function to an output, and takes it from those that had it.
 *
 * @param what the function
 * @param to the output; 0 for none
 * @param valueOf the parameters
 * @returns the parameters to change
 */
export function picked(what: number, to: number, valueOf: ValueOf): [string, number][] {
  const away = outputsWith(what, valueOf).filter(output => output !== to)

  const given: [string, number][] = to === 0 ? [] : [[functionOf(to), what]]

  return [...away.map((output): [string, number] => [functionOf(output), 0]), ...given]
}
