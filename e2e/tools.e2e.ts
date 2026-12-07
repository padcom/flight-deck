import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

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
    await window.getByRole('tab', { name: 'Send on' }).click()
    await window.locator('[data-command-button="output.start"]').click()
    await expect(window.locator('[data-sent]')).not.toHaveAttribute('data-sent', '0')
    await window.screenshot({ path: path.join(SHOTS, 'tools-outputs.png') })
  } finally {
    await app.close()
  }
})
