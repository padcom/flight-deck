// The packages of others that the app holds, and their licences' texts, as one text that ships with it.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'

/**
 * Reads a package.json.
 * @param {string} dir the package's folder
 * @returns {Record<string, unknown>} its manifest
 */
export function manifestOf(dir) {
  return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
}

/**
 * Finds an installed package, as Node would.
 * @param {string} from the folder of the package that needs it
 * @param {string} name its name
 * @returns {string | null} its folder
 */
export function findInstalled(from, name) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name)
    if (existsSync(path.join(candidate, 'package.json'))) {
      return realpathSync(candidate)
    }
    if (path.dirname(dir) === dir) {
      return null
    }
  }
}

/**
 * The packages a package needs at run time, and those they need.
 * @param {string} root the package's folder
 * @returns {string[]} their folders
 */
export function neededBy(root) {
  const seen = new Set()
  const queue = [realpathSync(root)]

  while (queue.length > 0) {
    const dir = queue.shift()
    const { dependencies = {}, optionalDependencies = {} } = manifestOf(dir)

    for (const name of Object.keys({ ...dependencies, ...optionalDependencies })) {
      const found = findInstalled(dir, name)
      if (found !== null && !seen.has(found)) {
        seen.add(found)
        queue.push(found)
      }
    }
  }

  return [...seen]
}

/**
 * A package's notice.
 * @param {string} dir its folder
 * @returns {string} its name, its licence and the licence's text
 */
function noticeOf(dir) {
  const { name, version, license } = manifestOf(dir)
  const files = readdirSync(dir).filter(file => /^(?:licen[cs]e|notice|copying)(?:[.-].*)?$/iu.test(file)).sort()
  const texts = files.map(file => readFileSync(path.join(dir, file), 'utf8').trim())

  return [`${name} ${version} (${license})`, ...texts].join('\n\n')
}

/**
 * The notices of the packages of others that a package holds.
 * @param {string} root the package's folder
 * @returns {string} the text
 */
export function noticesOf(root) {
  const notices = neededBy(root).filter(dir => dir.includes(`${path.sep}node_modules${path.sep}`)).map(noticeOf).sort()

  return `${notices.join(`\n\n${'-'.repeat(80)}\n\n`)}\n`
}
