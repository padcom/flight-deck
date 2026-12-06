// Dependency rules, from the environment and licence each package declares in its package.json:
// - pure packages import no Node built-ins and no Electron; dom packages no Node built-ins and no Electron either;
// - nothing in packages/ imports an app;
// - no cycles.
// The licence rule (an MIT package never depends on a GPL one) is checked by tools/check-licences.mjs.
const fs = require('node:fs')
const path = require('node:path')

/**
 * Every workspace package's folder and manifest.
 * @returns {{ dir: string, manifest: { flightDeck?: { environment?: string } } }[]} the packages
 */
function workspacePackages() {
  return ['apps', 'packages', 'tools'].flatMap((group) => {
    if (!fs.existsSync(group)) {
      return []
    }

    return fs.readdirSync(group)
      .map(name => path.join(group, name))
      .filter(dir => fs.existsSync(path.join(dir, 'package.json')))
      .map(dir => ({ dir, manifest: JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) }))
  })
}

const escapePath = text => text.replaceAll('.', '\\.').replaceAll('/', '[/\\\\]')
const dirsOf = environment => workspacePackages()
  .filter(({ manifest }) => manifest.flightDeck?.environment === environment)
  .map(({ dir }) => `^${escapePath(dir)}/`)

const pure = dirsOf('pure')
const dom = dirsOf('dom')

module.exports = {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    {
      name: 'pure-has-no-node',
      comment: 'A pure package runs anywhere: no Node built-ins, no Electron. Its tests run in Node and may read fixtures.',
      severity: 'error',
      from: { path: pure.length > 0 ? pure : ['^$'], pathNot: ['\\.test\\.ts$', '/src/testing/'] },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'pure-and-dom-have-no-electron',
      severity: 'error',
      from: { path: [...pure, ...dom].length > 0 ? [...pure, ...dom] : ['^$'] },
      to: { path: '^electron$|node_modules/electron/' },
    },
    {
      name: 'dom-has-no-node',
      comment: 'The renderer has no Node.',
      severity: 'error',
      from: { path: dom.length > 0 ? dom : ['^$'], pathNot: ['vite\\.config\\.ts$', '\\.test\\.ts$'] },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'packages-dont-import-apps',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: ['node_modules', '/dist/'] },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.depcruise.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'default'], mainFields: ['main', 'types'] },
  },
}
