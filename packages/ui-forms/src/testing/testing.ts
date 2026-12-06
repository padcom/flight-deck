// Helpers for the package's component tests (not part of the package's exports).
import { kitMessages } from '@flight-deck/design'
import { createI18n } from 'vue-i18n'
import { formMessages } from '../i18n'

/** The kit's and the forms' messages in an i18n instance, as an app gives them to the components. */
export const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { ...kitMessages, ...formMessages } } })

/** Mount options that give a component the translations, as an app does in the page. */
export const withI18n = { global: { plugins: [i18n] } }
