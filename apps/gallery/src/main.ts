import '@flight-deck/design/styles.css'
import '@flight-deck/ui-commands/styles.css'
import '@flight-deck/ui-forms/styles.css'
import '@flight-deck/ui-map/styles.css'
import '@flight-deck/ui-instruments/styles.css'
import './gallery.css'
import { createApp } from 'vue'
import Gallery from './Gallery.vue'
import { i18n } from './i18n'
import { createGalleryRouter } from './router'

createApp(Gallery).use(i18n).use(createGalleryRouter()).mount('#app')
