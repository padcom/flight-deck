// The user's secrets (the passphrases of signing): sealed by the system's own keeper of them, so that what the page keeps is of
// use to no one else.

/** What seals (Electron's safeStorage). */
export interface Sealer {
  /** Whether it can. */
  isEncryptionAvailable(): boolean
  /** What keeps the key, on Linux. */
  getSelectedStorageBackend?(): string
  /** Seals a text. */
  encryptString(text: string): Buffer
  /** Opens it. */
  decryptString(sealed: Buffer): string
}

/** What a page may ask. */
interface Asked { what: 'seal' | 'open', text: string }

/**
 * Whether something a page sent is what it may ask.
 *
 * @param raw what it sent
 * @returns true when it is
 */
function isAsked(raw: unknown): raw is Asked {
  const { what, text } = Object(raw) as Partial<Asked>

  return (what === 'seal' || what === 'open') && typeof text === 'string'
}

/**
 * Whether secrets are sealed safely.
 *
 * @param sealer what seals
 * @returns true when they are ('basic_text' seals with a key that everyone knows)
 */
function isSafe(sealer: Sealer): boolean {
  return sealer.isEncryptionAvailable() && sealer.getSelectedStorageBackend?.() !== 'basic_text'
}

/** Does what is asked. */
const DO: Readonly<Record<Asked['what'], (sealer: Sealer, text: string) => string>> = {
  seal: (sealer, text) => sealer.encryptString(text).toString('base64'),
  open: (sealer, text) => sealer.decryptString(Buffer.from(text, 'base64')),
}

/**
 * Seals a secret, or opens one.
 *
 * @param sealer what seals
 * @param raw what is asked
 * @returns the text; null when it cannot be done
 */
export function secret(sealer: Sealer, raw: unknown): string | null {
  if (!isAsked(raw) || !isSafe(sealer)) {
    return null
  }

  try {
    return DO[raw.what](sealer, raw.text)
  } catch {
    return null
  }
}
