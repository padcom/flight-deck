// An .apj file: JSON with the board it is for, and the image (zlib, in base64). Unpacking those needs what a pure package has
// not, so whoever calls gives it.

/** A firmware file. */
export interface Apj {
  /** The board it is for (the bootloader's board id). */
  boardId: number
  /** What it is for, in its own words (`CubeOrange`). */
  summary: string
  /** The commit it was built from. */
  git: string
  /** The image, unpacked, filled to whole words with 0xFF. */
  image: Uint8Array
}

/** Why a file is no firmware that can be written. */
export type ApjFault = 'notFirmware' | 'damaged' | 'externalFlash'

/** A file that cannot be written. */
export class ApjError extends Error {
  /**
   * A fault.
   *
   * @param fault what is wrong
   */
  constructor(readonly fault: ApjFault) {
    super(`the firmware file cannot be used: ${fault}`)
    this.name = 'ApjError'
  }
}

/** The names of the file's values that are used. */
interface RawApj {
  magic: string
  board_id: number
  image: string
  image_size: number
  extf_image_size?: number
  summary?: string
  git_identity?: string
}

/**
 * Whether a value is the file's object, with what is needed in it.
 *
 * @param value the value
 * @returns true when it is
 */
function isRaw(value: unknown): value is RawApj {
  const { magic, board_id: board, image, image_size: size } = Object(value) as Record<string, unknown>

  return magic === 'APJFWv1' && typeof image === 'string' && [board, size].every(Number.isInteger)
}

/**
 * A text as JSON.
 *
 * @param text the text
 * @returns the value, or null when it is none
 */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * The file's object.
 *
 * @param text the file
 * @returns the object
 */
function rawOf(text: string): RawApj {
  const value = parsed(text)
  if (!isRaw(value)) {
    throw new ApjError('notFirmware')
  }

  return value
}

/**
 * The image, unpacked.
 *
 * @param packed the image as the file has it
 * @param unpack base64, then zlib
 * @returns the bytes
 */
function unpacked(packed: string, unpack: (packed: string) => Uint8Array): Uint8Array {
  try {
    return unpack(packed)
  } catch {
    throw new ApjError('damaged')
  }
}

/**
 * An image filled to whole words.
 *
 * @param image the image
 * @returns the image, with 0xFF after it
 */
export function wholeWords(image: Uint8Array): Uint8Array {
  const whole = new Uint8Array(Math.ceil(image.length / 4) * 4).fill(0xFF)
  whole.set(image)

  return whole
}

/**
 * Reads an .apj file.
 *
 * @param text the file
 * @param unpack unpacks the image: base64, then zlib
 * @returns the firmware; throws an ApjError
 */
export function readApj(text: string, unpack: (packed: string) => Uint8Array): Apj {
  const raw = { extf_image_size: 0, summary: '', git_identity: '', ...rawOf(text) }
  if (Number(raw.extf_image_size) > 0) {
    throw new ApjError('externalFlash')
  }
  const image = unpacked(raw.image, unpack)
  if (image.length === 0 || image.length !== raw.image_size) {
    throw new ApjError('damaged')
  }

  return { boardId: raw.board_id, summary: raw.summary, git: raw.git_identity, image: wholeWords(image) }
}
