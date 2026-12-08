// The kit's own words in English; the other languages have theirs in the app's files. An app merges these messages into its own
// (`{ ...kitMessages, ...appMessages }`), so the kit's components find them under `kit.`. The app's vue-i18n plugin
// precompiles them like its own when its `include` covers this folder (src/i18n/locales; see apps/gallery/vite.config.ts).
import en from './locales/en.json'

/** The kit's English messages, all under the `kit` key. */
export const kitMessages = en
