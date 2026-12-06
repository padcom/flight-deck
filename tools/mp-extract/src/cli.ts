// Extracts screen specs from Mission Planner's sources:
//
//   pnpm mp-extract --mp <path to MissionPlanner> [--commit <sha>] [--out specs] [--strict] [paths…]
//
// Paths are Designer files relative to --mp (default: every GCSViews/ConfigurationView/*.Designer.cs). Each becomes
// <out>/<group>/<Name>.json, where the group of GCSViews/ConfigurationView is `config`. --commit defaults to the
// checkout's `git rev-parse HEAD`. --strict fails when any screen has a warning. Relative paths are relative to where
// pnpm was run.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { type ScreenSpec, ordinal, screenSpec } from './spec.ts'

const REPOSITORY = fileURLToPath(new URL('../../..', import.meta.url))
const CONFIGURATION_VIEW = 'GCSViews/ConfigurationView'
const GROUPS = new Map([[CONFIGURATION_VIEW, 'config']])
const OPTIONS = {
  mp: { type: 'string' }, out: { type: 'string' }, commit: { type: 'string' }, strict: { type: 'boolean', default: false },
} as const

/** The command line's options. */
interface Options {
  readonly mp: string
  readonly out: string
  readonly commit: string
  readonly strict: boolean
  readonly paths: string[]
}

/**
 * Reads a file when it exists.
 *
 * @param file the file
 * @returns its text, or null
 */
function readIfExists(file: string): string | null {
  return existsSync(file) ? readFileSync(file, 'utf8') : null
}

/**
 * The commit of a git checkout.
 *
 * @param dir the checkout
 * @returns the commit
 */
function gitCommit(dir: string): string {
  try {
    return execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    throw new Error(`${dir} is not a git checkout: give its commit with --commit <sha>`)
  }
}

/**
 * A required option's value.
 *
 * @param value the value
 * @param message what to say when it is missing
 * @returns the value
 */
function required(value: string | undefined, message: string): string {
  if (value === undefined) {
    throw new Error(message)
  }

  return value
}

/**
 * Reads the command line (a leading `--` from `pnpm run` is skipped).
 *
 * @param argv the arguments
 * @returns the options
 */
function parseOptions(argv: readonly string[]): Options {
  const args = argv.filter((arg, index) => index > 0 || arg !== '--')
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: OPTIONS })
  const cwd = process.env.INIT_CWD ?? process.cwd()
  const mp = path.resolve(cwd, required(values.mp, '--mp <path to MissionPlanner> is required'))

  return {
    mp,
    out: path.resolve(cwd, values.out ?? path.join(REPOSITORY, 'specs')),
    commit: values.commit ?? gitCommit(mp),
    strict: values.strict,
    paths: positionals,
  }
}

/**
 * The Designer files to extract: the given ones, or every ConfigurationView screen.
 *
 * @param mp Mission Planner's folder
 * @param paths the given paths, relative to it
 * @returns the paths, relative to it, with forward slashes
 */
function designerFiles(mp: string, paths: readonly string[]): string[] {
  const all = (): string[] => readdirSync(path.join(mp, CONFIGURATION_VIEW))
    .filter(file => file.endsWith('.Designer.cs'))
    .map(file => `${CONFIGURATION_VIEW}/${file}`)
  const given = paths.length > 0 ? paths : all()

  return given.map(file => path.relative(mp, path.resolve(mp, file)).replaceAll('\\', '/')).toSorted(ordinal)
}

/**
 * Where a screen's spec goes: `<out>/<group>/<Name>.json`.
 *
 * @param out the specs folder
 * @param screen the screen's path in Mission Planner, without extension
 * @returns the spec's path
 */
function targetOf(out: string, screen: string): string {
  const dir = path.posix.dirname(screen)
  const group = GROUPS.get(dir) ?? path.posix.basename(dir).toLowerCase()

  return path.join(out, group, `${path.posix.basename(screen)}.json`)
}

/**
 * Extracts one screen and writes its spec.
 *
 * @param options the options
 * @param designer the Designer file, relative to Mission Planner
 * @returns the spec
 */
function extract(options: Options, designer: string): ScreenSpec {
  const screen = designer.replace(/\.Designer\.cs$/u, '')
  const target = targetOf(options.out, screen)
  const spec = screenSpec({
    path: screen,
    commit: options.commit,
    designer: readFileSync(path.join(options.mp, designer), 'utf8'),
    resx: readIfExists(path.join(options.mp, `${screen}.resx`)),
    code: readIfExists(path.join(options.mp, `${screen}.cs`)),
    schema: path.relative(path.dirname(target), path.join(options.out, 'schema.json')).replaceAll('\\', '/'),
  })
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, `${JSON.stringify(spec, null, 2)}\n`)

  return spec
}

/**
 * Counts the warnings by kind.
 *
 * @param specs the specs
 * @returns the counts, by kind, sorted
 */
function warningKinds(specs: readonly ScreenSpec[]): [string, number][] {
  const kinds = new Map<string, number>()
  specs.flatMap(spec => spec.warnings).forEach(warning => {
    kinds.set(warning.kind, (kinds.get(warning.kind) ?? 0) + 1)
  })

  return [...kinds].toSorted(([a], [b]) => ordinal(a, b))
}

/**
 * Prints how many screens extracted cleanly, the warnings left by kind, and the screens that have them.
 *
 * @param specs the specs
 */
function report(specs: readonly ScreenSpec[]): void {
  const withWarnings = specs.filter(spec => spec.warnings.length > 0)
  console.log(`${specs.length} screens, ${specs.length - withWarnings.length} without warnings`)
  warningKinds(specs).forEach(([kind, count]) => {
    console.log(`  ${kind}: ${count}`)
  })
  withWarnings.forEach(spec => {
    console.log(`  ${spec.name}: ${spec.warnings.map(warning => `${warning.kind} (${warning.file}:${warning.line})`).join(', ')}`)
  })
}

const options = parseOptions(process.argv.slice(2))
const specs = designerFiles(options.mp, options.paths).map(designer => extract(options, designer))
report(specs)

if (options.strict && specs.some(spec => spec.warnings.length > 0)) {
  console.error('--strict: there are warnings')
  process.exitCode = 1
}
