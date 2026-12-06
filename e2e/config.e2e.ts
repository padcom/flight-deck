import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test } from '@playwright/test'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

// The descriptions of the parameters come from ArduPilot's server when it can be reached: the page works either way (without
// them the fields are plain numbers held to the page's ranges), so the test asks nothing of the network.
test('opens Setup, downloads the parameters, and writes the fence radius, which the simulator reads back', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('link-state')).toHaveText(/^Connected to the simulator, vehicle \d+$/u)
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await window.locator('[data-command-button="nav.config"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/\d+ parameters\./u)
    await window.locator('[data-page="ConfigAC_Fence"]').click()
    const radius = window.locator('[data-param="FENCE_RADIUS"]')
    await expect(radius.locator('input')).toHaveValue('150')
    await radius.locator('input').fill('175')
    await radius.locator('input').press('Enter')
    await expect(radius).toHaveAttribute('data-status', 'draft')
    await window.locator('[data-command-button="params.write"]').click()
    await expect(radius).toHaveAttribute('data-status', 'verified')
    await expect(radius.locator('input')).toHaveValue('175')
    await mkdir(SHOTS, { recursive: true })
    await window.screenshot({ path: `${SHOTS}setup-fence.png` })
  } finally {
    await app.close()
  }
})
