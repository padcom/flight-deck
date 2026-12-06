// The address of the built UI, `flight-deck://app/`, and which file an address is.
import path from 'node:path'

/** The scheme. */
export const UI_SCHEME = 'flight-deck'

/** The origin. */
export const UI_ORIGIN = `${UI_SCHEME}://app`

/**
 * The file at an address of the UI.
 *
 * @param root the UI's folder
 * @param url the address
 * @returns the file's path, or null for an address that is not of the UI or leads out of its folder
 */
export function uiFile(root: string, url: string): string | null {
  const { host, pathname } = new URL(url)
  const file = path.join(root, decodeURIComponent(pathname))

  return host === 'app' && file.startsWith(root + path.sep) ? file : null
}
