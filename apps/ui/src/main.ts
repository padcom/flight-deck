// The renderer's entry: the kit's styles and the packages' (once, before the screens' own), then the app.
import '@flight-deck/design/styles.css'
import '@flight-deck/ui-commands/styles.css'
import '@flight-deck/ui-map/styles.css'
import '@flight-deck/ui-instruments/styles.css'
import '@flight-deck/ui-forms/styles.css'
import './missionPlanner.css'
import { createApp } from 'vue'
import { createWebHashHistory } from 'vue-router'
import App from './App.vue'
import { waitForBackendPorts } from './backend/connect'
import { i18n, languageNow, speak } from './i18n'
import { createPreferences } from './preferences'
import { createAppRouter } from './router'

// They come once, when the page has loaded: waited for before anything else is.
const ports = waitForBackendPorts(window)
// In the user's language from the first word; in English should it not be readable.
await speak(languageNow(createPreferences(localStorage).settings.language.value)).catch(() => undefined)
createApp(App, { ports }).use(i18n).use(createAppRouter(createWebHashHistory())).mount('#app')
