// The instruments' own words. Flight Deck is English only, with one `en` catalog: an app merges these messages into its own
// (`{ ...kitMessages, ...hudMessages, ...appMessages }`), so the HUD finds them under `hud.`. The app's vue-i18n plugin
// precompiles them like its own when its `include` covers this folder (src/i18n/locales; see apps/gallery/vite.config.ts).
import en from './locales/en.json'

/** The instruments' English messages, all under the `hud` key. */
export const hudMessages = en
