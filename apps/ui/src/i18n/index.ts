import { kitMessages } from '@flight-deck/design'
import { commandMessages } from '@flight-deck/ui-commands'
import { hudMessages } from '@flight-deck/ui-instruments'
import { mapMessages } from '@flight-deck/ui-map'
import { createI18n } from 'vue-i18n'
import en from './locales/en.json'

/** English only (decision 9): the kit's, the map's, the HUD's and the commands' words with the app's, in one catalog. */
export const i18n = createI18n({
  legacy: false,
  locale: 'en',
  messages: { en: { ...kitMessages, ...mapMessages, ...hudMessages, ...commandMessages, ...en } },
})
