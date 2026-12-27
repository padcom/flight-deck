import { mkdtemp } from 'node:fs/promises'
import { type Server, createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type ElectronApplication, _electron as electron, expect, test } from '@playwright/test'
import { choose } from './choose'

const DESKTOP = fileURLToPath(new URL('../apps/desktop', import.meta.url))

test('starts, and the window reaches the backend', async () => {
  // A packaged app, when there is one to try.
  const packaged = process.env.FLIGHT_DECK_APP
  const app = await electron.launch(packaged === undefined ? { args: [DESKTOP] } : { executablePath: packaged })
  try {
    const window = await app.firstWindow()
    await expect(window).toHaveTitle(/^Flight Deck/u)
    await window.locator('[data-command-button="nav.help"]').click()
    await expect(window.getByTestId('backend-info')).toContainText(`on ${process.platform} ${process.arch}`)
    await expect(window.getByRole('heading', { name: '0.1.0' })).toBeVisible()
  } finally {
    await app.close()
  }
})

/**
 * A server of parameter definitions, with one version of Copter.
 *
 * @returns the server, listening
 */
async function definitionsServer(): Promise<Server> {
  const files: Record<string, string> = {
    '/versioned/Copter/': '<a href="stable-4.6.3/">stable-4.6.3/</a>',
    '/versioned/Copter/stable-4.6.3/apm.pdef.xml': '<paramfile><vehicles></vehicles><libraries></libraries></paramfile>',
  }
  const server = createServer(({ url = '' }, response) => {
    response.writeHead(files[url] === undefined ? 404 : 200).end(files[url])
  })
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve)
  })

  return server
}

/**
 * Starts the app as a user does, who is asked what a first start asks.
 *
 * @param profile the folder of its settings
 * @param server the server of parameter definitions
 * @returns the app
 */
function startAsked(profile: string, server: Server): Promise<ElectronApplication> {
  const { port } = server.address() as AddressInfo

  return electron.launch({
    args: [DESKTOP, `--user-data-dir=${profile}`],
    env: {
      ...process.env as Record<string, string>, FLIGHT_DECK_FIRST_START: '1',
      FLIGHT_DECK_METADATA_URL: `http://127.0.0.1:${port}/`,
    },
  })
}

test('a first start insists on the parameter definitions, and the next does not ask once they are there', async () => {
  const [server, profile] = [await definitionsServer(), await mkdtemp(path.join(tmpdir(), 'flight-deck-first-'))]
  const first = await startAsked(profile, server)
  try {
    const window = await first.firstWindow()
    const dialog = window.locator('dialog.command-args')
    await expect(dialog).toContainText('Download parameter definitions for offline use')
    await expect(dialog.locator('[data-answer="no"]')).toHaveCount(0)
    await window.keyboard.press('Escape')
    await window.keyboard.press('Escape')
    await window.waitForTimeout(500)
    await expect(dialog).toBeVisible()
    await choose(dialog.locator('[data-arg="copter"]'), 1)
    await window.screenshot({ path: 'test-results/screenshots/first-start.png' })
    await dialog.locator('[data-answer="yes"]').click()
    await expect(window.getByText('The parameter definitions are kept on this computer.')).toBeVisible()
  } finally {
    await first.close()
  }
  const second = await startAsked(profile, server)
  try {
    const window = await second.firstWindow()
    await expect(window.locator('[data-command-button="nav.help"]')).toBeVisible()
    await window.waitForTimeout(1500)
    await expect(window.locator('dialog.command-args')).toHaveCount(0)
  } finally {
    await second.close()
    server.close()
  }
})

test('a start without the server of parameter definitions goes on when they can\'t be downloaded', async () => {
  const [server, profile] = [await definitionsServer(), await mkdtemp(path.join(tmpdir(), 'flight-deck-first-'))]
  const launched = startAsked(profile, server)
  server.close()
  const app = await launched
  try {
    const window = await app.firstWindow()
    const dialog = window.locator('dialog.command-args')
    await dialog.locator('[data-answer="yes"]').click()
    await expect(window.getByText('The parameter definitions could not be downloaded.')).toBeVisible()
    await window.waitForTimeout(500)
    await expect(dialog).toHaveCount(0)
  } finally {
    await app.close()
  }
})
