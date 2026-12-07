// The passphrases of signing that are kept: sealed by the system's keeper of secrets, which the desktop shell asks (there is none
// in a browser or a test).
import type { Ref } from 'vue'
import { type SettingReader, persisted } from '../settings'

/** The shell's keeper of secrets. */
export interface ShellSecrets {
  /** Seals a text; null when it cannot. */
  seal(text: string): Promise<string | null>
  /** Opens it again; null when it cannot. */
  open(sealed: string): Promise<string | null>
}

declare global {
  interface Window {
    /** The shell's keeper of secrets. */
    flightDeckSecrets?: ShellSecrets
  }
}

/** The passphrases that are kept. */
export interface KeyStore {
  /** Each, sealed, by its name. */
  kept: Ref<Readonly<Record<string, string>>>
  /** Keeps one; false when nothing can keep it. */
  keep(name: string, passphrase: string): Promise<boolean>
  /** One that is kept; null when it cannot be opened. */
  open(name: string): Promise<string | null>
  /** Keeps one no more. */
  forget(name: string): void
}

/**
 * Passphrases as they are stored.
 *
 * @param raw what is stored
 * @returns them, when it is some
 */
const readKeys: SettingReader<Readonly<Record<string, string>>> = raw => {
  const all = Object.entries(Object(raw) as Record<string, unknown>)

  return all.every(([, value]) => typeof value === 'string') ? Object.fromEntries(all) as Record<string, string> : undefined
}

/**
 * The passphrases that are kept.
 *
 * @param secrets the keeper of secrets
 * @returns them
 */
export function createKeys(secrets: ShellSecrets | undefined = window.flightDeckSecrets): KeyStore {
  const kept = persisted<Readonly<Record<string, string>>>(localStorage, 'flight-deck:signing-keys', {}, readKeys)

  return {
    kept,
    keep: async (name, passphrase) => {
      const sealed = await secrets?.seal(passphrase) ?? null
      if (sealed !== null) {
        kept.value = { ...kept.value, [name]: sealed }
      }

      return sealed !== null
    },
    open: async name => await secrets?.open(kept.value[name] ?? '') ?? null,
    forget: name => {
      kept.value = Object.fromEntries(Object.entries(kept.value).filter(([key]) => key !== name))
    },
  }
}
