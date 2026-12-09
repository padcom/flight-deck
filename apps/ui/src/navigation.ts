// Where the user is in the app, over vue-router: the screens are its routes (`/flight`, `/setup/<page>`), and the commands go
// from one to another.
import { type Component, type ComputedRef, computed } from 'vue'
import type { RouteRecordRaw, Router, RouterHistory } from 'vue-router'
import { createRouter } from 'vue-router'

/** The screens, in Mission Planner's order: Flight Data, Flight Planner, Setup, Config (Config/Tuning). */
export const SCREENS = ['flight', 'plan', 'setup', 'config', 'wizard', 'logs', 'tools', 'help'] as const

/** A screen. */
export type Screen = typeof SCREENS[number]

/** What shows a screen: its component, or what loads it. */
export type ScreenComponent = Component | (() => Promise<Component>)

/** Where the user is, and how to go elsewhere. */
export interface Navigation {
  /** The screen shown. */
  readonly screen: ComputedRef<Screen>
  /** The page of Setup or Config chosen, or null for none yet. */
  readonly page: ComputedRef<string | null>
  /** Goes to a screen, and to a page of it (none: the one chosen there last). */
  go(screen: Screen, page?: string): Promise<void>
}

/** The screens with pages. */
const PAGED: readonly string[] = ['setup', 'config', 'wizard']

/**
 * The route of a screen.
 *
 * @param screen the screen
 * @param component what shows it
 * @returns the route
 */
function routeOf(screen: Screen, component: ScreenComponent): RouteRecordRaw {
  return PAGED.includes(screen)
    ? { path: `/${screen}/:page?`, name: screen, component, props: ({ params }) => ({ view: screen, page: params.page || null }) }
    : { path: `/${screen}`, name: screen, component }
}

/**
 * The app's router. A screen with pages is shown at the page chosen there last.
 *
 * @param history where the router keeps its place
 * @param components what shows each screen
 * @returns the router
 */
export function createScreens(history: RouterHistory, components: Record<Screen, ScreenComponent>): Router {
  const router = createRouter({
    history,
    routes: [
      ...SCREENS.map(screen => routeOf(screen, components[screen])), { path: '/:rest(.*)*', redirect: { name: 'flight' } },
    ],
  })
  const last = new Map<unknown, string>()
  router.beforeEach(({ name, params }) => {
    const page = last.get(name)

    return params.page || page === undefined ? true : { name, params: { page } }
  })
  router.afterEach(({ name, params }) => {
    if (params.page) {
      last.set(name, String(params.page))
    }
  })

  return router
}

/**
 * Where the user is, by a router.
 *
 * @param router the router
 * @returns it
 */
export function navigationOf(router: Router): Navigation {
  const route = router.currentRoute

  return {
    screen: computed(() => (route.value.name ?? 'flight') as Screen),
    page: computed(() => String(route.value.params.page ?? '') || null),
    go: async (name, page) => {
      await router.push({ name, params: page === undefined ? {} : { page } })
    },
  }
}
