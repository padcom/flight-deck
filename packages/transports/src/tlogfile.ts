// The file-system half of recording and playing back `.tlog` files: a recording into a file, and a file indexed for
// playback (the recorder, the reader and the player are in @flight-deck/mavlink).
import { type FileHandle, open } from 'node:fs/promises'
import {
  TlogFile, type TlogOptions, TlogReader, TlogRecorder, type TlogRecorderOptions, type TlogSink,
} from '@flight-deck/mavlink'
import { FileSource } from './file'

/** A sink that is a file. */
export class TlogFileSink implements TlogSink {
  /**
   * A sink writing to an open file.
   *
   * @param file the file
   */
  constructor(readonly file: FileHandle) {}

  /**
   * Writes the next bytes of the recording.
   *
   * @param bytes the bytes
   */
  async write(bytes: Uint8Array): Promise<void> {
    await this.file.write(bytes)
  }

  /** Closes the file. */
  async close(): Promise<void> {
    await this.file.close()
  }
}

/**
 * Opens (creates, or empties) the file at `path` and records into it; `append` adds to a file that is there instead.
 *
 * @param path the file's path
 * @param options when the recording is written
 * @param append whether to add to the file
 * @returns the recorder
 */
export async function createTlog(path: string, options: TlogRecorderOptions = {}, append = false): Promise<TlogRecorder> {
  const file = await open(path, append ? 'a' : 'w')

  return new TlogRecorder(new TlogFileSink(file), options)
}

/**
 * Opens the recording at `path` and indexes it (reads it through once). Close it when done.
 *
 * @param path the file's path
 * @param options how it is read
 * @returns the indexed recording
 */
export async function openTlog(path: string, options: TlogOptions = {}): Promise<TlogFile> {
  const source = new FileSource(await open(path))
  const index = new TlogFile(path, source, new TlogReader(options))
  try {
    await index.scan()
  } catch (error) {
    await source.close()
    throw error
  }

  return index
}
