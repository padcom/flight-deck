// Checks the licence rules of docs/LICENSING.md:
// 1. every workspace package declares a licence (MIT or GPL-3.0-only), an environment (pure, node or dom) and has the
//    matching LICENSE file;
// 2. an MIT package depends on no GPL workspace package;
// 3. every third-party package a workspace package needs at run time (its dependencies, followed transitively) has an
//    allowed licence: permissive ones for MIT packages, also LGPL and GPL-3.0 for GPL packages.
// Exits with 1 and lists the problems when a rule is broken.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const LICENCES = { 'MIT': 'MIT License', 'GPL-3.0-only': 'GNU GENERAL PUBLIC LICENSE' }
const ENVIRONMENTS = ['pure', 'node', 'dom']
const PERMISSIVE = new Set([
  'MIT', 'MIT-0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Apache-2.0', 'BlueOak-1.0.0', 'BSL-1.0', 'CC0-1.0',
  'CC-BY-4.0', 'Unlicense', 'Python-2.0', 'Zlib',
  // The SIL Open Font License: the fonts (@fontsource/ibm-plex-*) are bundled unmodified, with their notice in
  // THIRD-PARTY-NOTICES.md. The OFL covers the fonts only: software that bundles them keeps its own licence.
  'OFL-1.1',
])
const COPYLEFT_FOR_GPL = new Set(['LGPL-2.1-or-later', 'LGPL-3.0-only', 'LGPL-3.0-or-later', 'GPL-3.0-only', 'GPL-3.0-or-later', 'MPL-2.0'])

/**
 * Tells whether an SPDX expression is allowed: one of its OR branches must have only allowed licences.
 * @param {string | undefined} expression the package's `license`
 * @param {Set<string>} allowed the licences allowed
 * @returns {boolean} true when allowed
 */
function isAllowed(expression, allowed) {
  if (typeof expression !== 'string' || expression.trim() === '') {
    return false
  }

  return expression.replaceAll(/[()]/gu, '').split(/\s+OR\s+/u)
    .some(branch => branch.split(/\s+AND\s+/u).every(id => allowed.has(id.trim())))
}

/**
 * Reads a package.json.
 * @param {string} dir the package's folder
 * @returns {Record<string, unknown>} its manifest
 */
function manifestOf(dir) {
  return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'))
}

/**
 * Finds where an installed package is, as Node would: in node_modules of the folder or of a parent.
 * @param {string} fromDir the folder of the package that needs it
 * @param {string} name the package's name
 * @returns {string | null} its folder
 */
function findInstalled(fromDir, name) {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name)
    if (existsSync(path.join(candidate, 'package.json'))) {
      return candidate
    }
    if (path.dirname(dir) === dir) {
      return null
    }
  }
}

/**
 * The licence of a manifest, also from the old `licenses` array.
 * @param {Record<string, unknown>} manifest the manifest
 * @returns {string | undefined} an SPDX expression
 */
function licenceOf(manifest) {
  if (typeof manifest.license === 'string') {
    return manifest.license
  }
  if (Array.isArray(manifest.licenses)) {
    return manifest.licenses.map(entry => entry.type).join(' OR ')
  }

  return undefined
}

const problems = []
const workspace = ['apps', 'packages', 'tools']
  .flatMap(group => readdirSync(path.join(ROOT, group), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(path.join(ROOT, group, entry.name, 'package.json')))
    .map(entry => path.join(ROOT, group, entry.name)))
  .map(dir => ({ dir, manifest: manifestOf(dir) }))
const byName = new Map(workspace.map(entry => [entry.manifest.name, entry]))

for (const { dir, manifest } of workspace) {
  const where = path.relative(ROOT, dir)
  const licence = manifest.license
  if (!Object.hasOwn(LICENCES, licence)) {
    problems.push(`${where}: "license" must be MIT or GPL-3.0-only, not ${JSON.stringify(licence)}`)
    continue
  }
  if (!ENVIRONMENTS.includes(manifest.flightDeck?.environment)) {
    problems.push(`${where}: "flightDeck.environment" must be one of ${ENVIRONMENTS.join(', ')}`)
  }
  const licenceFile = path.join(dir, 'LICENSE')
  if (!existsSync(licenceFile) || !readFileSync(licenceFile, 'utf8').trimStart().startsWith(LICENCES[licence])) {
    problems.push(`${where}: LICENSE must be the ${licence} text`)
  }

  const fields = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
  for (const field of fields) {
    for (const name of Object.keys(manifest[field] ?? {})) {
      const local = byName.get(name)
      if (local !== undefined && licence === 'MIT' && local.manifest.license !== 'MIT') {
        problems.push(`${where}: an MIT package can't depend on ${name} (${local.manifest.license})`)
      }
    }
  }

  // Third-party packages needed at run time, transitively.
  const allowed = licence === 'MIT' ? PERMISSIVE : new Set([...PERMISSIVE, ...COPYLEFT_FOR_GPL])
  const seen = new Set()
  const queue = Object.keys(manifest.dependencies ?? {}).filter(name => !byName.has(name)).map(name => ({ from: dir, name }))
  while (queue.length > 0) {
    const { from, name } = queue.shift()
    const installed = findInstalled(from, name)
    if (installed === null || seen.has(installed)) {
      continue
    }
    seen.add(installed)
    const dependency = manifestOf(installed)
    if (!isAllowed(licenceOf(dependency), allowed)) {
      problems.push(`${where}: ${name}@${dependency.version} has licence ${JSON.stringify(licenceOf(dependency))}, not allowed in a ${licence} package`)
    }
    for (const next of Object.keys(dependency.dependencies ?? {})) {
      queue.push({ from: installed, name: next })
    }
  }
}

if (problems.length > 0) {
  console.error(`Licence check failed:\n${problems.map(problem => `- ${problem}`).join('\n')}`)
  process.exit(1)
}
console.log(`Licences OK: ${workspace.length} workspace packages`)
