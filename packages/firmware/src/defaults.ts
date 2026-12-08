// Putting parameters into a firmware file, as the defaults of a vehicle it is written to (ArduPilot's apj_tool).

/** What the part of an image that is for them begins with. */
const MAGIC = Uint8Array.of(...[...'PARMDEF'].map(c => c.charCodeAt(0)), 0x55, 0x37, 0xF4, 0xA0, 0x38, 0x5D, 0x48, 0x5B)

/** Why they can't be put there. */
export type DefaultsFault = 'noRoom' | 'tooLong'

/** That they can't be put there. */
export class DefaultsError extends Error {
  /**
   * It.
   *
   * @param fault why
   */
  constructor(readonly fault: DefaultsFault) {
    super(fault)
  }
}

/**
 * Where bytes are in others.
 *
 * @param all the others
 * @param part the bytes
 * @returns where, or -1
 */
function placeOf(all: Uint8Array, part: Uint8Array): number {
  return all.findIndex((_, at) => part.every((byte, i) => all[at + i] === byte))
}

/**
 * Puts parameters into an image.
 *
 * @param image the image
 * @param params the parameters' file
 * @returns the image with them
 */
export function withDefaults(image: Uint8Array, params: string): Uint8Array {
  const at = placeOf(image, MAGIC)
  if (at < 0) {
    throw new DefaultsError('noRoom')
  }
  const text = new TextEncoder().encode(params.replaceAll('\r', ''))
  // (a copy of its own: a Buffer's slice shares its memory, which may begin elsewhere)
  const made = Uint8Array.from(image)
  const view = new DataView(made.buffer)
  // The room there is, how much of it is taken, and what takes it.
  const [room, length] = [at + MAGIC.length, at + MAGIC.length + 2]
  if (text.length > view.getUint16(room, true)) {
    throw new DefaultsError('tooLong')
  }
  view.setUint16(length, text.length, true)
  made.set(text, length + 2)

  return made
}
