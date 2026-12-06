// Bundles the main process, the preload script and the backend into dist/, and copies the built UI to dist/ui.
// The workspace packages are TypeScript sources; esbuild compiles them on the way.
import { cpSync, existsSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = `${root}dist`

/**
 * Builds the three bundles.
 * @param {import('esbuild').BuildOptions} options extra esbuild options (dev builds add a sourcemap)
 */
export async function buildBundles(options = {}) {
  rmSync(dist, { recursive: true, force: true })
  const common = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    // serialport loads its native binding (@serialport/bindings-cpp's N-API prebuild, which needs no rebuild for
    // Electron) from its own folder at run time, so it can't be bundled: the backend requires it from node_modules,
    // where it is a dependency of this package. A packaged app must keep it outside the asar (asarUnpack).
    external: ['electron', 'serialport'],
    logLevel: 'warning',
    ...options,
  }
  await Promise.all([
    build({ ...common, entryPoints: [`${root}src/main.ts`], outfile: `${dist}/main.cjs` }),
    build({ ...common, entryPoints: [`${root}src/preload.ts`], outfile: `${dist}/preload.cjs` }),
    build({ ...common, entryPoints: [`${root}../backend/src/main.ts`], outfile: `${dist}/backend.cjs` }),
  ])
}

/** Copies the UI's build next to the bundles. */
export function copyUi() {
  const ui = `${root}../ui/dist`
  if (!existsSync(ui)) {
    throw new Error('apps/ui/dist is missing: build the UI first (pnpm --filter @flight-deck/ui build)')
  }
  cpSync(ui, `${dist}/ui`, { recursive: true })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildBundles()
  copyUi()
}
