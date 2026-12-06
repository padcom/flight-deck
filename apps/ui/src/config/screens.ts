// The Setup and Config pages that Mission Planner builds in code rather than in its designer, each with its own screen here,
// by page id (specs/pages.json). Any other page is a ConfigPage from its spec (specs/config), or says it is not here yet.
import type { Component } from 'vue'
import FlightModesPage from './FlightModesPage.vue'
import FrameTypePage from './FrameTypePage.vue'

/** A page's own screen: the component, and the props it takes besides its title. */
export interface PageScreen {
  /** The component. */
  component: Component
  /** Its props, besides `title`. */
  props?: Record<string, unknown>
}

/** The pages with a screen of their own, by page id. */
const SCREENS: Readonly<Record<string, PageScreen>> = {
  'setup.flight-modes': { component: FlightModesPage },
  'setup.frame-type': { component: FrameTypePage },
  'setup.frame-type-legacy': { component: FrameTypePage, props: { legacy: true } },
}

/**
 * A page's own screen.
 *
 * @param id the page
 * @returns its screen, or undefined for a page drawn from its spec (or not here yet)
 */
export function screenOf(id: string): PageScreen | undefined {
  return SCREENS[id]
}
