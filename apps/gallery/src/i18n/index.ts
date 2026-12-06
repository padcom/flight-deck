import { kitMessages } from '@flight-deck/design'
import { createI18n } from 'vue-i18n'
import en from './locales/en.json'

/** English only: the kit's messages and the gallery's own, in one `en` catalog (as apps/ui merges them). */
export const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { ...kitMessages, ...en } } })
