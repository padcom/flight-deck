// Changing the vehicle's files by MAVLink FTP: writing one (created, written a piece at a time, and checked by its CRC-32),
// removing, renaming, and making directories.
import { Crc32 } from '@flight-deck/mavlink'
import { FTP_MAX_DATA, type FtpClient, FtpError, FtpOpcode, errorOfNack } from './ftp'

/**
 * Asks for something that is answered with an Ack.
 *
 * @param client the client
 * @param opcode what
 * @param path the path, as it is sent
 * @param session the session
 */
async function ask(client: FtpClient, opcode: number, path: string, session = 0): Promise<void> {
  const data = new TextEncoder().encode(path)
  if (data.length > FTP_MAX_DATA) {
    throw new FtpError('FTP_PROTOCOL', `the path is ${data.length} bytes: at most ${FTP_MAX_DATA}`)
  }
  const answer = await client.call(opcode, session, 0, { data, size: data.length })
  if (answer.opcode === FtpOpcode.NACK) {
    throw errorOfNack(path.replace('\0', ' to '), answer)
  }
}

/**
 * Writes the pieces of a file that is open.
 *
 * @param client the client
 * @param bytes the file
 * @param progress called with the bytes written
 */
async function writePieces(client: FtpClient, bytes: Uint8Array, progress: (bytes: number) => void): Promise<void> {
  for (let at = 0; at < bytes.length; at += FTP_MAX_DATA) {
    const data = bytes.subarray(at, at + FTP_MAX_DATA)
    // eslint-disable-next-line no-await-in-loop -- one piece after the other
    const answer = await client.call(FtpOpcode.WRITE_FILE, client.session, at, { data, size: data.length })
    if (answer.opcode === FtpOpcode.NACK) {
      throw errorOfNack(`writing at ${at}`, answer)
    }
    progress(at + data.length)
  }
}

/**
 * The CRC-32 of a file, as the vehicle has it.
 *
 * @param client the client
 * @param path the file
 * @returns the CRC, or null from a vehicle that cannot say it
 */
async function crcOf(client: FtpClient, path: string): Promise<number | null> {
  try {
    return await client.calcCrc32(path)
  } catch (error) {
    if (error instanceof FtpError && error.code === 'FTP_UNKNOWN_COMMAND') {
      return null
    }
    throw error
  }
}

/**
 * Writes a file, without a look at what came of it.
 *
 * @param client the client
 * @param path the file
 * @param bytes what it holds
 * @param progress called with the bytes written
 */
export async function putFile(
  client: FtpClient, path: string, bytes: Uint8Array, progress: (bytes: number) => void,
): Promise<void> {
  await client.reset()

  try {
    await ask(client, FtpOpcode.CREATE_FILE, path, client.session)
    await writePieces(client, bytes, progress)
  } finally {
    await client.terminate()
  }
}

/**
 * Writes a file (one that is there is replaced), and checks it by its CRC-32. A vehicle that cannot say that is believed.
 *
 * @param client the client
 * @param path the file
 * @param bytes what it holds
 * @param progress called with the bytes written
 */
export async function writeFile(
  client: FtpClient, path: string, bytes: Uint8Array, progress: (bytes: number) => void = () => undefined,
): Promise<void> {
  await putFile(client, path, bytes, progress)
  const own = new Crc32()
  own.update(bytes)

  if (![own.crc, null].includes(await crcOf(client, path))) {
    throw new FtpError('FTP_DIFFERS', `${path} is not what was written`)
  }
}

/**
 * Removes a file, or a directory that is empty.
 *
 * @param client the client
 * @param path it
 * @param directory whether it is a directory
 * @returns when it is gone
 */
export function removePath(client: FtpClient, path: string, directory: boolean): Promise<void> {
  return ask(client, directory ? FtpOpcode.REMOVE_DIRECTORY : FtpOpcode.REMOVE_FILE, path)
}

/**
 * Removes a file, or a directory and all that is in it.
 *
 * @param client the client
 * @param path it
 * @param directory whether it is a directory
 */
export async function removeTree(client: FtpClient, path: string, directory: boolean): Promise<void> {
  const entries = directory ? await client.listDirectory(path) : []

  for (const { name, directory: folder } of entries.filter(entry => !['', '.', '..'].includes(entry.name))) {
    // eslint-disable-next-line no-await-in-loop -- one after the other
    await removeTree(client, `${path}/${name}`, folder)
  }
  await removePath(client, path, directory)
}

/**
 * Makes a directory.
 *
 * @param client the client
 * @param path the directory
 * @returns when it is there
 */
export function makeDirectory(client: FtpClient, path: string): Promise<void> {
  return ask(client, FtpOpcode.CREATE_DIRECTORY, path)
}

/**
 * Renames a file or a directory.
 *
 * @param client the client
 * @param from what it is called
 * @param to what it is to be called
 * @returns when it is
 */
export function renamePath(client: FtpClient, from: string, to: string): Promise<void> {
  return ask(client, FtpOpcode.RENAME, `${from}\0${to}`)
}
