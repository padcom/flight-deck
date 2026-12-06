// Development: Vite's dev server for the UI (with hot reload), fresh bundles for the rest, and Electron pointed at Vite.
// Quitting Electron stops everything.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { buildBundles } from './build.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const ui = await createServer({ root: `${root}../ui`, configFile: `${root}../ui/vite.config.ts` })
await ui.listen()
const url = ui.resolvedUrls?.local[0]
if (url === undefined) {
  throw new Error('Vite did not report its URL')
}
await buildBundles({ sourcemap: 'inline' })

const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, ['.'], { cwd: root, stdio: 'inherit', env: { ...process.env, FLIGHT_DECK_UI_URL: url } })
child.on('exit', async (code) => {
  await ui.close()
  process.exit(code ?? 0)
})
