import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { DfEncoder } from '../packages/vehicle/src/dataflash'
import { choose } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))
const SHOTS = fileURLToPath(new URL('../test-results/screenshots/', import.meta.url))

/**
 * A flight of two minutes round a circle.
 *
 * @returns the log
 */
function flight(): Buffer {
  const e = new DfEncoder()
  e.define(1, 'ATT', 'Qff', 'TimeUS,Roll,Pitch')
  e.define(2, 'POS', 'QLLf', 'TimeUS,Lat,Lng,RelHomeAlt')
  e.define(3, 'MODE', 'QMB', 'TimeUS,Mode,ModeNum')
  e.define(4, 'VIBE', 'Qfff', 'TimeUS,VibeX,VibeY,VibeZ')
  e.define(5, 'ERR', 'QBB', 'TimeUS,Subsys,ECode')
  e.add(3, [0, 5, 5], [])
  e.add(5, [4e7, 12, 1], [])
  e.add(3, [6e7, 6, 6], [])

  for (let i = 0; i < 1200; i++) {
    const [us, turn] = [i * 1e5, i / 1200 * 2 * Math.PI]
    e.add(1, [us, Math.sin(turn * 5) * 20, Math.cos(turn * 3) * 10], [])
    e.add(2, [us, 52.2297 + Math.sin(turn) / 1000, 21.0122 + Math.cos(turn) / 600, 20], [])
    e.add(4, [us, 12, 40, 15], [])
  }

  return Buffer.from(e.bytes())
}

/**
 * Looks at the tab of the pictures.
 *
 * @param window the window
 */
async function pictures(window: Page): Promise<void> {
  await window.getByRole('tab', { name: 'Pictures' }).click()
  await expect(window.getByTestId('pictures-count')).toHaveText('Pictures: 0')
  await window.screenshot({ path: `${SHOTS}logs-pictures.png` })
}

test('opens a log, graphs its fields and an expression, and looks it through', async () => {
  const app = await electron.launch({ args: [DESKTOP] })
  try {
    const window = await app.firstWindow()
    await window.locator('[data-command-button="nav.logs"]').click()
    const choosing = window.waitForEvent('filechooser')
    await window.locator('[data-command-button="log.open"]').click()
    await (await choosing).setFiles({ name: 'flight.bin', mimeType: 'application/octet-stream', buffer: flight() })
    await expect(window.getByTestId('log-name')).toHaveText('flight.bin')
    await window.locator('[data-log-table="ATT"] summary').click()
    await window.locator('[data-log-field="ATT.Roll"]').check()
    await window.getByRole('textbox', { name: 'Expression' }).fill('smooth(abs(ATT.Pitch), 0.1) * 2')
    await window.keyboard.press('Enter')
    await expect(window.getByTestId('log-chart')).toHaveAttribute('data-graphs', '2')
    await expect(window.locator('.log-chart canvas')).toBeVisible()
    await expect(window.getByTestId('log-chart')).toHaveAttribute('data-marks', '3')
    await choose(window.getByTestId('log-ready'), 'Attitude: Roll and Pitch')
    await expect(window.locator('.log-chart .u-legend')).toContainText('ATT.Pitch')
    await window.screenshot({ path: `${SHOTS}logs.png` })
    await window.getByRole('tab', { name: 'FFT' }).click()
    await expect(window.locator('[data-spectrum="ATT.Roll"]')).toContainText('Hz')
    await window.screenshot({ path: `${SHOTS}logs-fft.png` })
    await window.getByRole('tab', { name: 'Data' }).click()
    await expect(window.getByRole('grid').getByText('0.100').first()).toBeVisible()
    await pictures(window)
    await window.getByRole('tab', { name: 'Analysis' }).click()
    await expect(window.locator('[data-finding="vibration"]')).toContainText('40')
    await window.screenshot({ path: `${SHOTS}logs-analysis.png` })
  } finally {
    await app.close()
  }
})
