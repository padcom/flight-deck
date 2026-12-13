// The setup wizard, on the app's own simulator.
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron, expect, test } from '@playwright/test'
import { choose, linkIs } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

test('the wizard proposes values, writes them, and goes to the next step', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-wizard-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await linkIs(window, /^Connected/u)
    await window.locator('[data-command-button="nav.setup"]').click()
    await window.locator('[data-command-button="params.download"]').click()
    await expect(window.getByTestId('params-state')).toHaveText(/downloaded/u, { timeout: 30_000 })
    await window.locator('[data-command-button="nav.wizard"]').click()
    await window.locator('[data-part="prop"]').fill('10')
    await window.locator('[data-step="13_initial_atc"]').click()
    const changes = window.getByTestId('wizard-changes')
    const gyro = changes.locator('[data-proposal="INS_GYRO_FILTER"]')
    await expect(gyro).toContainText('42')
    await changes.locator('[data-command-button="wizard.use"]').click()
    await changes.locator('[data-command-button="params.write"]').click()
    await expect(gyro).toHaveClass(/set/u)
    await window.locator('[data-command-button="wizard.next"]').click()
    await expect(window.getByTestId('wizard-progress')).toContainText('1 of')
    await expect(window.locator('[data-step="14_esc"]')).toHaveAttribute('aria-current', 'step')
  } finally {
    await app.close()
  }
})

test('the wizard has the steps of the kind of vehicle chosen when none is connected', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-wizard-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="nav.wizard"]').click()
    await choose(window.locator('[data-part="vehicle"]').first(), 'Helicopter')
    await expect(window.locator('[data-part="rotor"]').first()).toBeVisible()
    await window.locator('[data-command-button="wizard.next"]').click()
    await expect(window.locator('[data-step="heli_01_frame"]')).toHaveAttribute('aria-current', 'step')
    await expect(window.getByTestId('wizard-progress')).toContainText('of 26')
    await expect(window.getByTestId('wizard-step')).toContainText('1. Frame')
  } finally {
    await app.close()
  }
})

test('the wizard has a QuadPlane\'s steps only for a plane said to take off vertically', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-wizard-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="nav.wizard"]').click()
    await choose(window.locator('[data-part="vehicle"]').first(), 'Plane')
    await expect(window.getByTestId('wizard-progress')).toContainText('of 23')
    await choose(window.locator('[data-part="vtol"]').first(), 'Yes')
    await expect(window.getByTestId('wizard-progress')).toContainText('of 30')
    await window.locator('[data-step="plane_01_servo_functions"]').click()
    await window.locator('[data-command-button="wizard.next"]').click()
    await expect(window.getByTestId('wizard-step')).toContainText('Q1. VTOL frame')
  } finally {
    await app.close()
  }
})
