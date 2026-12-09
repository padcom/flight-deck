import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type ElectronApplication, type Locator, type Page, _electron as electron, expect, test } from '@playwright/test'
import { choose } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

/**
 * The menus of the application.
 *
 * @param app the app
 * @returns what they are called
 */
function menuOf(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ Menu }) => JSON.stringify(Menu.getApplicationMenu()?.items.map(item => item.label)))
}

/**
 * Checks that the voice speaks the app's language if it can, else English, and that what is chosen for it holds until the app's
 * language is another.
 *
 * @param window the window, on the Application page, in German
 */
async function voiceFollows(window: Page): Promise<void> {
  const [app, voice] = ['language', 'voiceLanguage'].map(name => window.locator(`[data-setting="${name}"]`)) as [Locator, Locator]
  const spoken = voice.locator('input').or(voice.and(window.locator('input')))
  await expect(spoken).toHaveValue('Deutsch')
  await choose(app, 'Français')
  await expect(spoken).toHaveValue(/^English/u)
  await choose(voice, 'Polski')
  await expect(spoken).toHaveValue('Polski')
  await choose(app, 'Deutsch')
  await expect(spoken).toHaveValue('Deutsch')
}

test('speaks another language at once, and from the first word the next time', async () => {
  const profile = await mkdtemp(path.join(tmpdir(), 'flight-deck-language-'))
  // (the language of the computer, or the one chosen)
  const env = { ...process.env, FLIGHT_DECK_LANGUAGE: '' } as Record<string, string>
  const launch = () => electron.launch({ args: [DESKTOP, `--user-data-dir=${profile}`], env })
  const first = await launch()
  try {
    const window = await first.firstWindow()
    await window.locator('[data-command-button="nav.config"]').click()
    await window.locator('[data-nav-item="config.planner"]').click()
    await choose(window.locator('[data-setting="language"]'), 'Deutsch')
    await expect(window.locator('[data-command-button="nav.flight"]')).toHaveText('Flugdaten')
    await expect.poll(() => menuOf(first)).toContain('Bearbeiten')
    await voiceFollows(window)
  } finally {
    await first.close()
  }
  const second = await launch()
  try {
    const window = await second.firstWindow()
    await expect(window.locator('html')).toHaveAttribute('lang', 'de')
    await window.locator('[data-command-button="link.connect-sim"]').click()
    await expect(window.getByTestId('hud-mode')).toHaveText('LOITER')
  } finally {
    await second.close()
  }
})
