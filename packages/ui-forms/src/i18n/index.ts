// The words of the parameter forms. Flight Deck is English only, with one `en` catalog: an app merges these messages into its
// own (`{ ...kitMessages, ...formMessages, ...appMessages }`), so the components find them under `forms.`. An app that
// precompiles its messages adds this folder (src/i18n/locales) to its `@intlify/unplugin-vue-i18n` `include`.
import en from './locales/en.json'

/** The forms' English messages, all under the `forms` key. */
export const formMessages = en
