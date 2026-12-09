/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// Every screen and every page of it can be used by everyone (R13).
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type ElectronApplication, type Page, _electron as electron, expect, test } from '@playwright/test'
import { wrongWith } from './accessibility'

/* eslint-disable no-await-in-loop -- one page after the other */

let app: ElectronApplication
let window: Page

test.beforeEach(async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'flight-deck-'))
  app = await electron.launch({ args: [path.resolve('apps/desktop'), `--user-data-dir=${dir}`] })
  window = await app.firstWindow()
})

test.afterEach(() => app.close())

/**
 * Looks at what is shown.
 *
 * @param name its name
 */
async function look(name: string): Promise<void> {
  await window.waitForTimeout(300)
  expect.soft(await wrongWith(window), name).toEqual([])
}

/** Connects to the simulator, and reads its parameters. */
async function connect(): Promise<void> {
  await window.locator('[data-command-button="link.connect-sim"]').click()
  await expect(window.getByTestId('hud-mode')).toHaveText('LOITER')
  await window.locator('[data-command-button="nav.config"]').click()
  await window.locator('[data-nav-item="config.full-parameter-list"]').click()
  await window.locator('[data-command-button="params.download"]').first().click()
  await expect(window.getByText('ARMING_CHECK').first()).toBeVisible({ timeout: 30_000 })
}

/**
 * Looks at every page of a screen.
 *
 * @param screen the screen
 */
async function lookAtPages(screen: string): Promise<void> {
  const pages = await window.locator(`[data-nav-item^="${screen}."]`).evaluateAll(all => all.map(one => one.dataset.navItem!))

  for (const page of pages) {
    await window.locator(`[data-nav-item="${page}"]`).click()
    await look(page)
  }
}

/**
 * Looks at every tab of a screen.
 *
 * @param screen the screen
 */
async function lookAtTabs(screen: string): Promise<void> {
  const tabs = await window.getByRole('tab').all()

  for (const [i, tab] of tabs.entries()) {
    if (await tab.isVisible()) {
      await tab.click()
      await look(`${screen}, tab ${i + 1}`)
    }
  }
}

test('every page has names for its controls, text that can be read, and all in the keyboard\'s reach', async () => {
  test.setTimeout(240_000)
  await connect()

  for (const screen of ['flight', 'plan', 'setup', 'config', 'wizard', 'logs', 'tools', 'help']) {
    await window.locator(`[data-command-button="nav.${screen}"]`).click()
    await look(screen)
    await lookAtPages(screen)
    await lookAtTabs(screen)
  }
})

test('so have the dialogs, and what is wrong is found', async () => {
  const dialog = window.locator('dialog')
  await window.locator('[data-command-button="link.connect.ask"]').click()
  await expect(dialog).toBeVisible()
  await look('connecting')
  await window.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await window.keyboard.press('Control+K')
  await expect(dialog).toBeVisible()
  await look('palette')
  await window.keyboard.press('Escape')
  await window.evaluate(() => {
    const bad = '<button></button><p id="faint">x</p><i id="mouse">x</i>'
    document.querySelector('.workspace')!.insertAdjacentHTML('beforeend', bad)
    // (By script: the page's policy lets no style come with the elements.)
    Object.assign(document.getElementById('faint')!.style, { color: '#777', background: '#888' })
    document.getElementById('mouse')!.style.cursor = 'pointer'
  })
  const wrong = await wrongWith(window)
  expect(wrong.map(one => one.split(' ')[0])).toEqual(expect.arrayContaining(['no', 'contrast', 'not']))
})
