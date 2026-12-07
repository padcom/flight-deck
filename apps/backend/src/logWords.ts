// What the fields of a vehicle's logs mean: ArduPilot's own descriptions, fetched from its server when a log is opened and kept
// in the user's cache folder for a week (they are GPL, so they are never part of the application: see metadata.ts).
import type { LogWords } from '@flight-deck/contract'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Where they are. */
const SERVER = 'https://autotest.ardupilot.org/LogMessages/'

/** How long they are kept (ms). */
const KEPT_MS = 7 * 86_400_000

/** How long the server is waited for (ms). */
const WAIT_MS = 20_000

/** The kinds of vehicle the server has them for, by the MAV_TYPE a log's words are read as. */
const KINDS: Readonly<Record<number, string>> = { 1: 'Plane', 2: 'Copter', 10: 'Rover', 12: 'Sub' }

/** How they are fetched. */
export interface LogWordsOptions {
  /** The folder of the user's cache; null keeps nothing. */
  cacheDir: string | null
  /** Asks the server. */
  fetch?: typeof fetch | undefined
}

/**
 * A text of an XML file.
 *
 * @param text the text
 * @returns it, as it is read
 */
function plain(text: string): string {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&').trim()
}

/**
 * The first description in a part of an XML file.
 *
 * @param part the part
 * @returns it ('' for none)
 */
function aboutOf(part: string): string {
  return plain(/<description>(?<about>[\s\S]*?)<\/description>/u.exec(part)?.groups?.about ?? '')
}

/**
 * What a file of descriptions says.
 *
 * @param xml the file
 * @returns what the tables and their fields mean
 */
export function readWords(xml: string): LogWords {
  const tables = [...xml.matchAll(/<logformat name="(?<name>\w+)">(?<body>[\s\S]*?)<\/logformat>/gu)]

  return Object.fromEntries(tables.map(({ groups }) => {
    const { name, body } = groups!
    const fields = [...body!.matchAll(/<field name="(?<field>\w+)"[^>]*>(?<about>[\s\S]*?)<\/field>/gu)]

    return [name!, {
      about: aboutOf(body!), fields: Object.fromEntries(fields.map(one => [one.groups!.field!, aboutOf(one.groups!.about!)])),
    }]
  }))
}

/**
 * A file that is kept, while it is new.
 *
 * @param path the file
 * @returns what is in it, or null
 */
async function keptIn(path: string): Promise<string | null> {
  try {
    const { mtimeMs } = await stat(path)

    return Date.now() - mtimeMs < KEPT_MS ? await readFile(path, 'utf8') : null
  } catch {
    return null
  }
}

/**
 * Keeps a file; one that cannot be is fetched again.
 *
 * @param folder its folder
 * @param path its path
 * @param text what is in it
 */
async function keep(folder: string, path: string, text: string): Promise<void> {
  try {
    await mkdir(folder, { recursive: true })
    await writeFile(path, text)
  } catch {
    // As good as not kept.
  }
}

/** The descriptions. */
export class LogWordsSource {
  /**
   * The descriptions.
   *
   * @param options how they are fetched
   */
  constructor(private readonly options: LogWordsOptions) {}

  /**
   * What the fields of a kind of vehicle's logs mean.
   *
   * @param type its MAV_TYPE
   * @returns it; nothing when the server cannot be reached
   */
  async of(type: number): Promise<LogWords> {
    const kind = KINDS[type]

    try {
      return kind === undefined ? {} : readWords(await this.file(kind))
    } catch {
      return {}
    }
  }

  /**
   * The file of a kind of vehicle.
   *
   * @param kind the kind
   * @returns what is in it
   */
  private async file(kind: string): Promise<string> {
    const { cacheDir } = this.options
    if (cacheDir === null) {
      return this.get(kind)
    }
    const folder = join(cacheDir, 'metadata')
    const path = join(folder, `log-${kind}.xml`)
    const kept = await keptIn(path)
    if (kept !== null) {
      return kept
    }
    const text = await this.get(kind)
    await keep(folder, path, text)

    return text
  }

  /**
   * Asks the server for the file of a kind of vehicle.
   *
   * @param kind the kind
   * @returns what is in it; throws when it does not give one
   */
  private async get(kind: string): Promise<string> {
    const { fetch: ask = globalThis.fetch } = this.options
    const answer = await ask(`${SERVER}${kind}/LogMessages.xml`, { signal: AbortSignal.timeout(WAIT_MS) })
    const text = answer.ok ? await answer.text() : ''
    if (!text.includes('</loggermessagefile>')) {
      throw new Error('not a file of descriptions')
    }

    return text
  }
}
