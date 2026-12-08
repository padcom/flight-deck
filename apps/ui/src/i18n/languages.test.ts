import { expect, it } from 'vitest'
import { i18n, speak } from '.'
import { languageOf } from './languages'

it.each([
  ['pl', ['de-DE'], 'pl'],
  ['system', ['xx', 'de-AT', 'fr'], 'de'],
  ['system', ['zh-Hant-TW'], 'zh'],
  ['system', ['sr-RS'], 'sr'],
  ['system', ['sr-Latn-RS'], 'sr-Latn'],
  ['system', ['sr-Latn-ME'], 'cnr'],
  ['system', [], 'en'],
  ['nonsense', ['en-GB', 'pl'], 'en'],
])('speaks %s on a computer that has %j in %s', (chosen, preferred, spoken) => {
  expect(languageOf(chosen, preferred)).toBe(spoken)
})

it('speaks another language, and English again', async () => {
  const { t } = i18n.global
  await speak('de')
  expect([t('cmd.link.disconnect'), document.documentElement.lang]).toEqual(['Trennen', 'de'])
  await speak('en')
  expect([t('cmd.link.disconnect'), document.documentElement.lang]).toEqual(['Disconnect', 'en'])
})
