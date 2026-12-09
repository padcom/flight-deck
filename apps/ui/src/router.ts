// The app's screens and what shows each.
import type { Router, RouterHistory } from 'vue-router'
import LockedView from './config/LockedView.vue'
import FlightData from './flight/FlightData.vue'
import HelpScreen from './help/HelpScreen.vue'
import { createScreens } from './navigation'
import FlightPlanner from './plan/FlightPlanner.vue'
import ToolsScreen from './tools/ToolsScreen.vue'

/**
 * The app's router.
 *
 * @param history where it keeps its place
 * @returns the router
 */
export function createAppRouter(history: RouterHistory): Router {
  return createScreens(history, {
    flight: FlightData, plan: FlightPlanner, setup: LockedView, config: LockedView, wizard: LockedView,
    tools: ToolsScreen, help: HelpScreen,
    // (only when it is shown: it brings the library that draws the graphs)
    logs: () => import('./logs/LogBrowser.vue'),
  })
}
