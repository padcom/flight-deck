// Makes the app's packages, after `pnpm build`: a folder with just what runs (release/app), which electron-builder makes
// installers of (release/out). Arguments go to electron-builder: `pnpm package --mac --arm64`.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'electron-builder'
import { findInstalled, manifestOf, noticesOf } from './notices.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const repository = path.join(root, '../..')
const stage = path.join(root, 'release/app')

/**
 * Copies a package and those it needs into a folder of packages. One that is there in another version goes into the package's own.
 * @param {string} dir the package's folder
 * @param {string} into the folder
 * @param {string} top the folder that all of them may use
 */
function copyPackage(dir, into, top) {
  const { name, version, dependencies = {} } = manifestOf(dir)
  const shared = path.join(top, name)
  if (existsSync(shared) && manifestOf(shared).version === version) {
    return
  }
  const to = existsSync(shared) ? path.join(into, name) : shared
  cpSync(dir, to, { recursive: true, filter: file => !/node_modules|prebuilds.android/u.test(path.relative(dir, file)) })

  for (const needed of Object.keys(dependencies)) {
    copyPackage(findInstalled(dir, needed), path.join(to, 'node_modules'), top)
  }
}

/** Makes the folder with what runs. */
function makeStage() {
  const { version, description } = manifestOf(root)
  rmSync(path.join(root, 'release'), { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  cpSync(path.join(root, 'dist'), path.join(stage, 'dist'), { recursive: true })
  // Beside the app's own files, not in them: Node finds it there, and a native part must be a file.
  const modules = path.join(root, 'release/packages')
  copyPackage(findInstalled(root, 'serialport'), modules, modules)
  writeFileSync(path.join(stage, 'package.json'), `${JSON.stringify({
    name: 'flight-deck', productName: 'Flight Deck', version, description, license: 'GPL-3.0-only', main: 'dist/main.cjs',
    author: 'Flight Deck contributors', homepage: 'https://github.com/padcom/flight-deck',
  }, null, 2)}\n`)
  const own = readFileSync(path.join(repository, 'THIRD-PARTY-NOTICES.md'), 'utf8')
  writeFileSync(path.join(root, 'release/THIRD-PARTY-NOTICES.txt'), `${own}\n${'-'.repeat(80)}\n\n${noticesOf(root)}`)
  cpSync(path.join(repository, 'LICENSE'), path.join(root, 'release/LICENSE.txt'))
}

if (!existsSync(path.join(root, 'dist/ui'))) {
  throw new Error('apps/desktop/dist is missing: run pnpm build first')
}
makeStage()
const args = process.argv.slice(2)
const named = ['mac', 'win', 'linux'].filter(system => args.includes(`--${system}`))
const systems = named.length > 0 ? named : [{ darwin: 'mac', win32: 'win', linux: 'linux' }[process.platform]]
const config = JSON.parse(readFileSync(path.join(root, 'packaging/electron-builder.json'), 'utf8'))
await build({
  projectDir: root, publish: 'never',
  // The packages it needs are in the folder already: none are looked for, nor built.
  config: { ...config, beforeBuild: () => Promise.resolve(false) },
  // No kinds of packages: those the configuration lists.
  ...Object.fromEntries(systems.map(system => [system, []])),
  ...Object.fromEntries(['x64', 'arm64', 'dir'].map(flag => [flag, args.includes(`--${flag}`)])),
})
