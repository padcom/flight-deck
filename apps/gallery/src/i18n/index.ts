import { kitMessages } from '@flight-deck/design'
import { commandMessages } from '@flight-deck/ui-commands'
import { formMessages } from '@flight-deck/ui-forms'
import { hudMessages } from '@flight-deck/ui-instruments'
import { mapMessages } from '@flight-deck/ui-map'
import { createI18n } from 'vue-i18n'
import en from './locales/en.json'
import samples from './locales/samples.json'

/**
 * English only: the kit's, the map's, the HUD's, the commands' and the forms' words and the gallery's own, in one `en` catalog
 * (as apps/ui does).
 */
export const i18n = createI18n({
  legacy: false,
  locale: 'en',
  messages: { en: { ...kitMessages, ...mapMessages, ...hudMessages, ...commandMessages, ...formMessages, ...en, ...samples } },
})
