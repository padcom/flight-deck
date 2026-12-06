// The words of the command parts. Flight Deck is English only, with one `en` catalog: an app merges these messages into its
// own (`{ ...kitMessages, ...commandMessages, ...appMessages }`), so the components find them under `commands.`. An app that
// precompiles its messages adds this folder (src/i18n/locales) to its `@intlify/unplugin-vue-i18n` `include`.
import en from './locales/en.json'

/** The command parts' English messages, all under the `commands` key. */
export const commandMessages = en
