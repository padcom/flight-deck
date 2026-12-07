import { mkdir, mkdtemp } from 'node:fs/promises'
import { once } from 'node:events'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { choose } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * Sends the link on to those who connect, and connects.
 *
 * @param window the window
 */
async function serve(window: Page): Promise<void> {
  await choose(window.getByTestId('output-kind'), 'TCP server: other ground stations connect to this computer')
  await window.locator('[data-command-button="output.start"]').click()
  await expect(window.locator('[data-sent]')).toHaveCount(2)
  const socket = connect(14_551, '127.0.0.1')
  const [first] = await once(socket, 'data') as [Buffer]
  expect(first[0]).toBe(0xFD)
  socket.destroy()
}

// The messages of the simulator's link, and the link sent on.
test('shows the messages of the link, and sends it on', async () => {
  await mkdir(SHOTS, { recursive: true })
  const app = await electron.launch({
    args: [DESKTOP, `--user-data-dir=${await mkdtemp(path.join(tmpdir(), 'flight-deck-tools-'))}`],
  })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText('LOITER')
    await window.locator('[data-command-button="nav.tools"]').click()
    await window.locator('[data-message="HEARTBEAT"]').click()
    await expect(window.getByTestId('inspector')).toContainText('custom_mode')
    await window.screenshot({ path: path.join(SHOTS, 'tools-inspector.png') })
    await window.getByRole('tab', { name: 'Sensors' }).click()
    await expect(window.getByTestId('sensors')).toContainText('Vibration')
    await window.screenshot({ path: path.join(SHOTS, 'tools-sensors.png') })
    await window.getByRole('tab', { name: 'Simulation' }).click()
    await expect(window.locator('[data-sitl="program"]')).toBeVisible()
    await window.screenshot({ path: path.join(SHOTS, 'tools-simulation.png') })
    await window.getByRole('tab', { name: 'Remote ID' }).click()
    await expect(window.getByTestId('remote-id-arm')).toContainText('No Remote ID')
    await window.screenshot({ path: path.join(SHOTS, 'tools-remote-id.png') })
    await window.getByRole('tab', { name: 'Send on' }).click()
    await window.locator('[data-command-button="output.start"]').click()
    await expect(window.locator('[data-sent]')).not.toHaveAttribute('data-sent', '0')
    await window.screenshot({ path: path.join(SHOTS, 'tools-outputs.png') })
    await serve(window)
  } finally {
    await app.close()
  }
})
