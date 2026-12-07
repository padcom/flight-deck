// Choosing in a field with a list (the kit's Select), in tests.
import type { VueWrapper } from '@vue/test-utils'

/**
 * Opens a field's list.
 *
 * @param wrapper the page
 * @param field the field
 * @returns the words of its options
 */
export async function optionsOf(wrapper: VueWrapper, field: string): Promise<string[]> {
  await wrapper.get(`${field} input`).trigger('click')

  return wrapper.findAll(`${field} [role="option"]`).map(option => option.text())
}

/**
 * Chooses an option of a field.
 *
 * @param wrapper the page
 * @param field the field
 * @param words the option's words
 */
export async function pick(wrapper: VueWrapper, field: string, words: RegExp): Promise<void> {
  const at = (await optionsOf(wrapper, field)).findIndex(option => words.test(option))
  await wrapper.findAll(`${field} [role="option"]`)[at]!.trigger('click')
}
