import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Page, _electron as electron, expect, test } from '@playwright/test'
import { command } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

/**
 * Notes how long each recording is that would be played, and plays none: the tests are silent.
 *
 * @param window the window
 */
async function listen(window: Page): Promise<void> {
  await window.evaluate(() => {
    const lengths: number[] = []
    Object.assign(globalThis, { lengths })

    AudioBufferSourceNode.prototype.start = function start(this: AudioBufferSourceNode) {
      lengths.push(this.buffer?.duration ?? 0)
      setTimeout(() => this.dispatchEvent(new Event('ended')), 50)
    }
  })
}

/**
 * How many recordings would have been played.
 *
 * @param window the window
 * @returns how many, but for those that are hardly any sound
 */
async function soundsOf(window: Page): Promise<number> {
  const lengths = await window.evaluate(() => (globalThis as unknown as { lengths: number[] }).lengths)

  return lengths.filter(one => one > 0.4).length
}

test('speaks: that it is turned on again, and the flight mode', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-voice-'))
  const app = await electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`] })
  try {
    const window = await app.firstWindow()
    const read: string[] = []
    window.on('request', request => read.push(path.basename(request.url())))
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText(/^[A-Z_]+$/u)
    await listen(window)
    await command(window, 'turn the voice on')
    await window.keyboard.press('Enter')
    await command(window, 'turn the voice on')
    await window.keyboard.press('Enter')
    await expect.poll(() => read).toContainEqual(expect.stringMatching(/^voiceOn-.*\.opus$/u))
    await command(window, 'flight mode: guided')
    await window.keyboard.press('Enter')
    await expect.poll(() => read).toContainEqual(expect.stringMatching(/^mode\.GUIDED-.*\.opus$/u))
    // (decoded: sounds, not nothing)
    await expect.poll(() => soundsOf(window)).toBeGreaterThanOrEqual(2)
  } finally {
    await app.close()
  }
})
