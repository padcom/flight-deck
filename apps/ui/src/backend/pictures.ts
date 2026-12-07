// The pictures a flight took, and where each was taken by the log that is open: found by the camera's messages in the log (as
// many as there are pictures, in the order of their names) or by when each was taken.
import type { LogPlace, OpenLog } from '@flight-deck/contract'
import { type ComputedRef, type ShallowRef, computed, shallowRef } from 'vue'
import { takenAt } from '../pictures/exif'
import type { ToolClient } from './toolStores'

/** A picture. */
export interface Picture {
  /** Its file. */
  file: File
  /** When it was taken (seconds since 1970 by the camera's clock), or null when it does not say. */
  taken: number | null
}

/** How places are found. */
export interface PictureForm {
  /** The camera's table, `time`, or '' for the best there is. */
  by: string
  /** How many of the camera's messages at the beginning and at the end are of no picture. */
  skip: number
  /**
   *
   */
  drop: number
  /** What is added to the camera's clock (s). */
  offset: number
  /** How long after the camera's message a picture was taken (ms). */
  delay: number
  /** The table that says where the vehicle was ('' for the best there is). */
  gps: string
}

/** The pictures. */
export interface PictureStore {
  /** The pictures chosen, by name. */
  pictures: ShallowRef<readonly Picture[]>
  /** How places are found. */
  form: ShallowRef<PictureForm>
  /** The ways there are with the log that is open. */
  ways: ComputedRef<string[]>
  /** The tables that say where the vehicle was. */
  gps: ComputedRef<string[]>
  /** The one that is used. */
  way: ComputedRef<string>
  /** Where each picture was taken (null: not known), or null until that was found. */
  places: ShallowRef<readonly (LogPlace | null)[] | null>
  /** How many pictures are saved by now, or null when none are being saved. */
  saving: ShallowRef<number | null>
  /** Takes pictures. */
  choose(files: readonly File[]): Promise<void>
  /** Changes how places are found. */
  edit(change: Partial<PictureForm>): void
  /** Finds the places: how many pictures the camera's messages leave room for when that is not as many as there are. */
  find(): Promise<number | null>
}

/** How much of a file says when it was taken. */
const HEAD = 131_072

/** A time at which no vehicle was anywhere. */
const NEVER = -1

const byName = new Intl.Collator('en', { numeric: true })

/**
 * Reads when a picture was taken.
 *
 * @param file its file
 * @returns the picture
 */
async function pictureOf(file: File): Promise<Picture> {
  return { file, taken: takenAt(new Uint8Array(await file.slice(0, HEAD).arrayBuffer())) }
}

/**
 * The ways to find places by a log.
 *
 * @param log the log
 * @returns the camera's tables, and by time when the log says when it begins
 */
function waysOf(log: OpenLog | null): string[] {
  if (log === null) {
    return []
  }
  const tables = log.tables.map(({ name }) => name).filter(name => /^(?:CAM|TRIG)(?:\[\d+\])?$/u.test(name))

  return log.beginsAt === null ? tables : [...tables, 'time']
}

/**
 * What the store does.
 *
 * @param client the client
 * @param store what it holds
 * @param log the log that is open
 * @returns what finds the places
 */
function finder(
  client: ToolClient, store: Pick<PictureStore, 'pictures' | 'form' | 'way' | 'places'>, log: ShallowRef<OpenLog | null>,
): PictureStore['find'] {
  const { pictures, form, way, places } = store
  const placed = (): { by?: string } => (form.value.gps === '' ? {} : { by: form.value.gps })
  const byTime = (): Promise<(LogPlace | null)[]> => client.request('log.places', {
    ...placed(),
    times: pictures.value.map(({ taken }) => (taken === null ? NEVER : taken + form.value.offset - log.value!.beginsAt!)),
  })
  const byCamera = async (): Promise<(LogPlace | null)[]> => {
    const all = await client.request('log.places', { ...placed(), table: way.value, delay: form.value.delay / 1000 })

    return all.slice(form.value.skip, Math.max(form.value.skip, all.length - form.value.drop))
  }

  return async () => {
    const now = (): unknown[] => [pictures.value, form.value, log.value]
    const asked = now()
    const found = await (way.value === 'time' ? byTime() : byCamera())
    if (found.length !== pictures.value.length) {
      return found.length
    }
    // What was changed meanwhile wants others.
    places.value = now().every((one, i) => one === asked[i]) ? found : null

    return null
  }
}

/**
 * The pictures over a backend client.
 *
 * @param client the client
 * @param log the log that is open
 * @returns the store
 */
export function createPictureStore(client: ToolClient, log: ShallowRef<OpenLog | null>): PictureStore {
  const pictures = shallowRef<readonly Picture[]>([])
  const form = shallowRef<PictureForm>({ by: '', skip: 0, drop: 0, offset: 0, delay: 0, gps: '' })
  const found = shallowRef<{ log: OpenLog | null, places: readonly (LogPlace | null)[] } | null>(null)
  const ways = computed(() => waysOf(log.value))
  const gps = computed(() => (log.value?.tables ?? []).map(({ name }) => name)
    .filter(name => /^(?:POS|GPS2?)(?:\[\d\])?$/u.test(name)))
  const way = computed(() => ways.value.find(one => one === form.value.by) ?? ways.value[0] ?? '')
  // Places by another log are none.
  const places = computed({
    get: () => (found.value?.log === log.value ? found.value!.places : null),
    set: now => {
      found.value = now === null ? null : { log: log.value, places: now }
    },
  })

  return {
    pictures, form, ways, gps, way, places, saving: shallowRef(null),
    choose: async files => {
      const all = await Promise.all(files.map(pictureOf))
      pictures.value = all.sort((a, b) => byName.compare(a.file.name, b.file.name))
      places.value = null
    },
    edit: change => {
      form.value = { ...form.value, ...change }
      places.value = null
    },
    find: finder(client, { pictures, form, way, places }, log),
  }
}
