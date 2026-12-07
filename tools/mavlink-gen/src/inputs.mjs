// The MAVLink XML the dialects come from: mavlink/mavlink at the commit mavlink-mappings 1.0.22-20260311 took them from,
// each pinned by SHA-256. The XML isn't vendored (mavlink/mavlink is LGPL-3.0; its generated output is MIT by the
// project's exception): `fetchInputs` downloads it into a cache next to this tool, and refuses a file that differs.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The mavlink/mavlink commit (2026-03-05). */
export const COMMIT = 'f9e2121ebfb7e57fc095046d3d93b2c5c59a506a'

/** The modules, in order: later ones may extend earlier ones. */
export const MODULES = [
  { name: 'minimal', sha256: '7bbf84456396089cf4dd9661ebe94e48a81009c047e826ed2778b4b9be60145c' },
  { name: 'standard', sha256: '1c92c50e0a4d4cc29e4125dff33b16062e1e285a6271292fb3a4266576487e65' },
  { name: 'common', sha256: 'acb09a8405f5201b64df087dbc5564e7c475c78c3659dd84cf4ac0c640cd830d' },
  { name: 'ardupilotmega', sha256: '627c4f35c87133cd205ce4cbc5b0a7bac780bc9b203ba5dc816f1d0ffd50e4b4' },
  { name: 'uAvionix', sha256: '288ce94228833ce7823d4775bc3c0ad3fedd3e0d01684119223a61c44eba9e9a' },
]

const CACHE = fileURLToPath(new URL('../.xml-cache', import.meta.url))

/**
 * The SHA-256 of some bytes.
 * @param {Uint8Array} bytes the bytes
 * @returns {string} lowercase hex
 */
function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * One module's XML: from the cache, else downloaded. Throws when it isn't the pinned file.
 * @param {{ name: string, sha256: string }} module the module
 * @returns {Promise<string>} the XML
 */
export async function fetchInput(module) {
  const file = path.join(CACHE, `${module.name}.xml`)
  if (!existsSync(file)) {
    const url = `https://raw.githubusercontent.com/mavlink/mavlink/${COMMIT}/message_definitions/v1.0/${module.name}.xml`
    const response = await fetch(url)
    if (!response.ok) {
      throw new Error(`${url}: ${response.status}`)
    }
    mkdirSync(CACHE, { recursive: true })
    writeFileSync(file, new Uint8Array(await response.arrayBuffer()))
  }
  const xml = readFileSync(file)
  if (sha256(xml) !== module.sha256) {
    throw new Error(`${file} isn't the pinned input (sha256 ${sha256(xml)})`)
  }

  return xml.toString()
}
