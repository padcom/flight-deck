// Files as byte streams (Pikoc's `std/fs` `FileStream`), and a file read from anywhere (what `TlogFile` reads).
import { type FileHandle, open } from 'node:fs/promises'
import type { ByteStream, TlogSource } from '@flight-deck/mavlink'

/**
 * Closes a file, ignoring a failure.
 *
 * @param file the file, if any
 */
async function closeQuietly(file: FileHandle | null): Promise<void> {
  try {
    await file?.close()
  } catch {
    // closed already, or gone: nothing to do
  }
}

/**
 * A file read as a `ByteStream`, `chunkSize` bytes at a time: a recording for protocol code to replay. Writes are
 * discarded, so that code can still answer.
 */
export class FileStream implements ByteStream {
  private file: FileHandle | null = null
  private ended = false

  /**
   * A stream of the file at `path` (opened at the first read).
   *
   * @param path the file's path
   * @param chunkSize the most bytes a read gives
   */
  constructor(readonly path: string, private readonly chunkSize = 65_536) {}

  /**
   * The next chunk of the file.
   *
   * @returns the bytes, or null at the end (which closes the file)
   */
  async read(): Promise<Uint8Array | null> {
    if (this.ended) {
      return null
    }
    this.file ??= await open(this.path)
    const buffer = new Uint8Array(this.chunkSize)
    const { bytesRead } = await this.file.read(buffer, 0, this.chunkSize, null)
    if (bytesRead === 0) {
      this.close()

      return null
    }

    return buffer.slice(0, bytesRead)
  }

  /**
   * Discards what is written (a recording is not written to).
   *
   * @returns when done
   */
  write(): Promise<void> {
    return Promise.resolve()
  }

  /** Stops reading (and closes the file). */
  close(): void {
    this.ended = true
    const f = this.file
    this.file = null
    void closeQuietly(f)
  }
}

/** A file read from anywhere: the `TlogSource` of `openTlog`. */
export class FileSource implements TlogSource {
  private position = 0
  private closed = false

  /**
   * A source over an open file.
   *
   * @param file the file
   */
  constructor(readonly file: FileHandle) {}

  /**
   * Up to `n` bytes from the current position.
   *
   * @param n how many
   * @returns the bytes, or null at the end of the file
   */
  async read(n: number): Promise<Uint8Array | null> {
    const buffer = new Uint8Array(n)
    const { bytesRead } = await this.file.read(buffer, 0, n, this.position)
    this.position += bytesRead

    return bytesRead === 0 ? null : buffer.slice(0, bytesRead)
  }

  /**
   * Moves to byte `position` (from the start).
   *
   * @param position where
   */
  async seek(position: number): Promise<void> {
    this.position = position
    await Promise.resolve()
  }

  /** Closes the file (twice is fine). */
  async close(): Promise<void> {
    if (!this.closed) {
      this.closed = true
      await this.file.close()
    }
  }
}
