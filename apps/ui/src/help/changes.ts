// The change log (CHANGELOG.md) as the Help screen shows it.

/** What changed in a version. */
export interface Release {
  /** The version. */
  version: string
  /** What changed. */
  changes: string[]
}

/**
 * Reads the change log.
 *
 * @param text its text: a `## ` heading per version, and a `- ` line per change, which may go on in lines that are indented
 * @returns the versions, in its order
 */
export function releasesOf(text: string): Release[] {
  return text.split(/^## /mu).slice(1).map(part => {
    const [version, ...rest] = part.split(/\r?\n/u)
    const changes = rest.join('\n').split(/^- /mu).slice(1).map(change => change.trim().replaceAll(/\s+/gu, ' '))

    return { version: version!.trim(), changes }
  })
}
