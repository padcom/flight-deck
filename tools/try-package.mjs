// Starts the packaged app of this system (made by `pnpm run package --dir`), and checks that its window reaches its backend.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const arch = process.arch === 'x64' ? '' : `-${process.arch}`
const file = {
  darwin: `mac${arch}/Flight Deck.app/Contents/MacOS/Flight Deck`,
  win32: `win${arch}-unpacked/Flight Deck.exe`,
  linux: `linux${arch}-unpacked/flight-deck`,
}[process.platform]
const app = path.join(root, 'apps/desktop/release/out', file)
if (!existsSync(app)) {
  throw new Error(`${app} is missing`)
}
const { status } = spawnSync('pnpm', ['e2e', 'start'], {
  cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, FLIGHT_DECK_APP: app },
})
process.exit(status ?? 1)
