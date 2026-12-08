// What follows a parameter's number in the list, from the metadata alone (no DOM).
import { type ParamMeta, numberText } from '@flight-deck/param-metadata'

/**
 * The name of a value.
 *
 * @param meta what is known of the parameter
 * @param value the value
 * @returns its name, or undefined when it has none (or the parameter is made of bits: there a value is not one thing)
 */
function nameOf(meta: ParamMeta, value: number): string | undefined {
  return meta.bits === undefined ? meta.values?.[numberText(value)] : undefined
}

/**
 * What a value stands for: its name (1 is "Enabled"), else the unit it is in, as the vehicle stores it.
 *
 * @param meta what is known of the parameter, if anything
 * @param value the value
 * @returns the words, or '' for neither
 */
export function valueWords(meta: ParamMeta | undefined, value: number): string {
  return meta === undefined ? '' : nameOf(meta, value) ?? meta.units ?? ''
}
