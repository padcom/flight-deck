// Parameters put into a firmware file (.apj), as the defaults of the vehicle it is written to.
import { deflateSync, inflateSync } from 'node:zlib'
import type { FtpData } from '@flight-deck/contract'
import { withDefaults } from '@flight-deck/firmware'
import { refusal } from './outcomes'

/** The most an image may be (bytes). */
const MOST = 33_554_432

/**
 * Puts parameters into a firmware file.
 *
 * @param file the file's text
 * @param params the parameters' file
 * @returns the file with them, or why not
 */
export function firmwareWithDefaults(file: string, params: string): FtpData {
  try {
    const apj = JSON.parse(file) as { image: string }
    const image = withDefaults(inflateSync(Buffer.from(apj.image, 'base64'), { maxOutputLength: MOST }), params)
    const made = { ...apj, image: deflateSync(image).toString('base64') }

    return { ok: true, data: new TextEncoder().encode(JSON.stringify(made, null, 4)) }
  } catch (error) {
    const why = (error as Error).message
    const known = ['noRoom', 'tooLong'].includes(why)

    return refusal(known ? `firmware.reason.${why}` : 'firmware.reason.notFirmware') as Extract<FtpData, { ok: false }>
  }
}
