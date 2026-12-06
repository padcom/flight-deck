// Test fixtures: the captures node-mavlink 2.3.0 ships (a test-only dependency, the oracle these tests compare with).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)

/**
 * One of node-mavlink's example files (`GH-5.bin`, `mavlink-v2-3412-packets.bin`, `vtol.tlog`).
 *
 * @param name the file's name
 * @returns its bytes
 */
export function nodeMavlinkExample(name: string): Uint8Array {
  const root = path.dirname(require.resolve('node-mavlink/package.json'))

  return new Uint8Array(readFileSync(path.join(root, 'examples', name)))
}
