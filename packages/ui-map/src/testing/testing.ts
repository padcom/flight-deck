// Helpers for the package's component tests (not part of the package's exports).
import { createI18n } from 'vue-i18n'
import { mapMessages } from '../i18n'

/** The map's messages in an i18n instance, as an app gives them to the components. */
export const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: mapMessages } })

/** Mount options that give a component the translations, as an app does in the page. */
export const withI18n = { global: { plugins: [i18n] } }
