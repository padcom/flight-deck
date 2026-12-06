import { createI18n } from 'vue-i18n'
import en from './locales/en.json'

/** English only (decision 9); every string still goes through this catalog. */
export const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
