// The map's own words. Flight Deck is English only, with one `en` catalog: an app merges these messages into its own
// (`{ ...kitMessages, ...mapMessages, ...appMessages }`), so the map's components find them under `map.`. The app's vue-i18n
// plugin precompiles them like its own when its `include` covers this folder (src/i18n/locales; see apps/gallery/vite.config.ts).
import en from './locales/en.json'

/** The map's English messages, all under the `map` key. */
export const mapMessages = en
