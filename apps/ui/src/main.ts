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
import { i18n } from './i18n'
import { createAppRouter } from './router'

createApp(App).use(i18n).use(createAppRouter(createWebHashHistory())).mount('#app')
