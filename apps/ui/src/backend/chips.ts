// What ArduPilot's parameter descriptions leave unsaid of chips: the AT7456E, which most boards draw their OSD with, is chosen by
// the name of the MAX7456 it takes the place of. Pure.
import type { Metadata, ParamMeta } from '@flight-deck/param-metadata'

/** The parameters that choose the OSD's chip. */
const OSD_TYPES = ['OSD_TYPE', 'OSD_TYPE2']

/** The chip ArduPilot names, and it with the one that works the same. */
const [MAX, BOTH] = ['MAX7456', 'MAX7456 / AT7456E']

/**
 * A parameter's description with the chip named in its choices, and in the words a search looks in.
 *
 * @param meta the description
 * @returns the description
 */
function named(meta: ParamMeta): ParamMeta {
  const values = Object.entries(meta.values ?? {}).map(([value, name]) => [value, name === MAX ? BOTH : name])

  return { ...meta, values: Object.fromEntries(values), longDescription: `${meta.longDescription ?? ''} (${BOTH})`.trim() }
}

/**
 * The parameters' descriptions with the AT7456E named where it is chosen.
 *
 * @param metadata the descriptions
 * @returns the descriptions
 */
export function withChips(metadata: Metadata): Metadata {
  const entries = OSD_TYPES.flatMap(name => {
    const meta = metadata.get(name)

    return meta !== undefined && Object.values(meta.values ?? {}).includes(MAX) ? [[name, named(meta)] as const] : []
  })

  return new Map([...metadata, ...entries])
}
