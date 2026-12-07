// @flight-deck/ui-instruments: Drone Configurator's HUD, Flight Deck's own from here on. The styles are a separate entry
// (`import '@flight-deck/ui-instruments/styles.css'`, after the design's), the HUD's words are `hudMessages` (merge them into
// the app's `en` catalog). The HUD draws a model given as data: it knows nothing of a vehicle or the backend.

// The HUD.
export { default as Hud } from './components/Hud.vue'

export type { HudMore } from './lib/more'

// Its model, and how one is made from what a vehicle reports.
export {
  ABSENT,
  type Aged,
  EMPTY_HUD,
  type HudInput,
  type HudModel,
  type HudValue,
  STALE_MS,
  hudModel,
  isStale,
  valueOf,
} from './lib/model'

export { formatNumber } from './lib/format'

// The frame path: the moving parts drawn from the latest values at every animation frame.
export { type HudFrame, type HudFrameSource, drawHudFrame, headingText } from './lib/frame'

// The HUD's words.
export { hudMessages } from './i18n'
