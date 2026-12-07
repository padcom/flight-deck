// What the tests do in the window that takes more than a click.
import { type Locator, type Page, expect } from '@playwright/test'

/**
 * Chooses from a field with a list.
 *
 * @param field the field, or what it is in
 * @param option the option's words, or its place in the list
 */
export async function choose(field: Locator, option: string | number): Promise<void> {
  const input = field.locator('input[role="combobox"]').or(field.and(field.page().locator('input')))
  await input.click()
  const options = field.page().locator('.listbox:popover-open').getByRole('option')
  await (typeof option === 'number' ? options.nth(option) : options.getByText(option, { exact: true })).click()
}

/**
 * Opens the command palette and types in it.
 *
 * @param window the window
 * @param words what is typed
 */
export async function command(window: Page, words: string): Promise<void> {
  await expect(window.locator('.connection-bar')).toBeVisible()
  await window.keyboard.press('Control+K')
  await window.locator('dialog').getByRole('combobox').fill(words)
}

/**
 * Waits for how the link is, which the window's title says.
 *
 * @param window the window
 * @param words the words
 */
export async function linkIs(window: Page, words: string | RegExp): Promise<void> {
  const title = 'Flight Deck - '
  await expect(window)
    .toHaveTitle(typeof words === 'string' ? `${title}${words}` : new RegExp(`^${title}${words.source.replace('^', '')}`, 'u'))
}
