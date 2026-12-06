import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import type { ByteStream } from '@flight-deck/mavlink'
import { FileSource, FileStream } from './file'

/**
 * A file of these bytes in a new temporary directory.
 *
 * @param bytes the bytes
 * @returns its path, and the function that removes it
 */
async function tempFile(bytes: number[]): Promise<{ file: string, remove: () => Promise<void> }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'flight-deck-transports-'))
  const file = path.join(dir, 'data.bin')
  await writeFile(file, Uint8Array.from(bytes))

  return { file, remove: () => rm(dir, { recursive: true }) }
}

it('reads a file in chunks, discards writes, and ends', async () => {
  const { file, remove } = await tempFile([1, 2, 3, 4, 5])
  const stream: ByteStream = new FileStream(file, 2)
  const sizes: number[] = []
  await stream.write(Uint8Array.of(9, 9))

  // eslint-disable-next-line no-await-in-loop -- one read after the other
  for (let chunk = await stream.read(); chunk !== null; chunk = await stream.read()) {
    sizes.push(chunk.length)
  }
  expect(sizes).toEqual([2, 2, 1])
  expect(await stream.read()).toBeNull()
  // The file is as it was.
  expect([...await readFile(file)]).toEqual([1, 2, 3, 4, 5])
  stream.close()
  await remove()
})

it('reads a file from anywhere', async () => {
  const { file, remove } = await tempFile([10, 11, 12, 13, 14])
  const source = new FileSource(await open(file))
  expect([...(await source.read(2))!]).toEqual([10, 11])
  await source.seek(4)
  expect([...(await source.read(10))!]).toEqual([14])
  expect(await source.read(1)).toBeNull()
  await source.seek(1)
  expect([...(await source.read(1))!]).toEqual([11])
  await source.close()
  await source.close()
  await remove()
})
