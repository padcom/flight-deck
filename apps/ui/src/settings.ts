// The UI's own settings, kept in the window's storage (localStorage): small values of the interface alone (the parameter list's
// favourites, its recently used, its view and grouping), never anything the vehicle owns. Each is a ref read once from its key
// and written back whenever it changes; a value that is missing, not JSON or not of its shape gives the default.
import { type Ref, ref, watch } from 'vue'

/** Where settings are kept: localStorage, or a stand-in in a test. */
export interface SettingsStorage {
  /** The text kept under a key, or null. */
  getItem(key: string): string | null
  /** Keeps a text under a key. */
  setItem(key: string, value: string): void
}

/** Reads a stored value: the value when it has the setting's shape, else undefined. */
export type SettingReader<T> = (raw: unknown) => T | undefined

/**
 * The JSON kept under a key.
 *
 * @param storage the storage
 * @param key the key
 * @returns the value, or undefined when there is none or it is not JSON
 */
function storedValue(storage: SettingsStorage, key: string): unknown {
  try {
    const text = storage.getItem(key)

    return text === null ? undefined : JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/**
 * A setting: its value read from the storage (the default when there is none, or it is not of its shape), written back on
 * each change.
 *
 * @param storage the storage
 * @param key the key, `flight-deck:` and the setting's name
 * @param fallback the default
 * @param read reads a stored value
 * @returns the setting
 */
export function persisted<T>(storage: SettingsStorage, key: string, fallback: T, read: SettingReader<T>): Ref<T> {
  const setting = ref(read(storedValue(storage, key)) ?? fallback) as Ref<T>
  watch(setting, value => storage.setItem(key, JSON.stringify(value)), { deep: true })

  return setting
}

/**
 * Reads a list of names.
 *
 * @param raw the stored value
 * @returns the names, or undefined when it is not a list of texts
 */
export const namesSetting: SettingReader<string[]> = raw => (Array.isArray(raw) && raw.every(one => typeof one === 'string')
  ? raw as string[]
  : undefined)

/**
 * Reads one of some texts.
 *
 * @param values the texts allowed
 * @returns the reader
 */
export function oneOfSetting<T extends string>(values: readonly T[]): SettingReader<T> {
  return raw => values.find(value => value === raw)
}
